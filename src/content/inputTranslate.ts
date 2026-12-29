import { LANGUAGE_MAP } from '@/shared/constants';
import { resolveTargetLanguage } from '@/shared/lang';
import { sendMessage } from '@/shared/messages';
import type {
  ExtensionConfig,
  LanguageCode,
  SkinDefinition,
  SkinMood,
} from '@/shared/types';
import {
  applySkinVarsToHost,
  createCloseSvgIcon,
  createEl,
  createShadowHost,
  createTranslateSvgIcon,
  resolveAssetUrl,
  type ShadowHostHandle,
} from './shadowUi';

const HOST_ID = 'aichan-input-translate-host';
const TRIPLE_SPACE_WINDOW_MS = 850;
const AUTO_DISMISS_MS = 6000;

const ALLOWED_INPUT_TYPES = new Set(['', 'text', 'search', 'url']);
const URL_ONLY_RE = /^(?:https?:\/\/|www\.)\S+$/i;
const EMAIL_ONLY_RE = /^[\w.+-]+@[\w-]+\.[\w.-]+$/i;
const ANY_LETTER_RE = /\p{L}/u;
const HAN_KANA_HANGUL_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

export type InputTranslateConfig = Pick<
  ExtensionConfig,
  | 'enableInputTranslate'
  | 'inputTranslateTargetLang'
  | 'defaultTargetLang'
  | 'reverseTargetLang'
  | 'activeProfileId'
>;

interface EditableInfo {
  kind: 'input' | 'textarea' | 'contenteditable';
  element: HTMLElement;
}

interface UndoRecord {
  target: EditableInfo;
  originalText: string;
}

const INPUT_PILL_CSS = `
.pill {
  position: fixed;
  display: none;
  align-items: center;
  gap: 7px;
  max-width: min(360px, calc(100vw - 16px));
  padding: 5px 8px 5px 6px;
  border-radius: 999px;
  border: 1px solid var(--aichan-border);
  background: var(--aichan-glass-bg);
  backdrop-filter: blur(12px);
  color: var(--aichan-text);
  box-shadow: var(--aichan-shadow);
  font-size: 12px;
  line-height: 1.3;
  pointer-events: auto;
  user-select: none;
  z-index: 1;
}
.pill.open {
  display: inline-flex;
}
.pill.error {
  border-color: var(--aichan-error-border);
  background: var(--aichan-error-bg);
  color: var(--aichan-error-text);
}
.pill-avatar {
  width: 22px;
  height: 22px;
  border-radius: 999px;
  object-fit: cover;
  object-position: center 18%;
  border: 1.5px solid var(--aichan-primary);
  flex-shrink: 0;
}
.pill-icon {
  width: 22px;
  height: 22px;
  border-radius: 999px;
  background: var(--aichan-surface-alt);
  color: var(--aichan-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.pill-text {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 220px;
}
.pill-spinner {
  width: 12px;
  height: 12px;
  border-radius: 999px;
  border: 2px solid var(--aichan-border);
  border-top-color: var(--aichan-primary);
  animation: aichan-input-spin 0.8s linear infinite;
  flex-shrink: 0;
}
@keyframes aichan-input-spin {
  to { transform: rotate(360deg); }
}
.pill-action {
  appearance: none;
  border: 1px solid var(--aichan-border);
  background: var(--aichan-surface-alt);
  color: var(--aichan-accent-text);
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}
.pill-action:hover {
  background: var(--aichan-hover-bg);
}
.pill-close {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--aichan-text-muted);
  width: 20px;
  height: 20px;
  border-radius: 999px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.pill-close:hover {
  background: var(--aichan-hover-bg);
  color: var(--aichan-text);
}
`;

function isContextInvalidatedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /Extension context invalidated/i.test(msg);
}

