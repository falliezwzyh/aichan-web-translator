import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '@/shared/constants';
import { SKINS } from '@/shared/skins';
import type { TranslationBatchResponse } from '@/shared/types';

const mockSendMessage = vi.fn();

vi.mock('@/shared/messages', () => ({
  sendMessage: (...args: unknown[]) => mockSendMessage(...args),
}));

import { InputTranslator } from './inputTranslate';

function dispatchKey(
  target: EventTarget,
  key: string,
  extra: Partial<KeyboardEventInit> & { code?: string } = {},
): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', {
    key,
    code: extra.code ?? (key === ' ' ? 'Space' : key),
    bubbles: true,
    cancelable: true,
    ...extra,
  });
  target.dispatchEvent(ev);
  return ev;
}

function getShadowPill(): HTMLElement | null {
  const host = document.getElementById('aichan-input-translate-host');
  return host?.shadowRoot?.querySelector('.pill') ?? null;
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('content/inputTranslate', () => {
  let translator: InputTranslator;

  beforeEach(() => {
    vi.useFakeTimers();
    mockSendMessage.mockReset();
    document.body.innerHTML = '';
    translator = new InputTranslator(SKINS.gemini, {
      enableInputTranslate: true,
      inputTranslateTargetLang: 'auto',
      defaultTargetLang: DEFAULT_CONFIG.defaultTargetLang, // zh-CN
      reverseTargetLang: DEFAULT_CONFIG.reverseTargetLang, // en
      activeProfileId: DEFAULT_CONFIG.activeProfileId,
    });
    translator.start();
  });

  afterEach(() => {
    translator.stop();
    vi.useRealTimers();
  });

  it('triggers on 3 spaces within 850ms on <input type="text">, strips trailing spaces, translates Chinese->English, dispatches events, and supports undo', async () => {
    mockSendMessage.mockResolvedValueOnce({
      ok: true,
      items: [{ id: 'input-1', text: 'Hello world' }],
    } satisfies TranslationBatchResponse);

    const input = document.createElement('input');
    input.type = 'text';
    input.value = '你好世界   ';
    document.body.appendChild(input);

    const onInput = vi.fn();
    const onChange = vi.fn();
    input.addEventListener('input', onInput);
    input.addEventListener('change', onChange);

    dispatchKey(input, ' ');
    vi.advanceTimersByTime(200);
    dispatchKey(input, ' ');
    vi.advanceTimersByTime(200);
    const third = dispatchKey(input, ' ');

    expect(third.defaultPrevented).toBe(true);
    expect(mockSendMessage).toHaveBeenCalledTimes(1);
    expect(mockSendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'TRANSLATE_BATCH',
        payload: expect.objectContaining({
          items: [{ id: 'input-1', text: '你好世界' }],
          targetLang: 'en',
        }),
      }),
    );

    const loadingPill = getShadowPill();
    expect(loadingPill?.classList.contains('open')).toBe(true);
    expect(loadingPill?.textContent).toContain('翻译中');

    await flushPromises();

    expect(input.value).toBe('Hello world');
    expect(onInput).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);

    const donePill = getShadowPill();
    expect(donePill?.textContent).toContain('已译为 EN');
    const undoBtn = donePill?.querySelector<HTMLButtonElement>('.pill-action');
    expect(undoBtn?.textContent).toBe('撤回原文');

    undoBtn?.click();
    expect(input.value).toBe('你好世界');
    expect(onInput).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(donePill?.classList.contains('open')).toBe(false);
  });

  it('translates English->Chinese in <textarea> and auto-dismisses pill after 6s', async () => {
    mockSendMessage.mockResolvedValueOnce({
      ok: true,
      items: [{ id: 'input-1', text: '很高兴认识你' }],
    } satisfies TranslationBatchResponse);

    const ta = document.createElement('textarea');
    ta.value = 'Nice to meet you  ';
    document.body.appendChild(ta);

    dispatchKey(ta, ' ');
    vi.advanceTimersByTime(100);
    dispatchKey(ta, ' ');
    vi.advanceTimersByTime(100);
    dispatchKey(ta, ' ');

    expect(mockSendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          items: [{ id: 'input-1', text: 'Nice to meet you' }],
          targetLang: 'zh-CN',
        }),
      }),
    );

    await flushPromises();
    expect(ta.value).toBe('很高兴认识你');
    expect(getShadowPill()?.classList.contains('open')).toBe(true);
    expect(getShadowPill()?.textContent).toContain('已译为 中');

    vi.advanceTimersByTime(6000);
    expect(getShadowPill()?.classList.contains('open')).toBe(false);
  });

  it('works on contenteditable elements and supports undo restore', async () => {
    mockSendMessage.mockResolvedValueOnce({
      ok: true,
      items: [{ id: 'input-1', text: 'Good morning!' }],
    } satisfies TranslationBatchResponse);

    const ce = document.createElement('div');
    ce.setAttribute('contenteditable', 'true');
    ce.textContent = '早上好   ';
    document.body.appendChild(ce);

    const onInput = vi.fn();
    ce.addEventListener('input', onInput);

    dispatchKey(ce, ' ');
    vi.advanceTimersByTime(150);
    dispatchKey(ce, ' ');
    vi.advanceTimersByTime(150);
    dispatchKey(ce, ' ');

    await flushPromises();
    expect(ce.textContent).toBe('Good morning!');
    expect(onInput).toHaveBeenCalledTimes(1);

    const undoBtn = getShadowPill()?.querySelector<HTMLButtonElement>('.pill-action');
    undoBtn?.click();
    expect(ce.textContent).toBe('早上好');
    expect(onInput).toHaveBeenCalledTimes(2);
  });

  it('ignores password inputs, e.isComposing, slow spaces (>850ms), and intervening keys', () => {
    const pw = document.createElement('input');
    pw.type = 'password';
    pw.value = 'secret   ';
    document.body.appendChild(pw);

    dispatchKey(pw, ' ');
    dispatchKey(pw, ' ');
    dispatchKey(pw, ' ');
    expect(mockSendMessage).not.toHaveBeenCalled();

    const input = document.createElement('input');
    input.type = 'text';
    input.value = 'hello world';
    document.body.appendChild(input);

    // IME composing ignored
    dispatchKey(input, ' ', { isComposing: true });
    dispatchKey(input, ' ', { isComposing: true });
    dispatchKey(input, ' ', { isComposing: true });
    expect(mockSendMessage).not.toHaveBeenCalled();

    // Slow spaces outside 850ms window ignored
    dispatchKey(input, ' ');
    vi.advanceTimersByTime(500);
    dispatchKey(input, ' ');
    vi.advanceTimersByTime(500);
    dispatchKey(input, ' ');
    expect(mockSendMessage).not.toHaveBeenCalled();

    // Advance past the 850ms window before testing intervening key reset
    vi.advanceTimersByTime(1000);

    // Intervening non-space key resets counter
    dispatchKey(input, ' ');
    dispatchKey(input, ' ');
    dispatchKey(input, 'a');
    dispatchKey(input, ' ');
    expect(mockSendMessage).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);

    // Modifier chords ignored
    dispatchKey(input, ' ', { ctrlKey: true });
    dispatchKey(input, ' ', { ctrlKey: true });
    dispatchKey(input, ' ', { ctrlKey: true });
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it('cancels pending translation on Escape so a stale response does not overwrite user text', async () => {
    let resolveDeferred!: (value: TranslationBatchResponse) => void;
    mockSendMessage.mockReturnValueOnce(
      new Promise<TranslationBatchResponse>((resolve) => {
        resolveDeferred = resolve;
      }),
    );

    const input = document.createElement('input');
    input.type = 'text';
    input.value = '你好   ';
    document.body.appendChild(input);

    dispatchKey(input, ' ');
    dispatchKey(input, ' ');
    dispatchKey(input, ' ');

    expect(mockSendMessage).toHaveBeenCalledTimes(1);
    expect(getShadowPill()?.classList.contains('open')).toBe(true);

    // User cancels with Esc and keeps typing
    dispatchKey(input, 'Escape');
    expect(getShadowPill()?.classList.contains('open')).toBe(false);
    input.value = '用户继续输入';

    // Stale response arrives late
    resolveDeferred({ ok: true, items: [{ id: 'input-1', text: 'Hello' }] });
    await flushPromises();

    expect(input.value).toBe('用户继续输入');
  });

  it('respects explicit inputTranslateTargetLang override and shows error state cleanly', async () => {
    translator.updateConfig(
      {
        enableInputTranslate: true,
        inputTranslateTargetLang: 'ja',
        defaultTargetLang: 'zh-CN',
        reverseTargetLang: 'en',
        activeProfileId: DEFAULT_CONFIG.activeProfileId,
      },
      true,
    );

    mockSendMessage.mockResolvedValueOnce({
      ok: false,
      items: [],
      error: 'API 429',
    } satisfies TranslationBatchResponse);

    const input = document.createElement('input');
    input.type = 'text';
    input.value = '你好';
    document.body.appendChild(input);

    dispatchKey(input, ' ');
    dispatchKey(input, ' ');
    dispatchKey(input, ' ');

    expect(mockSendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          targetLang: 'ja',
        }),
      }),
    );

    await flushPromises();
    const errPill = getShadowPill();
    expect(errPill?.classList.contains('open')).toBe(true);
    expect(errPill?.classList.contains('error')).toBe(true);
    expect(errPill?.textContent).toContain('API 429');
  });
});
