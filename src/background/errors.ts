export interface LLMErrorOptions {
  code: string;
  status?: number;
  retryable?: boolean;
  retryAfterMs?: number;
  cause?: unknown;
}

export class LLMError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;

  constructor(message: string, options: LLMErrorOptions) {
    super(message);
    this.name = 'LLMError';
    this.code = options.code;
    this.status = options.status;
    this.retryable = options.retryable ?? false;
    this.retryAfterMs = options.retryAfterMs;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: string };
  return e.name === 'AbortError' || e.code === 'ABORTED';
}

export function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

export function parseRetryAfter(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const diff = parsedDate - Date.now();
    return diff > 0 ? diff : 0;
  }

  return undefined;
}

function extractApiErrorDetail(bodyText: string): string {
  const trimmed = bodyText.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: string | { message?: string; code?: string; type?: string; status?: string };
      message?: string;
      detail?: string;
    };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
    if (parsed.error && typeof parsed.error === 'object') {
      const msg = parsed.error.message?.trim();
      const subCode = parsed.error.code ?? parsed.error.status ?? parsed.error.type;
      if (msg && subCode) return `${msg} (${subCode})`;
      if (msg) return msg;
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim();
    }
    if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
      return parsed.detail.trim();
    }
  } catch {
    // Plain text error body.
  }
  return trimmed.slice(0, 280);
}

export function formatHttpError(
  status: number,
  bodyText: string,
  providerLabel: string,
  retryAfterHeader?: string | null,
): LLMError {
  const detail = extractApiErrorDetail(bodyText);
  const suffix = detail ? `：${detail}` : '';
  const retryAfterMs = parseRetryAfter(retryAfterHeader);

  if (status === 401) {
    return new LLMError(`${providerLabel} 鉴权失败（401），请检查 API Key 是否正确${suffix}`, {
      code: 'HTTP_401',
      status,
      retryable: false,
    });
  }
  if (status === 403) {
    return new LLMError(`${providerLabel} 拒绝访问（403），请检查权限、余额或地区限制${suffix}`, {
      code: 'HTTP_403',
      status,
      retryable: false,
    });
  }
  if (status === 404) {
    return new LLMError(
      `${providerLabel} 接口或模型不存在（404），请检查 Base URL 与模型名称${suffix}`,
      {
        code: 'HTTP_404',
        status,
        retryable: false,
      },
    );
  }
  if (status === 429) {
    return new LLMError(`${providerLabel} 请求过于频繁或额度超限（429）${suffix}`, {
      code: 'HTTP_429',
      status,
      retryable: true,
      retryAfterMs,
    });
  }
  if (status >= 500) {
    return new LLMError(`${providerLabel} 服务暂时不可用（${status}）${suffix}`, {
      code: `HTTP_${status}`,
      status,
      retryable: isRetryableStatus(status),
      retryAfterMs,
    });
  }
  return new LLMError(`${providerLabel} 请求失败（HTTP ${status}）${suffix}`, {
    code: `HTTP_${status}`,
    status,
    retryable: false,
  });
}

export function toLLMError(err: unknown, fallbackLabel = 'LLM'): LLMError {
  if (err instanceof LLMError) return err;
  if (isAbortError(err)) {
    return new LLMError('请求已取消', { code: 'ABORTED', retryable: false, cause: err });
  }
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  const isNetworkFailure =
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout');
  return new LLMError(`${fallbackLabel} 请求异常：${msg}`, {
    code: isNetworkFailure ? 'NETWORK_ERROR' : 'UNKNOWN_ERROR',
    retryable: isNetworkFailure,
    cause: err,
  });
}
