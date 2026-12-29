import { API_PRESETS } from '@/shared/constants';
import type { ApiProfile, ConnectionTestResult, ModelListResult } from '@/shared/types';
import { LLMError, toLLMError } from '../errors';
import { callClaude, listClaudeModels } from './claude';
import { callGemini, listGeminiModels } from './gemini';
import { callOpenAI, listOpenAIModels } from './openai';
import { TEST_REQUEST_TIMEOUT_MS, type LLMCallOptions, type LLMCallResult } from './shared';

export type { LLMCallOptions, LLMCallResult } from './shared';
export { stripThinkingBlocks, mergeHeaders } from './shared';
export { normalizeOpenAIUrl, normalizeOpenAIModelsUrl } from './openai';
export { normalizeGeminiUrl, normalizeGeminiModelsUrl } from './gemini';
export { normalizeClaudeUrl, normalizeClaudeModelsUrl } from './claude';

const NON_CHAT_MODEL_PATTERN =
  /(?:embed|rerank|whisper|tts|audio|speech|dall-e|imagen|veo|sora|moderation|transcribe|bge-|e5-)/i;

function sortModelsForTranslation(models: string[]): string[] {
  return [...models].sort((a, b) => {
    const aNonChat = NON_CHAT_MODEL_PATTERN.test(a) ? 1 : 0;
    const bNonChat = NON_CHAT_MODEL_PATTERN.test(b) ? 1 : 0;
    if (aNonChat !== bNonChat) return aNonChat - bNonChat;
    return a.localeCompare(b);
  });
}

function assertProfileCredentialsReady(profile: ApiProfile): void {
  if (!profile.baseUrl?.trim()) {
    throw new LLMError('请先填写 API Base URL', { code: 'INVALID_URL', retryable: false });
  }
  const preset = API_PRESETS[profile.presetId];
  const hasCustomAuth = Object.keys(profile.customHeaders ?? {}).some(
    (k) =>
      (k.toLowerCase() === 'authorization' ||
        k.toLowerCase() === 'x-api-key' ||
        k.toLowerCase() === 'x-goog-api-key') &&
      Boolean(profile.customHeaders?.[k]?.trim()),
  );
  if (preset?.requiresApiKey && !profile.apiKey?.trim() && !hasCustomAuth) {
    throw new LLMError(`${profile.name || preset.name} 需要配置 API Key`, {
      code: 'MISSING_API_KEY',
      retryable: false,
    });
  }
}

export function assertProfileReady(profile: ApiProfile): void {
  assertProfileCredentialsReady(profile);
  if (!profile.model?.trim()) {
    throw new LLMError('请先填写模型名称', { code: 'MISSING_MODEL', retryable: false });
  }
}

export async function listProfileModels(
  profile: ApiProfile,
  signal?: AbortSignal,
): Promise<ModelListResult> {
  const startedAt = Date.now();
  try {
    assertProfileCredentialsReady(profile);
    const opts = { signal, timeoutMs: TEST_REQUEST_TIMEOUT_MS };
    let models: string[];
    switch (profile.protocol) {
      case 'gemini':
        models = await listGeminiModels(profile, opts);
        break;
      case 'claude':
        models = await listClaudeModels(profile, opts);
        break;
      case 'openai':
      default:
        models = await listOpenAIModels(profile, opts);
        break;
    }
    const sorted = sortModelsForTranslation(models);
    const latencyMs = Math.max(0, Date.now() - startedAt);
    if (sorted.length === 0) {
      return {
        ok: false,
        models: [],
        protocol: profile.protocol,
        latencyMs,
        error: '接口未返回可用模型列表，请检查 Base URL 或手动输入模型名',
      };
    }
    return {
      ok: true,
      models: sorted,
      protocol: profile.protocol,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const llmErr = toLLMError(err, profile.name || profile.protocol);
    return {
      ok: false,
      models: [],
      protocol: profile.protocol,
      latencyMs,
      error: llmErr.message,
    };
  }
}

export async function callLLM(
  profile: ApiProfile,
  systemPrompt: string,
  userPrompt: string,
  signal?: AbortSignal,
  options: Omit<LLMCallOptions, 'signal'> = {},
): Promise<LLMCallResult> {
  assertProfileReady(profile);

  const mergedOptions: LLMCallOptions = { ...options, signal };
  switch (profile.protocol) {
    case 'gemini':
      return callGemini(profile, systemPrompt, userPrompt, mergedOptions);
    case 'claude':
      return callClaude(profile, systemPrompt, userPrompt, mergedOptions);
    case 'openai':
    default:
      return callOpenAI(profile, systemPrompt, userPrompt, mergedOptions);
  }
}

export async function testProfileConnection(
  profile: ApiProfile,
  signal?: AbortSignal,
): Promise<ConnectionTestResult> {
  const startedAt = Date.now();
  try {
    const result = await callLLM(
      profile,
      'You are a translation test endpoint. Reply with ONLY the concise Simplified Chinese translation.',
      'Hello, world!',
      signal,
      {
        timeoutMs: TEST_REQUEST_TIMEOUT_MS,
        maxTokens: 64,
        temperature: 0,
      },
    );
    const latencyMs = Math.max(0, Date.now() - startedAt);
    return {
      ok: true,
      latencyMs,
      model: result.model || profile.model,
      protocol: profile.protocol,
      message: `连接成功（${latencyMs} ms）`,
      sampleOutput: result.text.slice(0, 120),
    };
  } catch (err) {
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const llmErr = toLLMError(err, profile.name || profile.protocol);
    return {
      ok: false,
      latencyMs,
      model: profile.model,
      protocol: profile.protocol,
      message: llmErr.message,
      error: llmErr.message,
    };
  }
}
