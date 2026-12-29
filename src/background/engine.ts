import { detectLanguage } from '@/shared/lang';
import { loadConfig } from '@/shared/storage';
import type {
  ApiProfile,
  ExtensionConfig,
  SelectionLookupRequest,
  SelectionLookupResponse,
  TokenUsage,
  TranslatedItem,
  TranslationBatchRequest,
  TranslationBatchResponse,
} from '@/shared/types';
import { assertProfileReady, callLLM, type LLMCallResult } from './adapters';
import { buildCacheKey, translationCache, type TranslationCache } from './cache';
import { LLMError, toLLMError } from './errors';
import {
  computeGlossaryHash,
  computePromptHash,
  filterRelevantGlossary,
} from './glossary';
import {
  hasPreservedPlaceholders,
  parseBatchResponse,
  parseSelectionResponse,
} from './parser';
import {
  PROMPT_VERSION,
  buildBatchPrompts,
  buildSelectionPrompts,
  buildSingleRetryPrompts,
} from './prompts';
import { requestQueue, type RequestQueue } from './queue';

export interface EngineDeps {
  loadConfigFn?: () => Promise<ExtensionConfig>;
  callLLMFn?: (
    profile: ApiProfile,
    systemPrompt: string,
    userPrompt: string,
    signal?: AbortSignal,
  ) => Promise<LLMCallResult>;
  cache?: TranslationCache;
  queue?: RequestQueue;
}

function mergeTokenUsage(target: TokenUsage, next?: TokenUsage): void {
  if (!next) return;
  if (next.prompt !== undefined) {
    target.prompt = (target.prompt ?? 0) + next.prompt;
  }
  if (next.completion !== undefined) {
    target.completion = (target.completion ?? 0) + next.completion;
  }
  if (next.total !== undefined) {
    target.total = (target.total ?? 0) + next.total;
  } else if (next.prompt !== undefined || next.completion !== undefined) {
    target.total = (target.total ?? 0) + (next.prompt ?? 0) + (next.completion ?? 0);
  }
}

function hasAnyUsage(usage: TokenUsage): boolean {
  return usage.prompt !== undefined || usage.completion !== undefined || usage.total !== undefined;
}

function selectProfile(config: ExtensionConfig, requestedId?: string): ApiProfile {
  if (requestedId) {
    const matched = config.profiles.find((p) => p.id === requestedId);
    if (matched) return matched;
  }
  const active = config.profiles.find((p) => p.id === config.activeProfileId);
  if (active) return active;
  if (config.profiles.length > 0) return config.profiles[0];
  throw new LLMError('未找到可用的 API 配置，请先在设置页添加接口', {
    code: 'NO_PROFILE',
    retryable: false,
  });
}

interface PreparedItem {
  originalId: string;
  text: string;
  context?: string;
  cacheKey: string;
}

