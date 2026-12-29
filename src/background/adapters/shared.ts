import type { TokenUsage } from '@/shared/types';
import { LLMError, isAbortError, toLLMError } from '../errors';

export const DEFAULT_REQUEST_TIMEOUT_MS = 45_000;
export const TEST_REQUEST_TIMEOUT_MS = 20_000;

export interface LLMCallOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  maxTokens?: number;
  temperature?: number;
}

export interface LLMCallResult {
  text: string;
  usage?: TokenUsage;
  model?: string;
}

/**
 * Strips `<think>...</think>` reasoning blocks emitted by models such as
 * DeepSeek-R1, QwQ, or reasoning proxies. Handles unclosed `<think>` tags
 * defensively so stray reasoning traces never leak into translations.
 */
export function stripThinkingBlocks(raw: string): string {
  if (!raw) return '';
  let text = raw.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '');
  const openIdx = text.search(/<think\b[^>]*>/i);
  if (openIdx !== -1) {
    text = text.slice(0, openIdx);
  }
  return text.trim();
}

/**
 * Merges base headers with user-defined custom headers using case-insensitive
 * keys so custom headers override defaults cleanly without duplicates.
 * Blank/whitespace-only header values are omitted.
 */
export function mergeHeaders(
  base: Record<string, string>,
  custom?: Record<string, string>,
): Record<string, string> {
  const result = new Map<string, { name: string; value: string }>();

  const apply = (entries?: Record<string, string>) => {
    if (!entries) return;
    for (const [rawKey, rawVal] of Object.entries(entries)) {
      const name = rawKey.trim();
      if (!name) continue;
      if (typeof rawVal !== 'string') continue;
      const value = rawVal.trim();
      if (!value) {
        result.delete(name.toLowerCase());
        continue;
      }
      result.set(name.toLowerCase(), { name, value });
    }
  };

  apply(base);
  apply(custom);

  const output: Record<string, string> = {};
  for (const { name, value } of result.values()) {
    output[name] = value;
  }
  return output;
}

export function clampTemperature(value: number | undefined, fallback = 0.2): number {
  const target = Number.isFinite(value) ? (value as number) : fallback;
  return Math.min(2, Math.max(0, target));
}

export function parseBaseUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new LLMError('API Base URL 不能为空', { code: 'INVALID_URL', retryable: false });
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new LLMError(`不支持的协议：${url.protocol}`, {
        code: 'INVALID_URL',
        retryable: false,
      });
    }
    return url;
  } catch (err) {
    if (err instanceof LLMError) throw err;
    throw new LLMError(`无效的 API Base URL：${trimmed}`, {
      code: 'INVALID_URL',
      retryable: false,
      cause: err,
    });
  }
}

export function trimTrailingSlashes(pathname: string): string {
  return pathname.replace(/\/+$/, '');
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  options: { signal?: AbortSignal; timeoutMs?: number; providerLabel: string },
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(options.signal?.reason);
  };

  if (options.signal) {
    if (options.signal.aborted) {
      throw new LLMError('请求已取消', { code: 'ABORTED', retryable: false });
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('timeout'));
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new LLMError(`${options.providerLabel} 请求超时（${Math.round(timeoutMs / 1000)}s）`, {
        code: 'TIMEOUT',
        retryable: true,
        cause: err,
      });
    }
    if (options.signal?.aborted || isAbortError(err)) {
      throw new LLMError('请求已取消', { code: 'ABORTED', retryable: false, cause: err });
    }
    throw toLLMError(err, options.providerLabel);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}
