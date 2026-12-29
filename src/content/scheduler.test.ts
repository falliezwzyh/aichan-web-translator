import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProfile } from '@/shared/constants';
import { SKINS } from '@/shared/skins';
import type { PageTranslationStatus, TranslationBatchResponse } from '@/shared/types';
import type { ExtractedBlock } from './extractor';
import { TranslationRenderer } from './renderer';
import { TranslationScheduler } from './scheduler';

const sendMessageMock = vi.fn();

vi.mock('@/shared/messages', () => ({
  sendMessage: (msg: unknown) => sendMessageMock(msg),
}));

interface MockIOInstance {
  callback: IntersectionObserverCallback;
  observed: Element[];
  unobserved: Element[];
  disconnected: boolean;
}

let mockIOInstances: MockIOInstance[] = [];
const originalIO = globalThis.IntersectionObserver;

function installMockIO(): void {
  mockIOInstances = [];
  class MockIntersectionObserver implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin = '400px 0px';
    readonly thresholds = [0];
    private readonly record: MockIOInstance;

    constructor(cb: IntersectionObserverCallback) {
      this.record = {
        callback: cb,
        observed: [],
        unobserved: [],
        disconnected: false,
      };
      mockIOInstances.push(this.record);
    }

    observe(target: Element): void {
      this.record.observed.push(target);
    }

    unobserve(target: Element): void {
      this.record.unobserved.push(target);
    }

    disconnect(): void {
      this.record.disconnected = true;
    }

    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }
  globalThis.IntersectionObserver = MockIntersectionObserver as unknown as typeof IntersectionObserver;
}

