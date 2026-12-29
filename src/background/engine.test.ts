import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, createDefaultProfile } from '@/shared/constants';
import type { ExtensionConfig, GlossaryEntry, PageTranslationStatus } from '@/shared/types';
import { TranslationCache, buildCacheKey } from './cache';
import { lookupSelection, translateBatch } from './engine';
import { LLMError } from './errors';
import {
  computeGlossaryHash,
  computePromptHash,
  filterRelevantGlossary,
} from './glossary';
import { handleMessage } from './handler';
import {
  hasPreservedPlaceholders,
  parseBatchResponse,
  parseSelectionResponse,
} from './parser';
import { PROMPT_VERSION, buildBatchPrompts, buildSingleRetryPrompts } from './prompts';
import { RequestQueue, clampConcurrency } from './queue';

describe('glossary filtering and hashing', () => {
  const glossary: GlossaryEntry[] = [
    { id: '1', source: 'AI', target: '人工智能', enabled: true },
    { id: '2', source: 'Transformer', target: '变换器', enabled: true },
    { id: '3', source: 'DisabledTerm', target: '禁用词', enabled: false },
    { id: '4', source: '机器学习', target: 'Machine Learning', enabled: true },
    { id: '5', source: 'Large Language Model', target: '大语言模型', enabled: true },
  ];

  it('filters only enabled boundary-matched terms relevant to the batch', () => {
    const relevant = filterRelevantGlossary(glossary, [
      'A fair email explains ai and a Large Language Model in 机器学习.',
      'DisabledTerm should be ignored.',
    ]);
    // "ai" inside "fair" / "email" must NOT match; standalone "ai" MUST match.
    expect(relevant.map((g) => g.source)).toEqual(['Large Language Model', '机器学习', 'AI']);

    const noFalsePositive = filterRelevantGlossary(
      [{ id: '1', source: 'AI', target: '人工智能', enabled: true }],
      ['Wait for fair rain in Spain.'],
    );
    expect(noFalsePositive).toEqual([]);
  });

  it('produces deterministic order-independent glossary hashes and prompt hashes', () => {
    const h1 = computeGlossaryHash([glossary[0], glossary[1]]);
    const h2 = computeGlossaryHash([glossary[1], glossary[0]]);
    expect(h1).toBe(h2);
    expect(computeGlossaryHash([glossary[2]])).toBe('g0');
    expect(computePromptHash(' custom ')).toBe(computePromptHash('custom'));
    expect(computePromptHash('a')).not.toBe(computePromptHash('b'));
  });
});