function getEditableTarget(rawTarget: EventTarget | null): EditableInfo | null {
  if (!(rawTarget instanceof Element)) return null;
  if (rawTarget.closest('[data-aichan-host]')) return null;

  const tag = rawTarget.tagName.toUpperCase();
  if (tag === 'INPUT') {
    const input = rawTarget as HTMLInputElement;
    if (input.readOnly || input.disabled) return null;
    const type = (input.type ?? '').toLowerCase();
    if (!ALLOWED_INPUT_TYPES.has(type)) return null;
    return { kind: 'input', element: input };
  }

  if (tag === 'TEXTAREA') {
    const textarea = rawTarget as HTMLTextAreaElement;
    if (textarea.readOnly || textarea.disabled) return null;
    return { kind: 'textarea', element: textarea };
  }

  const htmlEl = rawTarget as HTMLElement;
  if (htmlEl.isContentEditable) {
    return { kind: 'contenteditable', element: findContentEditableHost(htmlEl) };
  }

  const ceAttr = rawTarget.getAttribute('contenteditable');
  if (ceAttr === '' || ceAttr === 'true' || ceAttr === 'plaintext-only') {
    return { kind: 'contenteditable', element: htmlEl };
  }

  const closestCe = rawTarget.closest(
    '[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"]',
  );
  if (closestCe && closestCe instanceof HTMLElement && !closestCe.closest('[data-aichan-host]')) {
    return { kind: 'contenteditable', element: closestCe };
  }

  return null;
}

function findContentEditableHost(el: HTMLElement): HTMLElement {
  let current: HTMLElement = el;
  while (current.parentElement) {
    const parent = current.parentElement;
    const attr = parent.getAttribute('contenteditable');
    if (
      parent.isContentEditable ||
      attr === '' ||
      attr === 'true' ||
      attr === 'plaintext-only'
    ) {
      current = parent;
    } else {
      break;
    }
  }
  return current;
}

function readEditableText(target: EditableInfo): string {
  if (target.kind === 'input' || target.kind === 'textarea') {
    return (target.element as HTMLInputElement | HTMLTextAreaElement).value;
  }
  return target.element.innerText ?? target.element.textContent ?? '';
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  const proto =
    el.tagName.toUpperCase() === 'TEXTAREA'
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
}

