import { sendMessage } from '@/shared/messages';
import type {
  ApiProfile,
  LanguageCode,
  PageTranslationState,
  PageTranslationStatus,
  SkinId,
  SkinMood,
  SpecialSiteRule,
} from '@/shared/types';
import {
  createBatchChunks,
  extractSingleBlock,
  getCleanTextContent,
  isTranslatableText,
  type ExtractedBlock,
} from './extractor';
import { serializeInlineContent } from './inlineTags';
import type { TranslationRenderer } from './renderer';

export interface SchedulerCallbacks {
  onStatusChange: (status: PageTranslationStatus) => void;
}

export interface SchedulerConfigProvider {
  getActiveProfile: () => ApiProfile;
  getIgnoreSelectors: () => string[];
  getActiveSkinId: () => SkinId;
  getSpecialRule?: () => SpecialSiteRule | null;
}

interface PendingEntry {
  block: ExtractedBlock;
  priority: 'high' | 'low';
}

const DEFAULT_ROOT_MARGIN = '400px 0px';
const STATUS_THROTTLE_MS = 150;
const DEFERRED_PROMOTE_MS = 60;

function isContextInvalidatedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/Extension context invalidated/i.test(msg)) return true;
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime) && !chrome.runtime.id;
  } catch {
    return true;
  }
}

export class TranslationScheduler {
  private readonly renderer: TranslationRenderer;
  private readonly configProvider: SchedulerConfigProvider;
  private readonly callbacks: SchedulerCallbacks;

  private observer: IntersectionObserver | null = null;
  private runId = 0;
  private active = false;
  private targetLang: LanguageCode = 'zh-CN';

  private readonly pendingMap = new Map<Element, PendingEntry>();
  private readonly inFlightElements = new Set<Element>();
  private readonly trackedElements = new Set<Element>();
  private readonly singleTokens = new WeakMap<Element, number>();
  private singleSeq = 1;

  private activeBatches = 0;
  private totalCount = 0;
  private translatedCount = 0;
  private cachedCount = 0;
  private errorCount = 0;
  private lastError: string | undefined;

  private deferredTimer: ReturnType<typeof setTimeout> | null = null;
  private statusTimer: ReturnType<typeof setTimeout> | null = null;
  private lastStatusEmitAt = 0;
  private disabled = false;

  constructor(
    renderer: TranslationRenderer,
    configProvider: SchedulerConfigProvider,
    callbacks: SchedulerCallbacks,
  ) {
    this.renderer = renderer;
    this.configProvider = configProvider;
    this.callbacks = callbacks;
  }

  setDisabled(disabled: boolean): void {
    this.disabled = disabled;
    if (disabled) {
      this.abort(false);
    }
    this.emitStatus(true);
  }

  setTargetLang(lang: LanguageCode): void {
    this.targetLang = lang;
  }

  getTargetLang(): LanguageCode {
    return this.targetLang;
  }

  getCachedCount(): number {
    return this.cachedCount;
  }

  isRunning(): boolean {
    return this.active && (this.activeBatches > 0 || this.pendingMap.size > 0);
  }

  getStatus(): PageTranslationStatus {
    const pendingCount = this.pendingMap.size + this.inFlightElements.size;
    let state: PageTranslationState = 'idle';
    let mood: SkinMood = 'idle';

    if (this.disabled) {
      state = 'disabled';
      mood = 'idle';
    } else if (this.active && pendingCount > 0) {
      state = 'translating';
      mood = 'translating';
    } else if (this.errorCount > 0 && this.translatedCount === 0) {
      state = 'error';
      mood = 'error';
    } else if (this.translatedCount > 0) {
      state = 'translated';
      mood = this.errorCount > 0 ? 'error' : 'done';
    } else if (this.active && this.totalCount > 0 && pendingCount === 0) {
      state = this.errorCount > 0 ? 'error' : 'translated';
      mood = this.errorCount > 0 ? 'error' : 'done';
    }

    return {
      url: location.href,
      state,
      mode: this.renderer.getMode(),
      targetLang: this.targetLang,
      translatedCount: this.translatedCount,
      totalCount: this.totalCount,
      pendingCount,
      errorCount: this.errorCount,
      ...(this.lastError ? { lastError: this.lastError } : {}),
      activeSkinId: this.configProvider.getActiveSkinId(),
      mood,
    };
  }

