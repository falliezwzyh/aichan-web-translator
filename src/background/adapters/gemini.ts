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
 * Normalizes a native Gemini API base URL into `{base}/models/{model}:generateContent`.
 */
export function normalizeGeminiUrl(baseUrl: string, model: string): string {
  const url = parseBaseUrl(baseUrl);
  const path = trimTrailingSlashes(url.pathname);
  const cleanModel = model.trim().replace(/^models\//i, '');

  if (/:generateContent$/i.test(path)) {
    url.pathname = path;
    return url.toString();
  }

  if (!cleanModel) {
    throw new LLMError('Gemini 未填写模型名称', {
      code: 'MISSING_MODEL',
      retryable: false,
    });
  }

  const encodedModel = encodeURIComponent(cleanModel);

  if (/\/models$/i.test(path)) {
    url.pathname = `${path}/${encodedModel}:generateContent`;
    return url.toString();
  }

  if (!path) {
    url.pathname = `/v1beta/models/${encodedModel}:generateContent`;
    return url.toString();
  }

  if (/\/v\d+(?:alpha|beta)?$/i.test(path)) {
    url.pathname = `${path}/models/${encodedModel}:generateContent`;
    return url.toString();
  }

  url.pathname = `${path}/v1beta/models/${encodedModel}:generateContent`;
  return url.toString();
}

/**
 * Normalizes a native Gemini API base URL into `{base}/v1beta/models?pageSize=200`.
 */
export function normalizeGeminiModelsUrl(baseUrl: string): string {
  const url = parseBaseUrl(baseUrl);
  let path = trimTrailingSlashes(url.pathname);
  path = path.replace(/\/models\/[^/]+:generateContent$/i, '');
  path = path.replace(/\/models$/i, '');

  if (!path) {
    url.pathname = '/v1beta/models';
  } else if (/\/v\d+(?:alpha|beta)?$/i.test(path)) {
    url.pathname = `${path}/models`;
  } else {
    url.pathname = `${path}/v1beta/models`;
  }

  if (!url.searchParams.has('pageSize')) {
    url.searchParams.set('pageSize', '200');
  }
  return url.toString();
}

interface GeminiModelsResponse {
  models?: Array<{
    name?: string;
    supportedGenerationMethods?: string[];
  }>;
  error?: { message?: string };
}

export async function listGeminiModels(
  profile: ApiProfile,
  options: Pick<LLMCallOptions, 'signal' | 'timeoutMs'> = {},
): Promise<string[]> {
  const providerLabel = profile.name || 'Gemini 原生接口';
  const endpoint = normalizeGeminiModelsUrl(profile.baseUrl);

  const baseHeaders: Record<string, string> = {};
  const trimmedKey = profile.apiKey?.trim() ?? '';
  if (trimmedKey) {
    baseHeaders['x-goog-api-key'] = trimmedKey;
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

  let data: GeminiModelsResponse;
  try {
    data = JSON.parse(rawBody) as GeminiModelsResponse;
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
  for (const item of data.models ?? []) {
    if (!item || typeof item.name !== 'string') continue;
    if (
      Array.isArray(item.supportedGenerationMethods) &&
      item.supportedGenerationMethods.length > 0 &&
      !item.supportedGenerationMethods.includes('generateContent')
    ) {
      continue;
    }
    const clean = item.name.trim().replace(/^models\//i, '');
    if (clean) ids.add(clean);
  }
  return Array.from(ids);
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
    finishReason?: string;
  }>;
  promptFeedback?: {
    blockReason?: string;
  };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  modelVersion?: string;
  error?: { message?: string };
}

function extractGeminiUsage(
  meta: GeminiGenerateContentResponse['usageMetadata'],
): TokenUsage | undefined {
  if (!meta) return undefined;
  const prompt = Number.isFinite(meta.promptTokenCount) ? meta.promptTokenCount : undefined;
  const completion = Number.isFinite(meta.candidatesTokenCount)
    ? meta.candidatesTokenCount
    : undefined;
  const total = Number.isFinite(meta.totalTokenCount) ? meta.totalTokenCount : undefined;
  if (prompt === undefined && completion === undefined && total === undefined) return undefined;
  return { prompt, completion, total };
}

export async function callGemini(
  profile: ApiProfile,
  systemPrompt: string,
  userPrompt: string,
  options: LLMCallOptions = {},
): Promise<LLMCallResult> {
  const providerLabel = profile.name || 'Gemini 原生接口';
  const endpoint = normalizeGeminiUrl(profile.baseUrl, profile.model);

  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const trimmedKey = profile.apiKey?.trim() ?? '';
  if (trimmedKey) {
    baseHeaders['x-goog-api-key'] = trimmedKey;
  }
  const headers = mergeHeaders(baseHeaders, profile.customHeaders);

  const generationConfig: Record<string, unknown> = {
    temperature: clampTemperature(options.temperature ?? profile.temperature),
  };
  if (options.maxTokens && options.maxTokens > 0) {
    generationConfig.maxOutputTokens = Math.round(options.maxTokens);
  }

  const body: Record<string, unknown> = {
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig,
  };
  if (systemPrompt.trim()) {
    body.systemInstruction = {
      parts: [{ text: systemPrompt }],
    };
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

  let data: GeminiGenerateContentResponse;
  try {
    data = JSON.parse(rawBody) as GeminiGenerateContentResponse;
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

  if (data.promptFeedback?.blockReason) {
    throw new LLMError(
      `${providerLabel} 内容被安全策略拦截（${data.promptFeedback.blockReason}）`,
      { code: 'SAFETY_BLOCKED', retryable: false },
    );
  }

  const candidate = data.candidates?.[0];
  const parts = candidate?.content?.parts ?? [];
  const text = stripThinkingBlocks(
    parts
      .filter((part) => part && part.thought !== true && typeof part.text === 'string')
      .map((part) => part.text as string)
      .join(''),
  );

  if (!text) {
    if (candidate?.finishReason === 'SAFETY' || candidate?.finishReason === 'RECITATION') {
      throw new LLMError(`${providerLabel} 内容被策略拦截（${candidate.finishReason}）`, {
        code: 'SAFETY_BLOCKED',
        retryable: false,
      });
    }
    throw new LLMError(`${providerLabel} 返回内容为空`, {
      code: 'EMPTY_RESPONSE',
      retryable: false,
    });
  }

  return {
    text,
    usage: extractGeminiUsage(data.usageMetadata),
    model: data.modelVersion || profile.model.trim(),
  };
}
