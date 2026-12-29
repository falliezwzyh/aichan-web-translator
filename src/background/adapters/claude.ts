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

const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_MAX_TOKENS = 4096;

/**
 * Normalizes an Anthropic Claude API base URL into `{base}/v1/messages`.
 */
export function normalizeClaudeUrl(baseUrl: string): string {
  const url = parseBaseUrl(baseUrl);
  const path = trimTrailingSlashes(url.pathname);

  if (/\/messages$/i.test(path)) {
    url.pathname = path;
    return url.toString();
  }

  if (!path) {
    url.pathname = '/v1/messages';
    return url.toString();
  }

  if (/\/v\d+(?:alpha|beta)?$/i.test(path)) {
    url.pathname = `${path}/messages`;
    return url.toString();
  }

  url.pathname = `${path}/v1/messages`;
  return url.toString();
}

/**
 * Normalizes an Anthropic Claude API base URL into `{base}/v1/models?limit=100`.
 */
export function normalizeClaudeModelsUrl(baseUrl: string): string {
  const endpoint = normalizeClaudeUrl(baseUrl);
  const url = new URL(endpoint);
  url.pathname = url.pathname.replace(/\/messages$/i, '/models');
  if (!url.searchParams.has('limit')) {
    url.searchParams.set('limit', '100');
  }
  return url.toString();
}

interface ClaudeModelsResponse {
  data?: Array<{ id?: string }>;
  error?: { type?: string; message?: string };
}

export async function listClaudeModels(
  profile: ApiProfile,
  options: Pick<LLMCallOptions, 'signal' | 'timeoutMs'> = {},
): Promise<string[]> {
  const providerLabel = profile.name || 'Claude 原生接口';
  const endpoint = normalizeClaudeModelsUrl(profile.baseUrl);

  const baseHeaders: Record<string, string> = {
    'anthropic-version': ANTHROPIC_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  const trimmedKey = profile.apiKey?.trim() ?? '';
  if (trimmedKey) {
    baseHeaders['x-api-key'] = trimmedKey;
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

  let data: ClaudeModelsResponse;
  try {
    data = JSON.parse(rawBody) as ClaudeModelsResponse;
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
  for (const item of data.data ?? []) {
    if (item && typeof item.id === 'string' && item.id.trim()) {
      ids.add(item.id.trim());
    }
  }
  return Array.from(ids);
}

interface ClaudeMessagesResponse {
  model?: string;
  content?: Array<{
    type?: string;
    text?: string;
  }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
  error?: {
    type?: string;
    message?: string;
  };
}

function extractClaudeUsage(usage: ClaudeMessagesResponse['usage']): TokenUsage | undefined {
  if (!usage) return undefined;
  const prompt = Number.isFinite(usage.input_tokens) ? usage.input_tokens : undefined;
  const completion = Number.isFinite(usage.output_tokens) ? usage.output_tokens : undefined;
  const total =
    prompt !== undefined && completion !== undefined ? prompt + completion : undefined;
  if (prompt === undefined && completion === undefined) return undefined;
  return { prompt, completion, total };
}

export async function callClaude(
  profile: ApiProfile,
  systemPrompt: string,
  userPrompt: string,
  options: LLMCallOptions = {},
): Promise<LLMCallResult> {
  const providerLabel = profile.name || 'Claude 原生接口';
  const endpoint = normalizeClaudeUrl(profile.baseUrl);

  if (!profile.model?.trim()) {
    throw new LLMError(`${providerLabel} 未填写模型名称`, {
      code: 'MISSING_MODEL',
      retryable: false,
    });
  }

  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': ANTHROPIC_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  const trimmedKey = profile.apiKey?.trim() ?? '';
  if (trimmedKey) {
    baseHeaders['x-api-key'] = trimmedKey;
  }
  const headers = mergeHeaders(baseHeaders, profile.customHeaders);

  const body: Record<string, unknown> = {
    model: profile.model.trim(),
    max_tokens: options.maxTokens && options.maxTokens > 0 ? Math.round(options.maxTokens) : DEFAULT_MAX_TOKENS,
    messages: [{ role: 'user', content: userPrompt }],
  };
  if (systemPrompt.trim()) {
    body.system = systemPrompt;
  }
  // Anthropic supports temperatures in [0, 1].
  body.temperature = Math.min(1, clampTemperature(options.temperature ?? profile.temperature));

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

  let data: ClaudeMessagesResponse;
  try {
    data = JSON.parse(rawBody) as ClaudeMessagesResponse;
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

  const text = stripThinkingBlocks(
    (data.content ?? [])
      .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text as string)
      .join(''),
  );

  if (!text) {
    throw new LLMError(`${providerLabel} 返回内容为空`, {
      code: 'EMPTY_RESPONSE',
      retryable: false,
    });
  }

  return {
    text,
    usage: extractClaudeUsage(data.usage),
    model: data.model || profile.model.trim(),
  };
}
