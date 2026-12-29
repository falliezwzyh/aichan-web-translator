import { afterEach, describe, expect, it, vi } from 'vitest';
import { API_PRESETS, createDefaultProfile } from '@/shared/constants';
import {
  callLLM,
  listProfileModels,
  mergeHeaders,
  normalizeClaudeModelsUrl,
  normalizeClaudeUrl,
  normalizeGeminiModelsUrl,
  normalizeGeminiUrl,
  normalizeOpenAIModelsUrl,
  normalizeOpenAIUrl,
  stripThinkingBlocks,
  testProfileConnection,
} from './index';
import { formatHttpError, parseRetryAfter } from '../errors';

function mockFetchResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return vi.fn().mockResolvedValue(
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    }),
  );
}

describe('URL normalization across all presets', () => {
  it('normalizes OpenAI-compatible preset URLs accurately', () => {
    expect(normalizeOpenAIUrl(API_PRESETS.deepseek.baseUrl)).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl('https://api.deepseek.com/v1/')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl('https://api.deepseek.com')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl('https://api.deepseek.com/chat/completions/')).toBe(
      'https://api.deepseek.com/chat/completions',
    );
    expect(normalizeOpenAIUrl(API_PRESETS.siliconflow.baseUrl)).toBe(
      'https://api.siliconflow.cn/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl(API_PRESETS.openrouter.baseUrl)).toBe(
      'https://openrouter.ai/api/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl(API_PRESETS.groq.baseUrl)).toBe(
      'https://api.groq.com/openai/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl('https://api.groq.com/openai')).toBe(
      'https://api.groq.com/openai/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl(API_PRESETS['gemini-openai'].baseUrl)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    );
    expect(normalizeOpenAIUrl('https://generativelanguage.googleapis.com/v1beta/')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    );
    expect(normalizeOpenAIUrl(API_PRESETS.ollama.baseUrl)).toBe(
      'http://localhost:11434/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl('http://localhost:11434')).toBe(
      'http://localhost:11434/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl('http://localhost:11434/')).toBe(
      'http://localhost:11434/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl(API_PRESETS.qwen.baseUrl)).toBe(
      'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl(API_PRESETS.kimi.baseUrl)).toBe(
      'https://api.moonshot.cn/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl(API_PRESETS.grok.baseUrl)).toBe(
      'https://api.x.ai/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl('https://proxy.example.com/custom')).toBe(
      'https://proxy.example.com/custom/v1/chat/completions',
    );
    expect(normalizeOpenAIUrl('https://proxy.example.com/custom/v2/chat/completions?foo=1')).toBe(
      'https://proxy.example.com/custom/v2/chat/completions?foo=1',
    );
  });

  it('normalizes native Gemini URLs', () => {
    expect(normalizeGeminiUrl(API_PRESETS['gemini-native'].baseUrl, 'gemini-2.5-flash')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    );
    expect(normalizeGeminiUrl('https://generativelanguage.googleapis.com', 'models/gemini-2.5-pro')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent',
    );
    expect(normalizeGeminiUrl('https://proxy.example.com/v1/models', 'gemini-2.5-flash')).toBe(
      'https://proxy.example.com/v1/models/gemini-2.5-flash:generateContent',
    );
  });

  it('normalizes native Claude URLs', () => {
    expect(normalizeClaudeUrl(API_PRESETS['claude-native'].baseUrl)).toBe(
      'https://api.anthropic.com/v1/messages',
    );
    expect(normalizeClaudeUrl('https://api.anthropic.com/v1/')).toBe(
      'https://api.anthropic.com/v1/messages',
    );
    expect(normalizeClaudeUrl('https://proxy.example.com/anthropic')).toBe(
      'https://proxy.example.com/anthropic/v1/messages',
    );
    expect(normalizeClaudeUrl('https://proxy.example.com/v1/messages/')).toBe(
      'https://proxy.example.com/v1/messages',
    );
  });
});