  start(blocks: ExtractedBlock[], targetLang: LanguageCode): void {
    this.abort(false);
    this.runId += 1;
    this.active = true;
    this.targetLang = targetLang;
    this.totalCount = 0;
    this.translatedCount = 0;
    this.cachedCount = 0;
    this.errorCount = 0;
    this.lastError = undefined;
    this.trackedElements.clear();

    this.enqueueBlocks(blocks, true);
  }

  enqueueBlocks(blocks: ExtractedBlock[], isFreshRun = false): void {
    if (!this.active || this.disabled) return;
    if (blocks.length === 0) {
      if (isFreshRun) this.emitStatus(true);
      return;
    }

    const useIO = typeof IntersectionObserver !== 'undefined';
    if (useIO && !this.observer) {
      this.ensureIntersectionObserver();
    }

    let addedCount = 0;
    for (const block of blocks) {
      const el = block.element;
      if (!el.isConnected) continue;
      if (this.inFlightElements.has(el) || this.pendingMap.has(el)) continue;

      if (this.renderer.hasTranslation(el, this.targetLang)) {
        // Re-apply instantly from in-memory cache without calling the API.
        if (!this.trackedElements.has(el)) {
          this.trackedElements.add(el);
          this.totalCount += 1;
          this.translatedCount += 1;
          this.cachedCount += 1;
        }
        continue;
      }

      if (!this.trackedElements.has(el)) {
        this.trackedElements.add(el);
        this.totalCount += 1;
      }

      const priority: 'high' | 'low' = useIO ? 'low' : 'high';
      this.pendingMap.set(el, { block, priority });
      this.renderer.showLoading(el);
      addedCount += 1;

      if (useIO && this.observer) {
        this.observer.observe(el);
      }
    }

    if (addedCount > 0 || isFreshRun) {
      this.emitStatus(isFreshRun);
      if (useIO) {
        this.scheduleDeferredFlush();
      } else {
        this.pump();
      }
    }
  }

  abort(notifyBackground = true): void {
    this.runId += 1;
    this.active = false;

    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.deferredTimer !== null) {
      clearTimeout(this.deferredTimer);
      this.deferredTimer = null;
    }
    if (this.statusTimer !== null) {
      clearTimeout(this.statusTimer);
      this.statusTimer = null;
    }

    for (const el of this.pendingMap.keys()) {
      this.renderer.clearLoading(el);
    }
    for (const el of this.inFlightElements) {
      this.renderer.clearLoading(el);
    }
    this.pendingMap.clear();
    this.inFlightElements.clear();
    this.activeBatches = 0;

    if (notifyBackground) {
      try {
        void sendMessage({ type: 'ABORT_TAB', payload: {} }).catch(() => {
          // Ignore background unavailable / context invalidated.
        });
      } catch {
        // Ignore synchronous errors.
      }
    }