function makeBlock(id: string, text: string, top: number): ExtractedBlock {
  const el = document.createElement('p');
  el.id = id;
  el.textContent = text;
  el.getBoundingClientRect = () =>
    ({
      top,
      bottom: top + 24,
      left: 0,
      right: 300,
      width: 300,
      height: 24,
      x: 0,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;
  document.body.appendChild(el);
  return { id, element: el, text };
}

function flushAsync(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

describe('content/scheduler', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    sendMessageMock.mockReset();
    mockIOInstances = [];
  });

  afterEach(() => {
    globalThis.IntersectionObserver = originalIO;
    vi.useRealTimers();
  });

  it('prioritizes intersecting viewport blocks before deferred off-screen blocks', async () => {
    installMockIO();
    const profile = createDefaultProfile('gemini-openai', {
      batchSize: 1,
      maxBatchChars: 1000,
      maxConcurrency: 1,
    });

    const requestedIds: string[] = [];
    sendMessageMock.mockImplementation(async (msg: { payload: { items: { id: string; text: string }[] } }) => {
      for (const item of msg.payload.items) {
        requestedIds.push(item.id);
      }
      const res: TranslationBatchResponse = {
        ok: true,
        items: msg.payload.items.map((i) => ({ id: i.id, text: `ZH:${i.text}` })),
      };
      return res;
    });

    const statuses: PageTranslationStatus[] = [];
    const renderer = new TranslationRenderer({
      skin: SKINS.gemini,
      mode: 'bilingual',
      style: 'soft',
      fontScale: 0.95,
      opacity: 0.88,
    });

    const scheduler = new TranslationScheduler(
      renderer,
      {
        getActiveProfile: () => profile,
        getIgnoreSelectors: () => [],
        getActiveSkinId: () => 'gemini',
      },
      { onStatusChange: (s) => statuses.push(s) },
    );

    const b1 = makeBlock('offscreen-top', 'Far above text', 2000);
    const b2 = makeBlock('visible-now', 'Visible hero text', 120);
    const b3 = makeBlock('offscreen-bot', 'Far below text', 3000);

    scheduler.start([b1, b2, b3], 'zh-CN');

    // Simulate IntersectionObserver firing ONLY for b2 first.
    const io = mockIOInstances[0];
    expect(io).toBeDefined();
    io.callback(
      [
        {
          target: b2.element,
          isIntersecting: true,
        } as unknown as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver,
    );

    await flushAsync();
    await new Promise((r) => setTimeout(r, 120));

    expect(requestedIds[0]).toBe('visible-now');
    expect(requestedIds).toContain('offscreen-top');
    expect(requestedIds).toContain('offscreen-bot');

    const finalStatus = scheduler.getStatus();
    expect(finalStatus.state).toBe('translated');
    expect(finalStatus.translatedCount).toBe(3);
    expect(finalStatus.totalCount).toBe(3);
    expect(finalStatus.errorCount).toBe(0);
    expect(finalStatus.pendingCount).toBe(0);
    expect(finalStatus.mood).toBe('done');
  });

  it('discards stale in-flight responses after abort/runId change', async () => {
    // Disable IO for deterministic synchronous batch start.
    globalThis.IntersectionObserver = undefined as unknown as typeof IntersectionObserver;

    let resolveFirst!: (val: TranslationBatchResponse) => void;
    sendMessageMock.mockImplementationOnce(
      () =>
        new Promise<TranslationBatchResponse>((resolve) => {
          resolveFirst = resolve;
        }),
    );

    const renderer = new TranslationRenderer({
      skin: SKINS.gemini,
      mode: 'bilingual',
      style: 'soft',
      fontScale: 0.95,
      opacity: 0.88,
    });
    const scheduler = new TranslationScheduler(
      renderer,
      {
        getActiveProfile: () => createDefaultProfile('gemini-openai'),
        getIgnoreSelectors: () => [],
        getActiveSkinId: () => 'gemini',
      },
      { onStatusChange: () => {} },
    );

    const b1 = makeBlock('b1', 'Hello stale test', 10);
    scheduler.start([b1], 'zh-CN');
    expect(scheduler.isRunning()).toBe(true);

    // User restores/aborts before background finishes.
    scheduler.abort(true);
    expect(sendMessageMock).toHaveBeenCalledWith({
      type: 'ABORT_TAB',
      payload: {},
    });

    // Late response arrives after abort.
    resolveFirst({
      ok: true,
      items: [{ id: 'b1', text: 'STALE TRANSLATION' }],
    });
    await flushAsync();

    expect(b1.element.querySelector('[data-aichan-trans="true"]')).toBeNull();
    expect(renderer.hasTranslation(b1.element)).toBe(false);
    expect(scheduler.getStatus().translatedCount).toBe(0);
  });

  it('handles partial batch failure and cached counts accurately', async () => {
    globalThis.IntersectionObserver = undefined as unknown as typeof IntersectionObserver;

    sendMessageMock.mockResolvedValueOnce({
      ok: true,
      cachedCount: 1,
      items: [{ id: 'b1', text: '第一段译文', fromCache: true }],
    } satisfies TranslationBatchResponse);

    const renderer = new TranslationRenderer({
      skin: SKINS.deepseek,
      mode: 'bilingual',
      style: 'soft',
      fontScale: 0.95,
      opacity: 0.88,
    });
    const scheduler = new TranslationScheduler(
      renderer,
      {
        getActiveProfile: () => createDefaultProfile('deepseek'),
        getIgnoreSelectors: () => [],
        getActiveSkinId: () => 'deepseek',
      },
      { onStatusChange: () => {} },
    );

    const b1 = makeBlock('b1', 'First paragraph', 10);
    const b2 = makeBlock('b2', 'Second paragraph missing', 50);

    scheduler.start([b1, b2], 'zh-CN');
    await flushAsync();

    expect(b1.element.querySelector('[data-aichan-trans="true"]')?.textContent).toBe('第一段译文');
    expect(b2.element.querySelector('[data-aichan-error="true"]')).not.toBeNull();

    const st = scheduler.getStatus();
    expect(st.translatedCount).toBe(1);
    expect(st.errorCount).toBe(1);
    expect(st.totalCount).toBe(2);
    expect(scheduler.getCachedCount()).toBe(1);
    expect(st.mood).toBe('error');
  });
});