describe('parser and prompts', () => {
  it('uses PROMPT_VERSION v3 and instructs paired/atomic placeholder preservation', () => {
    expect(PROMPT_VERSION).toBe('v3');

    const { systemPrompt, userPrompt } = buildBatchPrompts({
      items: [
        { id: 'dom-1', text: 'Use {{0}}Transformer{{/0}} with {{c0}}' },
        { id: 'dom-2', text: 'Next paragraph' },
      ],
      targetLang: 'zh-CN',
      glossary: [{ id: '1', source: 'Transformer', target: '变换器', enabled: true }],
    });
    expect(systemPrompt).toContain('<t id="N">...</t>');
    expect(systemPrompt).toContain('{{0}}...{{/0}}');
    expect(systemPrompt).toContain('{{c0}}');
    expect(systemPrompt).toContain('Artificial Analysis');
    expect(systemPrompt).toContain('Gemini Helium');
    expect(systemPrompt).toContain('tok/s');
    expect(systemPrompt).toContain('Transformer => 变换器');
    expect(userPrompt).toBe(
      '<t id="0">Use {{0}}Transformer{{/0}} with {{c0}}</t>\n<t id="1">Next paragraph</t>',
    );

    const retry = buildSingleRetryPrompts({
      text: 'Call {{0}}the {{1}}API{{/1}}{{/0}} with {{c0}}',
      targetLang: 'zh-CN',
    });
    expect(retry.systemPrompt).toContain('{{0}}...{{/0}}');
    expect(retry.systemPrompt).toContain('{{c0}}');
    expect(retry.systemPrompt).toContain('Gemini Helium');
    expect(retry.systemPrompt).toContain('tok/s');
    expect(retry.userPrompt).toBe('Call {{0}}the {{1}}API{{/1}}{{/0}} with {{c0}}');
  });

  it('validates paired inline formatting tags and atomic placeholders strictly', () => {
    // Standalone numeric placeholders
    expect(hasPreservedPlaceholders('Use {{0}} and {{1}}', '使用 {{0}} 和 {{1}}')).toBe(true);
    expect(hasPreservedPlaceholders('Use {{0}}', '丢失占位符')).toBe(false);
    expect(hasPreservedPlaceholders('Use {{0}}', '重复 {{0}} 和 {{0}}')).toBe(false);
    expect(hasPreservedPlaceholders('Use {{0}}', '多余闭合 {{0}}{{/0}}')).toBe(false);

    // Paired tags (including valid reordering across clauses)
    expect(
      hasPreservedPlaceholders('Read {{0}}the docs{{/0}} now', '现在阅读{{0}}文档{{/0}}'),
    ).toBe(true);
    expect(
      hasPreservedPlaceholders(
        'Check {{0}}docs{{/0}} and {{1}}benchmarks{{/1}}',
        '查看{{1}}基准测试{{/1}}与{{0}}文档{{/0}}',
      ),
    ).toBe(true);
    expect(
      hasPreservedPlaceholders(
        'Read {{0}}our {{1}}fast{{/1}} guide{{/0}}',
        '阅读{{0}}我们{{1}}快速{{/1}}的指南{{/0}}',
      ),
    ).toBe(true);
    // Dropped closing / opening tag
    expect(hasPreservedPlaceholders('Read {{0}}docs{{/0}}', '阅读{{0}}文档')).toBe(false);
    expect(hasPreservedPlaceholders('Read {{0}}docs{{/0}}', '阅读文档{{/0}}')).toBe(false);
    // Swapped / broken nesting & reversed pair
    expect(
      hasPreservedPlaceholders(
        'Read {{0}}our {{1}}fast{{/1}} guide{{/0}}',
        '阅读{{0}}我们{{1}}快速{{/0}}的指南{{/1}}',
      ),
    ).toBe(false);
    expect(hasPreservedPlaceholders('Read {{0}}docs{{/0}}', '阅读{{/0}}文档{{0}}')).toBe(false);
    // Duplicated pair
    expect(
      hasPreservedPlaceholders('Read {{0}}docs{{/0}}', '阅读{{0}}文档{{/0}}和{{0}}指南{{/0}}'),
    ).toBe(false);

    // Atomic protected spans {{cN}}
    expect(
      hasPreservedPlaceholders('Run {{c0}} with {{c1}}', '使用 {{c1}} 运行 {{c0}}'),
    ).toBe(true);
    expect(hasPreservedPlaceholders('Run {{c0}} now', '立即运行')).toBe(false);
    expect(hasPreservedPlaceholders('Run {{c0}} now', '运行 {{c0}} 和 {{c0}}')).toBe(false);

    // Mixed standalone, paired, and atomic
    expect(
      hasPreservedPlaceholders(
        'Use {{0}} with {{1}}flag{{/1}} {{c0}}',
        '用 {{c0}} 和 {{1}}标志{{/1}} 使用 {{0}}',
      ),
    ).toBe(true);
    expect(
      hasPreservedPlaceholders(
        'Use {{0}} with {{1}}flag{{/1}} {{c0}}',
        '用 {{c0}} 和 {{1}}标志 使用 {{0}}',
      ),
    ).toBe(false);
  });

  it('parses XML tags with quotes, CDATA, entities, <think>, and reports missingIds', () => {
    const raw = [
      '<think>translating batch</think>',
      '```xml',
      '<t id="0">使用 {{0}} &amp; 变换器</t>',
      "<t id='2'><![CDATA[保留 <b>标签</b> & 原样]]></t>",
      '```',
    ].join('\n');

    const parsed = parseBatchResponse(raw, [0, 1, 2]);
    expect(parsed.matched.get(0)).toBe('使用 {{0}} & 变换器');
    expect(parsed.matched.get(2)).toBe('保留 <b>标签</b> & 原样');
    expect(parsed.missingIds).toEqual([1]);
    expect(hasPreservedPlaceholders('Use {{0}} and {{1}}', '使用 {{0}} 和 {{1}}')).toBe(true);
    expect(hasPreservedPlaceholders('Use {{0}}', '丢失占位符')).toBe(false);
  });

  it('falls back to JSON array/object and numbered lines', () => {
    const jsonArr = parseBatchResponse('```json\n["一", "二"]\n```', [0, 1]);
    expect(jsonArr.matched.get(0)).toBe('一');
    expect(jsonArr.matched.get(1)).toBe('二');
    expect(jsonArr.missingIds).toEqual([]);

    const jsonObj = parseBatchResponse('{"0":"甲","2":"丙"}', [0, 1, 2]);
    expect(jsonObj.matched.get(0)).toBe('甲');
    expect(jsonObj.missingIds).toEqual([1]);

    const numbered = parseBatchResponse('0: 第一句\n1. 第二句', [0, 1]);
    expect(numbered.matched.get(0)).toBe('第一句');
    expect(numbered.matched.get(1)).toBe('第二句');
  });

  it('parses selection lookup JSON, normalizes definitions, and falls back to plain text', () => {
    const jsonRes = parseSelectionResponse(
      '```json\n{"translation":"瞬息万变","phonetic":"/ɪˈfɛmərəl/","partOfSpeech":"adj.","definitions":["短暂的","朝生暮死的"],"examples":[{"en":"Ephemeral joy","zh":"短暂的欢愉"}],"detectedLang":"en"}\n```',
    );
    expect(jsonRes).toEqual({
      translation: '瞬息万变',
      phonetic: '/ɪˈfɛmərəl/',
      partOfSpeech: 'adj.',
      explanation: '短暂的；朝生暮死的',
      examples: [{ source: 'Ephemeral joy', target: '短暂的欢愉' }],
      detectedLang: 'en',
    });

    const fallback = parseSelectionResponse('<think>hmm</think>这是一段直接译文', 'en');
    expect(fallback).toEqual({
      translation: '这是一段直接译文',
      detectedLang: 'en',
    });
  });
});

