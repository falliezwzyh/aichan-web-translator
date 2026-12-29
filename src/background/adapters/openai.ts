import type { ApiProfile, TokenUsage } from '@/shared/types';
import { LLMError, formatHttpError } from '../errors';
import {
  clampTemperature,
  fetchWithTimeout,
  mergeHeaders,
  parseBaseUrl,
  stripThinkingBlocks,
  trimTrailingSlashes,
  type LLMCallOptions,
  type LLMCallResult,
} from './shared';

/**
 * Normalizes any OpenAI-compatible base URL into a `/chat/completions` endpoint.
 * Handles:
 * - Bare origins (`http://localhost:11434`, `https://api.deepseek.com`) -> `/v1/chat/completions`
 * - Versioned paths (`/v1`, `/api/v1`, `/openai/v1`, `/compatible-mode/v1`, `/v1beta/openai`) -> `/chat/completions`
 * - Gemini host without `/openai` (`https://generativelanguage.googleapis.com/v1beta`) -> `/v1beta/openai/chat/completions`
 * - Already-complete endpoints ending in `/chat/completions` -> unchanged (trailing slash trimmed)
 * - Trailing slashes and preserved query strings
 */
export function normalizeOpenAIUrl(baseUrl: string): string {
  const url = parseBaseUrl(baseUrl);
  const path = trimTrailingSlashes(url.pathname);
  const host = url.hostname.toLowerCase();

  if (/\/chat\/completions$/i.test(path)) {
    url.pathname = path;
    return url.toString();
  }

  if (host === 'generativelanguage.googleapis.com' && /\/v\d+(?:alpha|beta)?$/i.test(path)) {
    url.pathname = `${path}/openai/chat/completions`;
    return url.toString();
  }

  if (!path) {
    url.pathname = '/v1/chat/completions';
    return url.toString();
  }

  if (/(?:\/v\d+(?:alpha|beta)?(?:\/openai)?|\/compatible-mode\/v\d+|\/openai)$/i.test(path)) {
    if (/\/openai$/i.test(path) && !/\/v\d+(?:alpha|beta)?\/openai$/i.test(path)) {
      url.pathname = `${path}/v1/chat/completions`;
    } else {
      url.pathname = `${path}/chat/completions`;
    }
    return url.toString();
  }

  url.pathname = `${path}/v1/chat/completions`;
  return url.toString();
}

/**
 * Normalizes any OpenAI-compatible base URL into a `/models` endpoint.
 */
export function normalizeOpenAIModelsUrl(baseUrl: string): string {
  const endpoint = normalizeOpenAIUrl(baseUrl);
  const url = new URL(endpoint);
  url.pathname = url.pathname.replace(/\/chat\/completions$/i, '/models');
  return url.toString();
}

interface OpenAIModelsResponse {
  data?: Array<{ id?: string }>;
  models?: Array<{ name?: string; id?: string }>;
  error?: { message?: string };
}

export async function listOpenAIModels(
  profile: ApiProfile,
  options: Pick<LLMCallOptions, 'signal' | 'timeoutMs'> = {},
): Promise<string[]> {
  const endpoint = normalizeOpenAIModelsUrl(profile.baseUrl);
  const providerLabel = profile.name || 'OpenAI 兼容接口';

  const baseHeaders: Record<string, string> = {};
  const trimmedKey = profile.apiKey?.trim() ?? '';
  if (trimmedKey) {
    baseHeaders.Authorization = `Bearer ${trimmedKey}`;
  }
  const headers = mergeHeaders(baseHeaders, profile.customHeaders);

  const response = await fetchWithTimeout(
    endpoint,
    { method: 'GET', headers },
    { signal: options.signal, timeoutMs: options.timeoutMs, providerLabel },
  );

  const rawBody = await response.text();
  if (!response.ok) {
    throw formatHttpError(
      response.status,
      rawBody,
      providerLabel,
      response.headers?.get?.('retry-after'),
    );
  }

  let data: OpenAIModelsResponse;
  try {
    data = JSON.parse(rawBody) as OpenAIModelsResponse;
  } catch (err) {
    throw new LLMError(`${providerLabel} 返回了无法解析的模型列表响应`, {
      code: 'INVALID_RESPONSE',
      retryable: false,
      cause: err,
    });
  }

  if (data.error?.message) {
    throw new LLMError(`${providerLabel} 接口返回错误：${data.error.message}`, {
      code: 'API_ERROR',
      retryable: false,
    });
  }

  const ids = new Set<string>();
  if (Array.isArray(data.data)) {
    for (const item of data.data) {
      if (item && typeof item.id === 'string' && item.id.trim()) {
        ids.add(item.id.trim());
      }
    }
  }
  if (Array.isArray(data.models)) {
    for (const item of data.models) {
      const raw = typeof item?.id === 'string' ? item.id : item?.name;
      if (typeof raw === 'string' && raw.trim()) {
        ids.add(raw.trim().replace(/^models\//i, ''));
      }
    }
  }
  return Array.from(ids);
}

interface OpenAIChatCompletionResponse {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
      reasoning_content?: string;
    };
    finish_reason?: string;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: { message?: string };
}

function extractOpenAIContent(data: OpenAIChatCompletionResponse): string {
  const content = data.choices?.[0]?.message?.content;
  if (typeof content === 'string') {
    return stripThinkingBlocks(content);
  }
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => (part && typeof part.text === 'string' ? part.text : ''))
      .join('');
    return stripThinkingBlocks(joined);
  }
  return '';
}