export async function translateBatch(
  request: TranslationBatchRequest,
  senderTabId?: number,
  deps: EngineDeps = {},
): Promise<TranslationBatchResponse> {
  const startedAt = Date.now();
  const loadConfigFn = deps.loadConfigFn ?? loadConfig;
  const callLLMFn = deps.callLLMFn ?? ((p, s, u, sig) => callLLM(p, s, u, sig));
  const cache = deps.cache ?? translationCache;
  const queue = deps.queue ?? requestQueue;

  if (!Array.isArray(request.items) || request.items.length === 0) {
    return {
      ok: true,
      items: [],
      cachedCount: 0,
      latencyMs: 0,
    };
  }

  let profile: ApiProfile;
  let config: ExtensionConfig;
  try {
    config = await loadConfigFn();
    profile = selectProfile(config, request.profileId);
    assertProfileReady(profile);
  } catch (err) {
    const llmErr = toLLMError(err, '配置检查');
    return {
      ok: false,
      items: [],
      error: llmErr.message,
      errorCode: llmErr.code,
      latencyMs: Math.max(0, Date.now() - startedAt),
    };
  }

  const enabledGlossary = config.glossary.filter((g) => g && g.enabled);
  const promptHash = computePromptHash(config.customPrompt, PROMPT_VERSION);

  const prepared: PreparedItem[] = request.items.map((item) => {
    const itemGlossary = filterRelevantGlossary(enabledGlossary, [item.text]);
    const itemGlossaryHash = computeGlossaryHash(itemGlossary);
    const cacheKey = buildCacheKey({
      text: item.text,
      targetLang: request.targetLang,
      profileId: profile.id,
      model: profile.model,
      glossaryHash: itemGlossaryHash,
      promptHash,
    });
    return {
      originalId: item.id,
      text: item.text,
      context: item.context,
      cacheKey,
    };
  });

  const resolvedByCacheKey = new Map<string, { text: string; fromCache: boolean }>();
  let cachedCount = 0;
  const useCache = config.enableCache && !request.bypassCache;

  if (useCache) {
    const uniqueKeys = [...new Set(prepared.map((p) => p.cacheKey))];
    const cachedMap = await cache.getMany(uniqueKeys);
    for (const [key, val] of cachedMap.entries()) {
      resolvedByCacheKey.set(key, { text: val, fromCache: true });
    }
    for (const item of prepared) {
      if (resolvedByCacheKey.has(item.cacheKey)) {
        cachedCount += 1;
      }
    }
  }

  // Deduplicate identical uncached segments within the same batch.
  const uniqueUncached: PreparedItem[] = [];
  const seenUncached = new Set<string>();
  for (const item of prepared) {
    if (resolvedByCacheKey.has(item.cacheKey) || seenUncached.has(item.cacheKey)) {
      continue;
    }
    seenUncached.add(item.cacheKey);
    uniqueUncached.push(item);
  }

  if (uniqueUncached.length === 0) {
    const items: TranslatedItem[] = prepared
      .filter((p) => resolvedByCacheKey.has(p.cacheKey))
      .map((p) => {
        const entry = resolvedByCacheKey.get(p.cacheKey)!;
        return { id: p.originalId, text: entry.text, fromCache: entry.fromCache };
      });
    return {
      ok: true,
      items,
      model: profile.model,
      profileId: profile.id,
      cachedCount,
      latencyMs: Math.max(0, Date.now() - startedAt),
    };
  }

  const effectiveTabId = request.tabId ?? senderTabId;
  const tabAbort = effectiveTabId !== undefined ? queue.registerTabAbort(effectiveTabId) : null;
  const usageTotal: TokenUsage = {};
  let resolvedModel = profile.model;
  let lastError: LLMError | null = null;
  const cacheWrites: Array<{ key: string; value: string }> = [];

  try {
    const batchGlossary = filterRelevantGlossary(
      enabledGlossary,
      uniqueUncached.map((u) => u.text),
    );
    const { systemPrompt, userPrompt } = buildBatchPrompts({
      items: uniqueUncached.map((u, idx) => ({
        id: String(idx),
        text: u.text,
        context: u.context,
      })),
      targetLang: request.targetLang,
      sourceLang: request.sourceLang,
      customPrompt: config.customPrompt,
      glossary: batchGlossary,
      pageTitle: request.pageTitle,
    });

    const batchDedupeKey =
      uniqueUncached.length === 1
        ? uniqueUncached[0].cacheKey
        : `batch:${uniqueUncached.map((u) => u.cacheKey).sort().join('|')}`;

    const expectedIds = uniqueUncached.map((_, idx) => idx);
    const fallbackCandidates = new Map<number, string>();
    let idsToRecover: number[] = [];

    if (uniqueUncached.length === 1) {
      // Single uncached item: direct prompt works cleanly even if model drops XML tags.
      const single = uniqueUncached[0];
      const singlePrompts = buildSingleRetryPrompts({
        text: single.text,
        targetLang: request.targetLang,
        sourceLang: request.sourceLang,
        customPrompt: config.customPrompt,
        glossary: batchGlossary,
      });
      const result = await queue.enqueue(
        (sig) => callLLMFn(profile, singlePrompts.systemPrompt, singlePrompts.userPrompt, sig),
        {
          concurrency: profile.maxConcurrency,
          dedupeKey: single.cacheKey,
          signal: tabAbort?.signal,
        },
      );
      resolvedModel = result.model || resolvedModel;
      mergeTokenUsage(usageTotal, result.usage);
      const cleaned = result.text.trim();
      if (cleaned) {
        resolvedByCacheKey.set(single.cacheKey, { text: cleaned, fromCache: false });
        cacheWrites.push({ key: single.cacheKey, value: cleaned });
      }
    } else {
      const batchResult = await queue.enqueue(
        (sig) => callLLMFn(profile, systemPrompt, userPrompt, sig),
        {
          concurrency: profile.maxConcurrency,
          dedupeKey: batchDedupeKey,
          signal: tabAbort?.signal,
        },
      );

      resolvedModel = batchResult.model || resolvedModel;
      mergeTokenUsage(usageTotal, batchResult.usage);

      const parsed = parseBatchResponse(batchResult.text, expectedIds);
      const recoverySet = new Set<number>(parsed.missingIds);

      for (const [idx, translated] of parsed.matched.entries()) {
        const source = uniqueUncached[idx];
        if (!hasPreservedPlaceholders(source.text, translated)) {
          fallbackCandidates.set(idx, translated);
          recoverySet.add(idx);
          continue;
        }
        resolvedByCacheKey.set(source.cacheKey, { text: translated, fromCache: false });
        cacheWrites.push({ key: source.cacheKey, value: translated });
      }

      idsToRecover = [...recoverySet].sort((a, b) => a - b);
    }

    // Partial mismatch recovery: re-translate ONLY missing or placeholder-mangled items.
    if (idsToRecover.length > 0 && !tabAbort?.signal.aborted) {
      await Promise.all(
        idsToRecover.map(async (idx) => {
          const item = uniqueUncached[idx];
          const itemGlossary = filterRelevantGlossary(enabledGlossary, [item.text]);
          const singlePrompts = buildSingleRetryPrompts({
            text: item.text,
            targetLang: request.targetLang,
            sourceLang: request.sourceLang,
            customPrompt: config.customPrompt,
            glossary: itemGlossary,
          });
          try {
            const recovered = await queue.enqueue(
              (sig) =>
                callLLMFn(profile, singlePrompts.systemPrompt, singlePrompts.userPrompt, sig),
              {
                concurrency: profile.maxConcurrency,
                dedupeKey: item.cacheKey,
                signal: tabAbort?.signal,
              },
            );
            resolvedModel = recovered.model || resolvedModel;
            mergeTokenUsage(usageTotal, recovered.usage);
            const cleaned = recovered.text.trim();
            if (cleaned) {
              resolvedByCacheKey.set(item.cacheKey, { text: cleaned, fromCache: false });
              cacheWrites.push({ key: item.cacheKey, value: cleaned });
              return;
            }
          } catch (err) {
            const llmErr = toLLMError(err, profile.name || profile.protocol);
            if (!lastError) lastError = llmErr;
          }

          // Fall back to the batch candidate if retry failed on placeholder check.
          const candidate = fallbackCandidates.get(idx);
          if (candidate) {
            resolvedByCacheKey.set(item.cacheKey, { text: candidate, fromCache: false });
            cacheWrites.push({ key: item.cacheKey, value: candidate });
          }
        }),
      );
    }
  } catch (err) {
    lastError = toLLMError(err, profile.name || profile.protocol);
  } finally {
    tabAbort?.release();
  }

  if (useCache && cacheWrites.length > 0) {
    await cache.setMany(cacheWrites);
  }

  const items: TranslatedItem[] = prepared
    .filter((p) => resolvedByCacheKey.has(p.cacheKey))
    .map((p) => {
      const entry = resolvedByCacheKey.get(p.cacheKey)!;
      return { id: p.originalId, text: entry.text, fromCache: entry.fromCache };
    });

  const uncachedSucceeded = uniqueUncached.some((u) => resolvedByCacheKey.has(u.cacheKey));
  const ok = uncachedSucceeded || (items.length > 0 && !lastError);

  return {
    ok,
    items,
    ...(lastError ? { error: lastError.message, errorCode: lastError.code } : {}),
    model: resolvedModel,
    profileId: profile.id,
    cachedCount,
    ...(hasAnyUsage(usageTotal) ? { tokenUsage: usageTotal } : {}),
    latencyMs: Math.max(0, Date.now() - startedAt),
  };
}