describe('TranslationCache', () => {
  it('supports hit/miss stats, LRU eviction, composite keys, and clear()', async () => {
    const cache = new TranslationCache({ memoryLimit: 2, disableIndexedDB: true });
    const k1 = buildCacheKey({
      text: 'Hello',
      targetLang: 'zh-CN',
      profileId: 'p1',
      model: 'm1',
      glossaryHash: 'g0',
      promptHash: 'p0',
    });
    const k2 = buildCacheKey({
      text: 'World',
      targetLang: 'zh-CN',
      profileId: 'p1',
      model: 'm1',
      glossaryHash: 'g0',
      promptHash: 'p0',
    });
    const k3 = buildCacheKey({
      text: 'Hello',
      targetLang: 'ja',
      profileId: 'p1',
      model: 'm1',
      glossaryHash: 'g0',
      promptHash: 'p0',
    });
    expect(k1).not.toBe(k3);

    await cache.setMany([
      { key: k1, value: '你好' },
      { key: k2, value: '世界' },
    ]);
    // Access k1 so k2 becomes least-recently-used.
    const hit1 = await cache.getMany([k1, k3]);
    expect(hit1.get(k1)).toBe('你好');
    expect(hit1.has(k3)).toBe(false);

    // Inserting k3 evicts k2.
    await cache.setMany([{ key: k3, value: 'こんにちは' }]);
    const afterEvict = await cache.getMany([k1, k2, k3]);
    expect(afterEvict.get(k1)).toBe('你好');
    expect(afterEvict.has(k2)).toBe(false);
    expect(afterEvict.get(k3)).toBe('こんにちは');

    const stats = await cache.getStats();
    expect(stats.entryCount).toBe(2);
    expect(stats.approxBytes).toBeGreaterThan(0);
    expect(stats.hitCount).toBe(3);
    expect(stats.missCount).toBe(2);

    const cleared = await cache.clear();
    expect(cleared).toBe(2);
    expect((await cache.getStats()).entryCount).toBe(0);
  });
});