function extractOpenAIUsage(usage: OpenAIChatCompletionResponse['usage']): TokenUsage | undefined {
  if (!usage) return undefined;
  const prompt = Number.isFinite(usage.prompt_tokens) ? usage.prompt_tokens : undefined;
  const completion = Number.isFinite(usage.completion_tokens)
    ? usage.completion_tokens
    : undefined;
  const total = Number.isFinite(usage.total_tokens)
    ? usage.total_tokens
    : prompt !== undefined && completion !== undefined
      ? prompt + completion
      : undefined;
  if (prompt === undefined && completion === undefined && total === undefined) return undefined;
  return { prompt, completion, total };
}

export async function callOpenAI(
  profile: ApiProfile,
  systemPrompt: string,
  userPrompt: string,
  options: LLMCallOptions = {},
): Promise<LLMCallResult> {
  const endpoint = normalizeOpenAIUrl(profile.baseUrl);
  const providerLabel = profile.name || 'OpenAI 兼容接口';

  if (!profile.model?.trim()) {
    throw new LLMError(`${providerLabel} 未填写模型名称`, {
      code: 'MISSING_MODEL',
      retryable: false,
    });
  }

  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const trimmedKey = profile.apiKey?.trim() ?? '';
  if (trimmedKey) {
    baseHeaders.Authorization = `Bearer ${trimmedKey}`;
  }
  const headers = mergeHeaders(baseHeaders, profile.customHeaders);

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (systemPrompt.trim()) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  messages.push({ role: 'user', content: userPrompt });

  const body: Record<string, unknown> = {
    model: profile.model.trim(),
    messages,
    temperature: clampTemperature(options.temperature ?? profile.temperature),
    stream: false,
  };
  if (options.maxTokens && options.maxTokens > 0) {
    body.max_tokens = Math.round(options.maxTokens);
  }

  const response = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    },
    {
      signal: options.signal,
      timeoutMs: options.timeoutMs,
      providerLabel,
    },
  );

  const rawBody = await response.text();
  if (!response.ok) {
    throw formatHttpError(
      response.status,
      rawBody,
      providerLabel,
      response.headers?.get?.('retry-after'),
    );
  }

  let data: OpenAIChatCompletionResponse;
  try {
    data = JSON.parse(rawBody) as OpenAIChatCompletionResponse;
  } catch (err) {
    throw new LLMError(`${providerLabel} 返回了无法解析的 JSON 响应`, {
      code: 'INVALID_RESPONSE',
      retryable: false,
      cause: err,
    });
  }

  if (data.error?.message) {
    throw new LLMError(`${providerLabel} 接口返回错误：${data.error.message}`, {
      code: 'API_ERROR',
      retryable: false,
    });
  }

  const text = extractOpenAIContent(data);
  if (!text) {
    throw new LLMError(`${providerLabel} 返回内容为空`, {
      code: 'EMPTY_RESPONSE',
      retryable: false,
    });
  }

  return {
    text,
    usage: extractOpenAIUsage(data.usage),
    model: data.model || profile.model.trim(),
  };
}
