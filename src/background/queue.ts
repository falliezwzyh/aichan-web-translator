import { LLMError, isAbortError } from './errors';

export const MIN_CONCURRENCY = 1;
export const MAX_CONCURRENCY = 12;
export const DEFAULT_CONCURRENCY = 4;
const MAX_RETRY_AFTER_MS = 15_000;

export function clampConcurrency(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_CONCURRENCY;
  return Math.min(MAX_CONCURRENCY, Math.max(MIN_CONCURRENCY, Math.round(value as number)));
}

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  signal?: AbortSignal;
  randomFn?: () => number;
}

export interface EnqueueOptions {
  concurrency?: number;
  dedupeKey?: string;
  signal?: AbortSignal;
  retry?: RetryOptions;
}

function abortError(): LLMError {
  return new LLMError('请求已取消', { code: 'ABORTED', retryable: false });
}

export function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(abortError());
  }
  if (ms <= 0) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

export async function withRetry<T>(
  task: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxRetries = Math.max(0, options.maxRetries ?? 2);
  const baseDelayMs = Math.max(10, options.baseDelayMs ?? 350);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 8000);
  const randomFn = options.randomFn ?? Math.random;

  let attempt = 0;
  while (true) {
    if (options.signal?.aborted) {
      throw abortError();
    }
    try {
      return await task(attempt);
    } catch (err) {
      if (options.signal?.aborted || isAbortError(err)) {
        throw abortError();
      }
      const retryable = err instanceof LLMError && err.retryable;
      if (!retryable || attempt >= maxRetries) {
        throw err;
      }

      const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      const jitter = expDelay * 0.25 * randomFn();
      const retryAfter =
        err instanceof LLMError && err.retryAfterMs !== undefined
          ? Math.min(MAX_RETRY_AFTER_MS, err.retryAfterMs)
          : undefined;
      const delayMs = retryAfter !== undefined ? Math.max(retryAfter, 50) : expDelay + jitter;

      attempt += 1;
      await sleepWithSignal(delayMs, options.signal);
    }
  }
}

interface PendingTask {
  maxConcurrency: number;
  start: () => void;
}

interface InFlightEntry<T> {
  promise: Promise<T>;
  abortController: AbortController;
  waiters: number;
}

export class RequestQueue {
  private activeCount = 0;
  private readonly pending: PendingTask[] = [];
  private readonly inFlight = new Map<string, InFlightEntry<unknown>>();
  private readonly tabControllers = new Map<number, Set<AbortController>>();

  get active(): number {
    return this.activeCount;
  }

  get queued(): number {
    return this.pending.length;
  }

  private pump(): void {
    let idx = 0;
    while (idx < this.pending.length) {
      const task = this.pending[idx];
      if (this.activeCount < task.maxConcurrency) {
        this.pending.splice(idx, 1);
        this.activeCount += 1;
        task.start();
      } else {
        idx += 1;
      }
    }
  }

  private schedule<T>(
    concurrency: number,
    signal: AbortSignal | undefined,
    runner: () => Promise<T>,
  ): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(abortError());
    }
    const maxConcurrency = clampConcurrency(concurrency);

    return new Promise<T>((resolve, reject) => {
      let settled = false;

      const finish = (cb: () => void) => {
        if (settled) return;
        settled = true;
        cb();
      };

      const task: PendingTask = {
        maxConcurrency,
        start: () => {
          signal?.removeEventListener('abort', onQueueAbort);
          if (signal?.aborted) {
            this.activeCount -= 1;
            finish(() => reject(abortError()));
            this.pump();
            return;
          }
          Promise.resolve()
            .then(runner)
            .then(
              (val) => finish(() => resolve(val)),
              (err) => finish(() => reject(err)),
            )
            .finally(() => {
              this.activeCount -= 1;
              this.pump();
            });
        },
      };

      const onQueueAbort = () => {
        const pos = this.pending.indexOf(task);
        if (pos !== -1) {
          this.pending.splice(pos, 1);
          finish(() => reject(abortError()));
        }
      };

      signal?.addEventListener('abort', onQueueAbort, { once: true });
      this.pending.push(task);
      this.pump();
    });
  }

  /**
   * Executes a task under the bounded concurrency pool with optional in-flight
   * deduplication (by `dedupeKey`) and exponential backoff retries.
   * Aborting one caller on a deduplicated request rejects only that caller
   * without cancelling other live waiters until the last waiter aborts.
   */
  enqueue<T>(
    task: (signal: AbortSignal) => Promise<T>,
    options: EnqueueOptions = {},
  ): Promise<T> {
    const callerSignal = options.signal;
    if (callerSignal?.aborted) {
      return Promise.reject(abortError());
    }

    const dedupeKey = options.dedupeKey?.trim();
    if (!dedupeKey) {
      const controller = new AbortController();
      const onCallerAbort = () => controller.abort(callerSignal?.reason);
      callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

      return this.schedule(options.concurrency ?? DEFAULT_CONCURRENCY, controller.signal, () =>
        withRetry(() => task(controller.signal), {
          ...options.retry,
          signal: controller.signal,
        }),
      ).finally(() => {
        callerSignal?.removeEventListener('abort', onCallerAbort);
      });
    }

    let entry = this.inFlight.get(dedupeKey) as InFlightEntry<T> | undefined;
    if (!entry) {
      const sharedController = new AbortController();
      const promise = this.schedule(
        options.concurrency ?? DEFAULT_CONCURRENCY,
        sharedController.signal,
        () =>
          withRetry(() => task(sharedController.signal), {
            ...options.retry,
            signal: sharedController.signal,
          }),
      ).finally(() => {
        this.inFlight.delete(dedupeKey);
      });

      entry = {
        promise,
        abortController: sharedController,
        waiters: 0,
      };
      this.inFlight.set(dedupeKey, entry as InFlightEntry<unknown>);
    }

    const shared = entry;
    shared.waiters += 1;
    let released = false;

    const releaseWaiter = (aborted: boolean) => {
      if (released) return;
      released = true;
      shared.waiters -= 1;
      if (aborted && shared.waiters <= 0) {
        shared.abortController.abort();
      }
      callerSignal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => releaseWaiter(true);
    callerSignal?.addEventListener('abort', onAbort, { once: true });

    return raceWithAbort(shared.promise, callerSignal).finally(() => {
      releaseWaiter(false);
    });
  }

  registerTabAbort(tabId: number): { signal: AbortSignal; release: () => void } {
    const controller = new AbortController();
    let set = this.tabControllers.get(tabId);
    if (!set) {
      set = new Set<AbortController>();
      this.tabControllers.set(tabId, set);
    }
    set.add(controller);

    return {
      signal: controller.signal,
      release: () => {
        const current = this.tabControllers.get(tabId);
        if (!current) return;
        current.delete(controller);
        if (current.size === 0) {
          this.tabControllers.delete(tabId);
        }
      },
    };
  }

  abortTab(tabId: number): number {
    const set = this.tabControllers.get(tabId);
    if (!set || set.size === 0) return 0;
    const controllers = [...set];
    this.tabControllers.delete(tabId);
    for (const controller of controllers) {
      controller.abort();
    }
    return controllers.length;
  }

  getTabAbortCount(tabId: number): number {
    return this.tabControllers.get(tabId)?.size ?? 0;
  }
}

export const requestQueue = new RequestQueue();