describe('RequestQueue', () => {
  it('clamps concurrency between 1 and 12 and enforces limit', async () => {
    expect(clampConcurrency(0)).toBe(1);
    expect(clampConcurrency(99)).toBe(12);
    expect(clampConcurrency(undefined)).toBe(4);

    const queue = new RequestQueue();
    let running = 0;
    let maxSeen = 0;

    await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        queue.enqueue(
          async () => {
            running += 1;
            maxSeen = Math.max(maxSeen, running);
            await new Promise((r) => setTimeout(r, 15));
            running -= 1;
            return i;
          },
          { concurrency: 2 },
        ),
      ),
    );
    expect(maxSeen).toBe(2);
  });

  it('deduplicates concurrent identical requests and isolates single-caller aborts', async () => {
    const queue = new RequestQueue();
    let calls = 0;
    let finishTask!: (v: string) => void;

    const c1 = new AbortController();
    const c2 = new AbortController();

    const p1 = queue.enqueue(
      () => {
        calls += 1;
        return new Promise<string>((resolve) => {
          finishTask = resolve;
        });
      },
      { dedupeKey: 'same', signal: c1.signal },
    );

    const p2 = queue.enqueue(
      () => {
        calls += 1;
        return Promise.resolve('should-not-run');
      },
      { dedupeKey: 'same', signal: c2.signal },
    );

    c1.abort();
    await expect(p1).rejects.toThrow(/取消/);
    finishTask('shared-result');
    await expect(p2).resolves.toBe('shared-result');
    expect(calls).toBe(1);
  });

  it('retries transient errors with backoff and aborts tab controllers immediately', async () => {
    const queue = new RequestQueue();
    let attempts = 0;

    const val = await queue.enqueue(
      async () => {
        attempts += 1;
        if (attempts < 2) {
          throw new LLMError('429', { code: 'HTTP_429', status: 429, retryable: true, retryAfterMs: 10 });
        }
        return 'ok';
      },
      { retry: { maxRetries: 2, baseDelayMs: 10 } },
    );
    expect(val).toBe('ok');
    expect(attempts).toBe(2);

    const tabReg = queue.registerTabAbort(42);
    const pending = queue.enqueue(
      (sig) =>
        new Promise<string>((_, reject) => {
          sig.addEventListener('abort', () => reject(new LLMError('aborted', { code: 'ABORTED' })));
        }),
      { signal: tabReg.signal },
    );
    expect(queue.abortTab(42)).toBe(1);
    await expect(pending).rejects.toThrow(/取消|aborted/);
    tabReg.release();
  });
});