    this.emitStatus(true);
  }

  resetStats(): void {
    this.totalCount = 0;
    this.translatedCount = 0;
    this.cachedCount = 0;
    this.errorCount = 0;
    this.lastError = undefined;
    this.trackedElements.clear();
    this.emitStatus(true);
  }

  async translateSingle(
    element: Element,
    targetLang?: LanguageCode,
    options?: { forceBilingual?: boolean; isHover?: boolean },
  ): Promise<boolean> {
    if (this.disabled || !element.isConnected) return false;
    const lang = targetLang ?? this.targetLang;

    const existing = this.renderer.getRecord(element);
    if (existing?.translatedText !== undefined && existing.targetLang === lang) {
      if (existing.appliedMode === 'original') {
        this.renderer.applyTranslation(element, existing.translatedText, lang, {
          forceMode: options?.forceBilingual ? 'bilingual' : undefined,
          isHover: options?.isHover,
        });
      }
      return true;
    }

    const block: ExtractedBlock | null =
      extractSingleBlock(
        element,
        this.configProvider.getIgnoreSelectors(),
        this.configProvider.getSpecialRule?.(),
      ) ??
      (() => {
        const plain = getCleanTextContent(element);
        if (!isTranslatableText(plain)) return null;
        const serialized = serializeInlineContent(element);
        return {
          id: `single-${this.singleSeq}`,
          element,
          text: serialized.hasTags ? serialized.text : plain,
          ...(serialized.hasTags ? { inlineMap: serialized.map } : {}),
        };
      })();
    if (!block) return false;

    const token = this.singleSeq++;
    this.singleTokens.set(element, token);
    this.renderer.showLoading(element);

    const profile = this.configProvider.getActiveProfile();
    try {
      const res = await sendMessage({
        type: 'TRANSLATE_BATCH',
        payload: {
          items: [{ id: block.id, text: block.text, context: block.context }],
          targetLang: lang,
          profileId: profile.id,
          pageUrl: location.href,
          pageTitle: document.title,
        },
      });

      if (this.singleTokens.get(element) !== token || !element.isConnected) {
        return false;
      }

      if (!res?.ok) {
        const rawErr = res?.error || '翻译失败';
        const invalidated = isContextInvalidatedError(rawErr);
        const errMsg = invalidated ? '扩展已更新，请刷新本页' : rawErr;
        this.renderer.showError(element, errMsg);
        this.lastError = errMsg;
        if (invalidated) {
          this.abort(false);
          return false;
        }
        this.emitStatus(true);
        return false;
      }

      const translated = res.items.find((item) => item.id === block.id)?.text;
      if (!translated) {
        this.renderer.showError(element, '未返回译文');
        this.emitStatus(true);
        return false;
      }

      const forceMode =
        options?.forceBilingual && this.renderer.getMode() === 'original'
          ? 'bilingual'
          : undefined;
      this.renderer.applyTranslation(element, translated, lang, {
        forceMode,
        isHover: options?.isHover,
        inlineMap: block.inlineMap,
      });

      if (this.trackedElements.has(element)) {
        this.translatedCount = Math.min(this.totalCount, this.translatedCount + 1);
        if (this.errorCount > 0) this.errorCount -= 1;
      }
      this.emitStatus(true);
      return true;
    } catch (err) {
      if (this.singleTokens.get(element) !== token || !element.isConnected) {
        return false;
      }
      const invalidated = isContextInvalidatedError(err);
      const msg = invalidated
        ? '扩展已更新，请刷新本页'
        : err instanceof Error
          ? err.message
          : '翻译请求失败';
      this.renderer.showError(element, msg);
      this.lastError = msg;
      if (invalidated) {
        this.abort(false);
        return false;
      }
      this.emitStatus(true);
      return false;
    }
  }

  emitStatusNow(): void {
    this.emitStatus(true);
  }

  private ensureIntersectionObserver(): void {
    this.observer = new IntersectionObserver(
      (entries) => {
        if (!this.active) return;
        let promoted = false;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const pending = this.pendingMap.get(entry.target);
          if (pending && pending.priority !== 'high') {
            pending.priority = 'high';
            promoted = true;
          }
          this.observer?.unobserve(entry.target);
        }
        if (promoted) {
          this.pump();
        }
      },
      { rootMargin: DEFAULT_ROOT_MARGIN, threshold: 0 },
    );
  }

  private scheduleDeferredFlush(): void {
    if (this.deferredTimer !== null) return;
    this.deferredTimer = setTimeout(() => {
      this.deferredTimer = null;
      if (!this.active) return;
      // Wait briefly for IO high-priority items first, then drain remaining blocks.
      this.pump(true);
    }, DEFERRED_PROMOTE_MS);
  }

  private getElementTop(el: Element): number {
    try {
      const rect = el.getBoundingClientRect();
      return Number.isFinite(rect.top) ? rect.top : 0;
    } catch {
      return 0;
    }
  }

  private pump(includeLowPriority = false): void {
    if (!this.active || this.disabled) return;
    const profile = this.configProvider.getActiveProfile();
    const maxConcurrentBatches = Math.min(3, Math.max(1, profile.maxConcurrency || 2));

    while (this.activeBatches < maxConcurrentBatches) {
      const highItems: ExtractedBlock[] = [];
      const lowItems: ExtractedBlock[] = [];

      for (const [el, entry] of this.pendingMap) {
        if (!el.isConnected) {
          this.pendingMap.delete(el);
          this.renderer.clearLoading(el);
          continue;
        }
        if (entry.priority === 'high') {
          highItems.push(entry.block);
        } else {
          lowItems.push(entry.block);
        }
      }

      let pool: ExtractedBlock[] = [];
      if (highItems.length > 0) {
        pool = highItems;
      } else if (includeLowPriority && lowItems.length > 0) {
        pool = lowItems;
      } else {
        if (lowItems.length > 0 && this.deferredTimer === null) {
          this.scheduleDeferredFlush();
        }
        break;
      }

      pool.sort((a, b) => this.getElementTop(a.element) - this.getElementTop(b.element));

      const chunks = createBatchChunks(
        pool,
        profile.batchSize,
        profile.maxBatchChars,
      );
      const nextBatch = chunks[0];
      if (!nextBatch || nextBatch.length === 0) break;

      for (const block of nextBatch) {
        this.pendingMap.delete(block.element);
        this.observer?.unobserve(block.element);
        this.inFlightElements.add(block.element);
      }

      void this.dispatchBatch(nextBatch, this.runId, this.targetLang, profile);
    }
  }

  private async dispatchBatch(
    batch: ExtractedBlock[],
    capturedRunId: number,
    targetLang: LanguageCode,
    profile: ApiProfile,
  ): Promise<void> {
    this.activeBatches += 1;
    this.emitStatus(false);

    try {
      const response = await sendMessage({
        type: 'TRANSLATE_BATCH',
        payload: {
          items: batch.map((b) => ({
            id: b.id,
            text: b.text,
            ...(b.context ? { context: b.context } : {}),
          })),
          targetLang,
          profileId: profile.id,
          pageUrl: location.href,
          pageTitle: document.title,
        },
      });

      // Stale response guard: discard if aborted or superseded by a newer run.
      if (capturedRunId !== this.runId || !this.active) {
        return;
      }

      if (!response?.ok) {
        const errMsg = response?.error || '翻译服务返回错误';
        this.lastError = errMsg;
        for (const block of batch) {
          this.inFlightElements.delete(block.element);
          this.errorCount += 1;
          this.renderer.showError(block.element, errMsg);
        }
        return;
      }

      const byId = new Map(response.items.map((item) => [item.id, item]));
      if (typeof response.cachedCount === 'number') {
        this.cachedCount += response.cachedCount;
      }

      for (const block of batch) {
        this.inFlightElements.delete(block.element);
        const match = byId.get(block.id);
        if (match && typeof match.text === 'string' && match.text.length > 0) {
          this.translatedCount += 1;
          if (match.fromCache && typeof response.cachedCount !== 'number') {
            this.cachedCount += 1;
          }
          this.renderer.applyTranslation(block.element, match.text, targetLang, {
            inlineMap: block.inlineMap,
          });
        } else {
          this.errorCount += 1;
          this.lastError = '部分段落未返回译文';
          this.renderer.showError(block.element, '未返回译文');
        }
      }
    } catch (err) {
      if (capturedRunId !== this.runId || !this.active) {
        return;
      }
      const invalidated = isContextInvalidatedError(err);
      const errMsg = invalidated
        ? '扩展已更新，请刷新本页'
        : err instanceof Error
          ? err.message
          : '网络或通信异常';
      this.lastError = errMsg;
      for (const block of batch) {
        this.inFlightElements.delete(block.element);
        this.errorCount += 1;
        this.renderer.showError(block.element, errMsg);
      }
      if (invalidated) {
        this.abort(false);
      }
    } finally {
      if (capturedRunId === this.runId) {
        this.activeBatches = Math.max(0, this.activeBatches - 1);
        const done =
          this.pendingMap.size === 0 &&
          this.inFlightElements.size === 0 &&
          this.activeBatches === 0;
        this.emitStatus(done);
        if (this.active && !done) {
          this.pump(true);
        }
      }
    }
  }

  private emitStatus(immediate: boolean): void {
    if (immediate) {
      if (this.statusTimer !== null) {
        clearTimeout(this.statusTimer);
        this.statusTimer = null;
      }
      this.lastStatusEmitAt = Date.now();
      this.callbacks.onStatusChange(this.getStatus());
      return;
    }

    const elapsed = Date.now() - this.lastStatusEmitAt;
    if (elapsed >= STATUS_THROTTLE_MS) {
      this.lastStatusEmitAt = Date.now();
      this.callbacks.onStatusChange(this.getStatus());
      return;
    }

    if (this.statusTimer === null) {
      this.statusTimer = setTimeout(() => {
        this.statusTimer = null;
        this.lastStatusEmitAt = Date.now();
        this.callbacks.onStatusChange(this.getStatus());
      }, STATUS_THROTTLE_MS - elapsed);
    }
  }
}