describe('thinking tag stripping and header merging', () => {
  it('strips closed and unclosed <think> reasoning blocks', () => {
    expect(stripThinkingBlocks('<think>step 1\nstep 2</think>\n你好世界')).toBe('你好世界');
    expect(stripThinkingBlocks('<THINK>reasoning</THINK>Hello')).toBe('Hello');
    expect(stripThinkingBlocks('你好<think>unclosed reasoning')).toBe('你好');
    expect(stripThinkingBlocks('<think>only reasoning')).toBe('');
  });

  it('merges customHeaders case-insensitively and drops blank values', () => {
    const merged = mergeHeaders(
      { 'Content-Type': 'application/json', Authorization: 'Bearer old' },
      { authorization: 'Bearer new', 'X-Custom': 'yes', 'Content-Type': '   ' },
    );
    expect(merged).toEqual({
      authorization: 'Bearer new',
      'X-Custom': 'yes',
    });
  });
});

describe('protocol adapters', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('omits Authorization header for local Ollama when apiKey is blank and strips <think>', async () => {
    const fetchMock = mockFetchResponse({
      model: 'qwen2.5:7b',
      choices: [{ message: { content: '<think>drafting</think>你好，世界' } }],
      usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
    });
    vi.stubGlobal('fetch', fetchMock);

    const profile = createDefaultProfile('ollama', {
      apiKey: '   ',
      customHeaders: { 'X-Client': 'aichan' },
    });

    const res = await callLLM(profile, 'system', 'Hello, world');
    expect(res.text).toBe('你好，世界');
    expect(res.usage).toEqual({ prompt: 12, completion: 8, total: 20 });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:11434/v1/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    expect(headers['X-Client']).toBe('aichan');
  });

  it('sends Gemini native headers/body and ignores thought parts', async () => {
    const fetchMock = mockFetchResponse({
      modelVersion: 'gemini-2.5-flash',
      candidates: [
        {
          content: {
            parts: [
              { text: 'internal reasoning', thought: true },
              { text: '星芒' },
              { text: '紫蓝' },
            ],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 4, totalTokenCount: 19 },
    });
    vi.stubGlobal('fetch', fetchMock);

    const profile = createDefaultProfile('gemini-native', { apiKey: 'AIza-test' });
    const res = await callLLM(profile, 'Be concise', 'Starlight');
    expect(res.text).toBe('星芒紫蓝');
    expect(res.usage).toEqual({ prompt: 15, completion: 4, total: 19 });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    );
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('AIza-test');
    const parsedBody = JSON.parse(String(init.body));
    expect(parsedBody.systemInstruction).toEqual({ parts: [{ text: 'Be concise' }] });
    expect(parsedBody.contents[0].parts[0].text).toBe('Starlight');
  });

  it('reports Gemini safety block clearly', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchResponse({ promptFeedback: { blockReason: 'SAFETY' } }),
    );
    const profile = createDefaultProfile('gemini-native', { apiKey: 'AIza-test' });
    await expect(callLLM(profile, 'sys', 'text')).rejects.toThrow(/SAFETY/);
  });

  it('sends Claude native headers/body and parses text blocks + usage', async () => {
    const fetchMock = mockFetchResponse({
      model: 'claude-sonnet-4-20250514',
      content: [
        { type: 'thinking', text: 'skip' },
        { type: 'text', text: '温柔的译文' },
      ],
      usage: { input_tokens: 20, output_tokens: 6 },
    });
    vi.stubGlobal('fetch', fetchMock);

    const profile = createDefaultProfile('claude-native', { apiKey: 'sk-ant-test' });
    const res = await callLLM(profile, 'Translate faithfully', 'Gentle text');
    expect(res.text).toBe('温柔的译文');
    expect(res.usage).toEqual({ prompt: 20, completion: 6, total: 26 });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('sk-ant-test');
    expect(headers['anthropic-version']).toBe('2023-06-01');
    expect(headers['anthropic-dangerous-direct-browser-access']).toBe('true');

    const body = JSON.parse(String(init.body));
    expect(body.system).toBe('Translate faithfully');
    expect(body.max_tokens).toBeGreaterThan(0);
    expect(body.messages).toEqual([{ role: 'user', content: 'Gentle text' }]);
  });

  it('formats HTTP errors and Retry-After accurately', () => {
    const e401 = formatHttpError(401, JSON.stringify({ error: { message: 'bad key' } }), 'DS');
    expect(e401.retryable).toBe(false);
    expect(e401.code).toBe('HTTP_401');

    const e429 = formatHttpError(429, '{"error":"rate limit"}', 'DS', '2');
    expect(e429.retryable).toBe(true);
    expect(e429.retryAfterMs).toBe(2000);

    const e503 = formatHttpError(503, 'service down', 'DS');
    expect(e503.retryable).toBe(true);
    expect(parseRetryAfter('1.5')).toBe(1500);
  });

  it('testProfileConnection returns live latency and sample output or error', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchResponse({
        model: 'deepseek-chat',
        choices: [{ message: { content: '你好，世界！' } }],
      }),
    );
    const okResult = await testProfileConnection(
      createDefaultProfile('deepseek', { apiKey: 'sk-ok' }),
    );
    expect(okResult.ok).toBe(true);
    expect(okResult.sampleOutput).toBe('你好，世界！');
    expect(okResult.latencyMs).toBeGreaterThanOrEqual(0);

    const missingKey = await testProfileConnection(
      createDefaultProfile('deepseek', { apiKey: '' }),
    );
    expect(missingKey.ok).toBe(false);
    expect(missingKey.error).toMatch(/API Key/);
  });

  it('normalizes model-list URLs and fetches models across OpenAI, Ollama, Gemini, and Claude', async () => {
    expect(normalizeOpenAIModelsUrl('https://api.deepseek.com/v1')).toBe(
      'https://api.deepseek.com/v1/models',
    );
    expect(normalizeOpenAIModelsUrl('https://openrouter.ai/api/v1/chat/completions')).toBe(
      'https://openrouter.ai/api/v1/models',
    );
    expect(normalizeOpenAIModelsUrl('http://localhost:11434')).toBe(
      'http://localhost:11434/v1/models',
    );
    expect(normalizeGeminiModelsUrl('https://generativelanguage.googleapis.com/v1beta')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
    );
    expect(normalizeClaudeModelsUrl('https://api.anthropic.com/v1')).toBe(
      'https://api.anthropic.com/v1/models?limit=100',
    );

    const openAiFetch = mockFetchResponse({
      data: [
        { id: 'text-embedding-3-small' },
        { id: 'deepseek-reasoner' },
        { id: 'deepseek-chat' },
        { id: 'deepseek-chat' },
      ],
    });
    vi.stubGlobal('fetch', openAiFetch);
    const dsRes = await listProfileModels(
      createDefaultProfile('deepseek', { apiKey: 'sk-test', model: '' }),
    );
    expect(dsRes.ok).toBe(true);
    expect(dsRes.models).toEqual(['deepseek-chat', 'deepseek-reasoner', 'text-embedding-3-small']);
    expect((openAiFetch.mock.calls[0] as [string])[0]).toBe('https://api.deepseek.com/v1/models');

    const ollamaFetch = mockFetchResponse({
      models: [{ name: 'qwen2.5:7b' }, { name: 'llama3.2:latest' }],
    });
    vi.stubGlobal('fetch', ollamaFetch);
    const olRes = await listProfileModels(createDefaultProfile('ollama', { apiKey: '' }));
    expect(olRes.ok).toBe(true);
    expect(olRes.models).toEqual(['llama3.2:latest', 'qwen2.5:7b']);

    const geminiFetch = mockFetchResponse({
      models: [
        { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
      ],
    });
    vi.stubGlobal('fetch', geminiFetch);
    const gmRes = await listProfileModels(
      createDefaultProfile('gemini-native', { apiKey: 'AIza-test' }),
    );
    expect(gmRes.ok).toBe(true);
    expect(gmRes.models).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro']);

    const claudeFetch = mockFetchResponse({
      data: [{ id: 'claude-sonnet-4-20250514' }, { id: 'claude-3-5-haiku-20241022' }],
    });
    vi.stubGlobal('fetch', claudeFetch);
    const clRes = await listProfileModels(
      createDefaultProfile('claude-native', { apiKey: 'sk-ant-test' }),
    );
    expect(clRes.ok).toBe(true);
    expect(clRes.models).toEqual(['claude-3-5-haiku-20241022', 'claude-sonnet-4-20250514']);
    const [, clInit] = claudeFetch.mock.calls[0] as [string, RequestInit];
    expect((clInit.headers as Record<string, string>)['x-api-key']).toBe('sk-ant-test');
    expect((clInit.headers as Record<string, string>)['anthropic-version']).toBe('2023-06-01');
  });
});