describe('engine partial mismatch recovery and handler', () => {
  const testConfig: ExtensionConfig = {
    ...DEFAULT_CONFIG,
    profiles: [createDefaultProfile('deepseek', { id: 'p-ds', apiKey: 'sk-test' })],
    activeProfileId: 'p-ds',
    glossary: [{ id: 'g1', source: 'API', target: '接口', enabled: true }],
  };

  it('recovers missing batch items and placeholder mismatches individually without losing others', async () => {
    const cache = new TranslationCache({ disableIndexedDB: true });
    const queue = new RequestQueue();
    const callLLMFn = vi.fn(async (_profile, _sys, userPrompt: string) => {
      if (userPrompt.includes('<t id="0">')) {
        // Intentionally omit id=1 and drop {{0}} from id=2.
        return {
          text: '<t id="0">调用接口</t>\n<t id="2">没有占位符</t>',
          usage: { prompt: 10, completion: 10, total: 20 },
        };
      }
      if (userPrompt === 'Second item') {
        return { text: '第二项', usage: { prompt: 4, completion: 2, total: 6 } };
      }
      if (userPrompt === 'Keep {{0}} safe') {
        return { text: '保留 {{0}} 安全', usage: { prompt: 5, completion: 4, total: 9 } };
      }
      return { text: '兜底' };
    });

    const res = await translateBatch(
      {
        items: [
          { id: 'a', text: 'Call API' },
          { id: 'b', text: 'Second item' },
          { id: 'c', text: 'Keep {{0}} safe' },
        ],
        targetLang: 'zh-CN',
      },
      7,
      { loadConfigFn: async () => testConfig, callLLMFn, cache, queue },
    );

    expect(res.ok).toBe(true);
    expect(res.items).toEqual([
      { id: 'a', text: '调用接口', fromCache: false },
      { id: 'b', text: '第二项', fromCache: false },
      { id: 'c', text: '保留 {{0}} 安全', fromCache: false },
    ]);
    expect(callLLMFn).toHaveBeenCalledTimes(3);
    expect(res.tokenUsage).toEqual({ prompt: 19, completion: 16, total: 35 });

    // Second call hits cache completely with zero extra LLM calls.
    const cached = await translateBatch(
      {
        items: [
          { id: 'a', text: 'Call API' },
          { id: 'b', text: 'Second item' },
        ],
        targetLang: 'zh-CN',
      },
      7,
      { loadConfigFn: async () => testConfig, callLLMFn, cache, queue },
    );
    expect(cached.cachedCount).toBe(2);
    expect(cached.items.every((i) => i.fromCache)).toBe(true);
    expect(callLLMFn).toHaveBeenCalledTimes(3);
  });

  it('triggers single-item recovery when a batch response drops a paired closing tag or atomic span', async () => {
    const cache = new TranslationCache({ disableIndexedDB: true });
    const queue = new RequestQueue();
    const callLLMFn = vi.fn(async (_profile, _sys, userPrompt: string) => {
      if (userPrompt.includes('<t id="0">')) {
        return {
          // id=0 drops {{/0}}, id=1 drops {{c0}}, id=2 is valid.
          text: [
            '<t id="0">阅读 {{0}}文档</t>',
            '<t id="1">运行命令</t>',
            '<t id="2">保持 {{0}}正常{{/0}}</t>',
          ].join('\n'),
          usage: { prompt: 12, completion: 12, total: 24 },
        };
      }
      if (userPrompt === 'Read {{0}}docs{{/0}}') {
        return { text: '阅读 {{0}}文档{{/0}}', usage: { prompt: 5, completion: 5, total: 10 } };
      }
      if (userPrompt === 'Run {{c0}}') {
        return { text: '运行 {{c0}}', usage: { prompt: 4, completion: 3, total: 7 } };
      }
      return { text: '兜底' };
    });

    const res = await translateBatch(
      {
        items: [
          { id: 'p1', text: 'Read {{0}}docs{{/0}}' },
          { id: 'p2', text: 'Run {{c0}}' },
          { id: 'p3', text: 'Keep {{0}}ok{{/0}}' },
        ],
        targetLang: 'zh-CN',
      },
      8,
      { loadConfigFn: async () => testConfig, callLLMFn, cache, queue },
    );

    expect(res.ok).toBe(true);
    expect(res.items).toEqual([
      { id: 'p1', text: '阅读 {{0}}文档{{/0}}', fromCache: false },
      { id: 'p2', text: '运行 {{c0}}', fromCache: false },
      { id: 'p3', text: '保持 {{0}}正常{{/0}}', fromCache: false },
    ]);
    expect(callLLMFn).toHaveBeenCalledTimes(3);
  });

  it('lookupSelection falls back gracefully on plain text replies', async () => {
    const res = await lookupSelection(
      { text: 'ephemeral', targetLang: 'zh-CN' },
      9,
      {
        loadConfigFn: async () => testConfig,
        callLLMFn: async () => ({ text: '短暂的；转瞬即逝的', model: 'deepseek-chat' }),
        queue: new RequestQueue(),
      },
    );
    expect(res.ok).toBe(true);
    expect(res.result?.translation).toBe('短暂的；转瞬即逝的');
    expect(res.model).toBe('deepseek-chat');
  });

  it('handleMessage routes PAGE_STATUS_UPDATE to badge and handles ABORT_TAB / GET_CACHE_STATS', async () => {
    const setBadgeText = vi.fn().mockResolvedValue(undefined);
    const setBadgeBackgroundColor = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('chrome', {
      action: { setBadgeText, setBadgeBackgroundColor },
    });

    const status: PageTranslationStatus = {
      tabId: 12,
      url: 'https://example.com',
      state: 'translating',
      mode: 'bilingual',
      targetLang: 'zh-CN',
      translatedCount: 5,
      totalCount: 10,
      pendingCount: 5,
      errorCount: 0,
      activeSkinId: 'deepseek',
      mood: 'translating',
    };

    const badgeRes = await handleMessage(
      { type: 'PAGE_STATUS_UPDATE', payload: status },
      {} as chrome.runtime.MessageSender,
    );
    expect(badgeRes).toEqual({ ok: true });
    expect(setBadgeText).toHaveBeenCalledWith({ text: '50%', tabId: 12 });
    expect(setBadgeBackgroundColor).toHaveBeenCalledWith({ color: '#1E6BB8', tabId: 12 });

    const abortRes = await handleMessage(
      { type: 'ABORT_TAB', payload: { tabId: 12 } },
      {} as chrome.runtime.MessageSender,
    );
    expect(abortRes).toEqual({ ok: true, aborted: 0 });

    const statsRes = await handleMessage(
      { type: 'GET_CACHE_STATS' },
      {} as chrome.runtime.MessageSender,
    );
    expect((statsRes as { ok: boolean }).ok).toBe(true);

    vi.unstubAllGlobals();
  });
});