export async function lookupSelection(
  request: SelectionLookupRequest,
  senderTabId?: number,
  deps: EngineDeps = {},
): Promise<SelectionLookupResponse> {
  const startedAt = Date.now();
  const text = request.text?.trim() ?? '';
  if (!text) {
    return {
      ok: false,
      error: '划词内容为空',
      latencyMs: 0,
    };
  }

  const loadConfigFn = deps.loadConfigFn ?? loadConfig;
  const callLLMFn = deps.callLLMFn ?? ((p, s, u, sig) => callLLM(p, s, u, sig));
  const queue = deps.queue ?? requestQueue;

  let config: ExtensionConfig;
  let profile: ApiProfile;
  try {
    config = await loadConfigFn();
    profile = selectProfile(config, request.profileId);
    assertProfileReady(profile);
  } catch (err) {
    const llmErr = toLLMError(err, '配置检查');
    return {
      ok: false,
      error: llmErr.message,
      latencyMs: Math.max(0, Date.now() - startedAt),
    };
  }

  const enabledGlossary = config.glossary.filter((g) => g && g.enabled);
  const relevantGlossary = filterRelevantGlossary(enabledGlossary, [text, request.context ?? '']);
  const { systemPrompt, userPrompt } = buildSelectionPrompts({
    text,
    context: request.context,
    targetLang: request.targetLang,
    customPrompt: config.customPrompt,
    glossary: relevantGlossary,
  });

  const dedupeKey = `lookup:${profile.id}:${profile.model}:${request.targetLang}:${computeGlossaryHash(relevantGlossary)}:${computePromptHash(config.customPrompt, PROMPT_VERSION)}:${text}:${request.context ?? ''}`;
  const tabAbort = senderTabId !== undefined ? queue.registerTabAbort(senderTabId) : null;

  try {
    const response = await queue.enqueue(
      (sig) => callLLMFn(profile, systemPrompt, userPrompt, sig),
      {
        concurrency: profile.maxConcurrency,
        dedupeKey,
        signal: tabAbort?.signal,
      },
    );
    const detectedFallback = detectLanguage(text);
    const result = parseSelectionResponse(response.text, detectedFallback);
    if (!result.translation) {
      return {
        ok: false,
        error: '模型返回译文为空',
        model: response.model || profile.model,
        latencyMs: Math.max(0, Date.now() - startedAt),
      };
    }
    return {
      ok: true,
      result,
      model: response.model || profile.model,
      latencyMs: Math.max(0, Date.now() - startedAt),
    };
  } catch (err) {
    const llmErr = toLLMError(err, profile.name || profile.protocol);
    return {
      ok: false,
      error: llmErr.message,
      model: profile.model,
      latencyMs: Math.max(0, Date.now() - startedAt),
    };
  } finally {
    tabAbort?.release();
  }
}