function writeEditableText(target: EditableInfo, value: string): void {
  if (target.kind === 'input' || target.kind === 'textarea') {
    const el = target.element as HTMLInputElement | HTMLTextAreaElement;
    setNativeInputValue(el, value);
    try {
      el.setSelectionRange?.(value.length, value.length);
    } catch {
      // Ignore if input type does not support selectionRange (e.g. search/url in some envs).
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }

  const el = target.element;
  el.textContent = value;
  try {
    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  } catch {
    // Ignore selection errors in detached/test environments.
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function stripTrailingTriggerSpaces(raw: string): string {
  return raw.replace(/[ \u00a0]{1,3}$/, '').trim();
}

function isMeaningfulInputText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (URL_ONLY_RE.test(trimmed)) return false;
  if (EMAIL_ONLY_RE.test(trimmed)) return false;
  if (!ANY_LETTER_RE.test(trimmed)) return false;

  const lettersOnly = trimmed
    .replace(/https?:\/\/\S+|www\.\S+/gi, '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '')
    .replace(/[^\p{L}]/gu, '');
  if (!lettersOnly) return false;
  if (lettersOnly.length === 1 && !HAN_KANA_HANGUL_RE.test(lettersOnly)) {
    return false;
  }
  return true;
}

function formatTargetLangShort(lang: LanguageCode): string {
  const meta = LANGUAGE_MAP[lang];
  if (lang === 'en') return 'EN';
  if (lang === 'zh-CN') return '中';
  if (lang === 'zh-TW') return '繁';
  return meta?.shortLabel || lang.toUpperCase();
}

export class InputTranslator {
  private handle: ShadowHostHandle | null = null;
  private pillEl: HTMLDivElement | null = null;

  private skin: SkinDefinition;
  private config: InputTranslateConfig;
  private enabled = true;
  private started = false;

  private lastTargetEl: HTMLElement | null = null;
  private spaceTimestamps: number[] = [];
  private requestSeq = 0;
  private inFlight = false;
  private undoRecord: UndoRecord | null = null;
  private dismissTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly onKeyDown = (ev: KeyboardEvent): void => {
    if (!this.enabled || !this.config.enableInputTranslate) return;

    if (ev.key === 'Escape') {
      if (this.inFlight) {
        this.cancelInFlight();
      } else if (this.pillEl?.classList.contains('open')) {
        this.hidePill();
      }
      return;
    }

    if (ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.repeat) {
      return;
    }

    const isSpace = ev.key === ' ' || ev.code === 'Space';
    if (!isSpace) {
      this.resetCounter();
      return;
    }

    const target = getEditableTarget(ev.target);
    if (!target) {
      this.resetCounter();
      return;
    }

    if (this.lastTargetEl !== target.element) {
      this.lastTargetEl = target.element;
      this.spaceTimestamps = [];
    }

    const now = Date.now();
    this.spaceTimestamps = this.spaceTimestamps.filter(
      (ts) => now - ts <= TRIPLE_SPACE_WINDOW_MS,
    );
    this.spaceTimestamps.push(now);

    if (this.spaceTimestamps.length >= 3) {
      this.resetCounter();
      ev.preventDefault();
      void this.triggerTranslation(target);
    }
  };

  private readonly onFocusIn = (ev: FocusEvent): void => {
    if (this.lastTargetEl && ev.target !== this.lastTargetEl) {
      this.resetCounter();
    }
  };

  constructor(skin: SkinDefinition, config: InputTranslateConfig) {
    this.skin = skin;
    this.config = { ...config };
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    document.addEventListener('keydown', this.onKeyDown, true);
    document.addEventListener('focusin', this.onFocusIn, true);
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    document.removeEventListener('keydown', this.onKeyDown, true);
    document.removeEventListener('focusin', this.onFocusIn, true);
    this.cancelInFlight();
    this.resetCounter();
    this.hidePill();
    this.handle?.destroy();
    this.handle = null;
    this.pillEl = null;
  }

  updateConfig(config: InputTranslateConfig, enabled: boolean): void {
    this.config = { ...config };
    this.enabled = enabled;
    if (!enabled || !config.enableInputTranslate) {
      this.cancelInFlight();
      this.resetCounter();
      this.hidePill();
    }
  }

  setSkin(skin: SkinDefinition): void {
    this.skin = skin;
    if (this.handle) {
      applySkinVarsToHost(this.handle.host, skin);
    }
  }

  private resetCounter(): void {
    this.lastTargetEl = null;
    this.spaceTimestamps = [];
  }

  private cancelInFlight(): void {
    if (!this.inFlight) return;
    this.requestSeq += 1;
    this.inFlight = false;
    this.hidePill();
  }

  private clearDismissTimer(): void {
    if (this.dismissTimer !== null) {
      clearTimeout(this.dismissTimer);
      this.dismissTimer = null;
    }
  }

  private scheduleAutoDismiss(): void {
    this.clearDismissTimer();
    this.dismissTimer = setTimeout(() => {
      this.dismissTimer = null;
      this.hidePill();
    }, AUTO_DISMISS_MS);
  }

  private ensureMounted(): ShadowHostHandle {
    if (this.handle && this.pillEl) return this.handle;
    const handle = createShadowHost(HOST_ID, INPUT_PILL_CSS, 2147483647);
    this.handle = handle;
    applySkinVarsToHost(handle.host, this.skin);

    const pill = createEl('div', 'pill');
    pill.setAttribute('role', 'status');
    pill.setAttribute('aria-live', 'polite');
    this.pillEl = pill;
    handle.container.appendChild(pill);
    return handle;
  }

  private hidePill(): void {
    this.clearDismissTimer();
    this.undoRecord = null;
    this.pillEl?.classList.remove('open', 'error');
  }

  private positionPill(anchor: HTMLElement): void {
    if (!this.pillEl) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    let rect: DOMRect;
    try {
      rect = anchor.getBoundingClientRect();
    } catch {
      rect = new DOMRect(16, 16, 200, 32);
    }
    const pillW = this.pillEl.offsetWidth || 190;
    const pillH = this.pillEl.offsetHeight || 34;

    const left = Math.min(vw - pillW - 8, Math.max(8, rect.left));
    let top = rect.top - pillH - 8;
    if (top < 8) {
      top = Math.min(vh - pillH - 8, rect.bottom + 8);
    }

    this.pillEl.style.left = `${left}px`;
    this.pillEl.style.top = `${Math.max(8, top)}px`;
  }

  private renderAvatarNode(mood: SkinMood): HTMLElement {
    const isMinimal = this.skin.id === 'minimal';
    const url = resolveAssetUrl(
      this.skin.assets.moods[mood] ?? this.skin.assets.avatar,
    );
    if (!isMinimal && url) {
      const img = document.createElement('img');
      img.className = 'pill-avatar';
      img.src = url;
      img.alt = this.skin.shortName;
      img.draggable = false;
      return img;
    }
    const iconBox = createEl('span', 'pill-icon');
    iconBox.appendChild(createTranslateSvgIcon(13, this.skin.palette.primary));
    return iconBox;
  }

  private showPillState(
    anchor: HTMLElement,
    mood: SkinMood,
    message: string,
    options?: {
      isError?: boolean;
      showSpinner?: boolean;
      actionLabel?: string;
      onAction?: () => void;
    },
  ): void {
    this.ensureMounted();
    if (!this.pillEl) return;

    this.clearDismissTimer();

    while (this.pillEl.firstChild) {
      this.pillEl.removeChild(this.pillEl.firstChild);
    }

    this.pillEl.classList.toggle('error', Boolean(options?.isError));
    this.pillEl.appendChild(this.renderAvatarNode(mood));

    if (options?.showSpinner) {
      this.pillEl.appendChild(createEl('span', 'pill-spinner'));
    }

    this.pillEl.appendChild(createEl('span', 'pill-text', message));

    if (options?.actionLabel && options?.onAction) {
      const actionBtn = createEl('button', 'pill-action', options.actionLabel);
      actionBtn.type = 'button';
      actionBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        options.onAction?.();
      });
      this.pillEl.appendChild(actionBtn);
    }

    const closeBtn = createEl('button', 'pill-close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', '关闭');
    closeBtn.appendChild(createCloseSvgIcon(12));
    closeBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (this.inFlight) {
        this.cancelInFlight();
      } else {
        this.hidePill();
      }
    });
    this.pillEl.appendChild(closeBtn);

    this.pillEl.classList.add('open');
    this.positionPill(anchor);
  }

  private async triggerTranslation(target: EditableInfo): Promise<void> {
    const rawText = readEditableText(target);
    const cleanText = stripTrailingTriggerSpaces(rawText);
    if (!isMeaningfulInputText(cleanText)) return;

    const targetLang: LanguageCode =
      this.config.inputTranslateTargetLang === 'auto'
        ? resolveTargetLanguage(cleanText, this.config)
        : this.config.inputTranslateTargetLang;

    const seq = ++this.requestSeq;
    this.inFlight = true;
    this.undoRecord = null;
    this.showPillState(target.element, 'translating', '翻译中… · Esc 取消', {
      showSpinner: true,
    });

    try {
      const response = await sendMessage({
        type: 'TRANSLATE_BATCH',
        payload: {
          items: [{ id: 'input-1', text: cleanText }],
          targetLang,
          profileId: this.config.activeProfileId,
          pageUrl: location.href,
          pageTitle: document.title,
        },
      });

      if (seq !== this.requestSeq) return;
      this.inFlight = false;

      if (!target.element.isConnected) {
        this.hidePill();
        return;
      }

      if (!response?.ok) {
        const rawErr = response?.error || '翻译失败';
        const msg = isContextInvalidatedError(rawErr)
          ? '扩展已更新，请刷新本页'
          : rawErr.slice(0, 48);
        this.showPillState(target.element, 'error', msg, { isError: true });
        return;
      }

      const translated = response.items.find((item) => item.id === 'input-1')?.text?.trim();
      if (!translated) {
        this.showPillState(target.element, 'error', '未返回译文', { isError: true });
        return;
      }

      writeEditableText(target, translated);
      this.undoRecord = { target, originalText: cleanText };

      const shortLang = formatTargetLangShort(targetLang);
      this.showPillState(
        target.element,
        'done',
        `已译为 ${shortLang}`,
        {
          actionLabel: '撤回原文',
          onAction: () => {
            if (!this.undoRecord) return;
            const rec = this.undoRecord;
            if (rec.target.element.isConnected) {
              writeEditableText(rec.target, rec.originalText);
              rec.target.element.focus?.();
            }
            this.hidePill();
          },
        },
      );
      this.scheduleAutoDismiss();
    } catch (err) {
      if (seq !== this.requestSeq) return;
      this.inFlight = false;
      if (!target.element.isConnected) {
        this.hidePill();
        return;
      }
      const msg = isContextInvalidatedError(err)
        ? '扩展已更新，请刷新本页'
        : err instanceof Error
          ? err.message.slice(0, 48)
          : '翻译请求失败';
      this.showPillState(target.element, 'error', msg, { isError: true });
    }
  }
}
