import { LANGUAGE_MAP } from '@/shared/constants';
import { resolveTargetLanguage } from '@/shared/lang';
import { sendMessage } from '@/shared/messages';
import type {
  ExtensionConfig,
  LanguageCode,
  SelectionLookupResult,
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

const HOST_ID = 'aichan-selection-host';
const HAN_KANA_HANGUL_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const LETTER_OR_DIGIT_RE = /[\p{L}\p{N}]/u;
const MAX_SELECTION_LEN = 1200;

interface EditableTarget {
  kind: 'input' | 'textarea' | 'contenteditable';
  element: HTMLElement;
  start?: number;
  end?: number;
  range?: Range;
}

interface SelectionSnapshot {
  text: string;
  context?: string;
  anchorX: number;
  anchorY: number;
  topY: number;
  editable: EditableTarget | null;
}

const SELECTION_CSS = `
.chip {
  position: fixed;
  display: none;
  align-items: center;
  gap: 5px;
  padding: 3px 9px 3px 4px;
  border-radius: 999px;
  border: 1px solid var(--aichan-primary);
  background: var(--aichan-glass-bg);
  backdrop-filter: blur(10px);
  color: var(--aichan-accent-text);
  box-shadow: var(--aichan-shadow);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  pointer-events: auto;
  user-select: none;
  transition: transform 0.14s ease, background-color 0.14s ease;
}
.chip.open {
  display: inline-flex;
}
.chip:hover {
  transform: translateY(-1px) scale(1.03);
}
.chip.minimal {
  padding: 4px 9px;
  border-color: var(--aichan-border);
  color: var(--aichan-text);
}
.chip-avatar {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  object-fit: cover;
  object-position: center 18%;
}
.card {
  position: fixed;
  display: none;
  flex-direction: column;
  width: 332px;
  max-width: calc(100vw - 16px);
  max-height: min(440px, calc(100vh - 16px));
  border-radius: 14px;
  border: 1px solid var(--aichan-border);
  background: var(--aichan-glass-bg);
  backdrop-filter: blur(14px);
  box-shadow: var(--aichan-shadow);
  color: var(--aichan-text);
  overflow: hidden;
  pointer-events: auto;
}
.card.open {
  display: flex;
}
.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--aichan-border);
  background: var(--aichan-surface-alt);
}
.card-avatar {
  width: 28px;
  height: 28px;
  border-radius: 999px;
  object-fit: cover;
  object-position: center 18%;
  border: 1.5px solid var(--aichan-primary);
  flex-shrink: 0;
}
.card-icon {
  width: 28px;
  height: 28px;
  border-radius: 999px;
  background: var(--aichan-surface);
  color: var(--aichan-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.card-title-wrap {
  flex: 1;
  min-width: 0;
}
.card-title {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--aichan-text);
}
.card-lang {
  font-size: 10.5px;
  color: var(--aichan-text-muted);
}
.close-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--aichan-text-muted);
  width: 24px;
  height: 24px;
  border-radius: 7px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}
.close-btn:hover {
  background: var(--aichan-hover-bg);
  color: var(--aichan-text);
}
.card-body {
  padding: 11px 13px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.source-preview {
  font-size: 12px;
  color: var(--aichan-text-muted);
  padding: 6px 8px;
  border-radius: 8px;
  background: var(--aichan-bubble-bg);
  border: 1px solid var(--aichan-bubble-border);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 70px;
  overflow-y: auto;
}
.loading-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--aichan-accent-text);
  padding: 8px 0;
}
.spinner {
  width: 14px;
  height: 14px;
  border-radius: 999px;
  border: 2px solid var(--aichan-border);
  border-top-color: var(--aichan-primary);
  animation: aichan-spin 0.8s linear infinite;
}
@keyframes aichan-spin {
  to { transform: rotate(360deg); }
}
.translation-main {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--aichan-text);
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.55;
}
.meta-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.phonetic {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  color: var(--aichan-badge-text);
  background: var(--aichan-badge-bg);
  padding: 1px 6px;
  border-radius: 6px;
}
.pos {
  font-size: 11px;
  font-weight: 600;
  color: var(--aichan-badge-text);
  background: var(--aichan-surface-alt);
  padding: 1px 6px;
  border-radius: 6px;
  border: 1px solid var(--aichan-border);
}
.explanation {
  font-size: 12.5px;
  color: var(--aichan-text);
  white-space: pre-wrap;
  line-height: 1.55;
}
.examples {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 6px;
  border-top: 1px dashed var(--aichan-border);
}
.example-item {
  font-size: 11.5px;
  line-height: 1.45;
  padding: 5px 8px;
  border-radius: 7px;
  background: var(--aichan-surface-alt);
}
.example-src {
  color: var(--aichan-text);
  font-weight: 500;
}
.example-tgt {
  color: var(--aichan-text-muted);
  margin-top: 2px;
}
.error-box {
  font-size: 12px;
  color: var(--aichan-error-text, #B91C1C);
  background: var(--aichan-error-bg, rgba(239, 68, 68, 0.1));
  border: 1px solid var(--aichan-error-border, rgba(239, 68, 68, 0.25));
  border-radius: 8px;
  padding: 8px 10px;
  word-break: break-word;
}
.card-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  padding: 8px 12px;
  border-top: 1px solid var(--aichan-border);
  background: var(--aichan-surface);
}
.action-btn {
  appearance: none;
  border: 1px solid var(--aichan-border);
  background: var(--aichan-surface-alt);
  color: var(--aichan-text);
  font-size: 12px;
  font-weight: 600;
  padding: 5px 12px;
  border-radius: 8px;
  cursor: pointer;
}
.action-btn:hover {
  background: var(--aichan-hover-bg);
}
.action-btn.primary {
  border-color: transparent;
  background: var(--aichan-primary);
  color: var(--aichan-primary-text);
}
.action-btn.primary:hover {
  background: var(--aichan-primary-hover);
}
`;

function isMeaningfulSelection(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (!LETTER_OR_DIGIT_RE.test(trimmed)) return false;
  if (trimmed.length === 1 && !HAN_KANA_HANGUL_RE.test(trimmed)) return false;
  return true;
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below.
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  const proto =
    el.tagName === 'TEXTAREA'
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
}

export class SelectionPopover {
  private handle: ShadowHostHandle | null = null;
  private chipEl: HTMLButtonElement | null = null;
  private cardEl: HTMLDivElement | null = null;
  private avatarWrap: HTMLDivElement | null = null;
  private titleEl: HTMLDivElement | null = null;
  private langEl: HTMLDivElement | null = null;
  private bodyEl: HTMLDivElement | null = null;
  private footerEl: HTMLDivElement | null = null;

  private skin: SkinDefinition;
  private config: Pick<
    ExtensionConfig,
    'enableSelectionPopup' | 'defaultTargetLang' | 'reverseTargetLang' | 'activeProfileId'
  >;
  private enabled = true;
  private started = false;

  private snapshot: SelectionSnapshot | null = null;
  private mood: SkinMood = 'idle';
  private lookupSeq = 0;

  private readonly onMouseUp = (ev: MouseEvent): void => {
    if (!this.enabled || !this.config.enableSelectionPopup) return;
    const path = ev.composedPath?.() ?? [];
    if (this.handle && path.includes(this.handle.host)) return;

    // Slight defer lets browser finalize selection collapse/extension on mouseup.
    setTimeout(() => {
      if (!this.enabled || !this.config.enableSelectionPopup) return;
      const snap = this.captureSelection(ev.clientX, ev.clientY);
      if (!snap) {
        if (!this.cardEl?.classList.contains('open')) {
          this.hideChip();
        }
        return;
      }
      this.snapshot = snap;
      this.showChip(snap);
    }, 10);
  };

  private readonly onMouseDown = (ev: MouseEvent): void => {
    if (!this.handle) return;
    const path = ev.composedPath?.() ?? [];
    if (path.includes(this.handle.host)) return;
    this.hideAll();
  };

  private readonly onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') {
      this.hideAll();
    }
  };

  private readonly onScroll = (): void => {
    // Hide floating trigger chip on scroll so it never drifts away from text.
    if (this.chipEl?.classList.contains('open')) {
      this.hideChip();
    }
  };

  constructor(
    skin: SkinDefinition,
    config: Pick<
      ExtensionConfig,
      'enableSelectionPopup' | 'defaultTargetLang' | 'reverseTargetLang' | 'activeProfileId'
    >,
  ) {
    this.skin = skin;
    this.config = { ...config };
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.ensureMounted();
    document.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('mousedown', this.onMouseDown);
    document.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('scroll', this.onScroll, { passive: true });
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    document.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('mousedown', this.onMouseDown);
    document.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('scroll', this.onScroll);
    this.hideAll();
    this.handle?.destroy();
    this.handle = null;
    this.chipEl = null;
    this.cardEl = null;
  }

  setSkin(skin: SkinDefinition): void {
    this.skin = skin;
    if (!this.handle) return;
    applySkinVarsToHost(this.handle.host, skin);
    this.renderChipContents();
    this.renderHeaderAvatar();
  }

  updateConfig(
    config: Pick<
      ExtensionConfig,
      'enableSelectionPopup' | 'defaultTargetLang' | 'reverseTargetLang' | 'activeProfileId'
    >,
    enabled: boolean,
  ): void {
    this.config = { ...config };
    this.enabled = enabled;
    if (!enabled || !config.enableSelectionPopup) {
      this.hideAll();
    }
  }

  private ensureMounted(): void {
    if (this.handle) return;
    const handle = createShadowHost(HOST_ID, SELECTION_CSS, 2147483647);
    this.handle = handle;
    applySkinVarsToHost(handle.host, this.skin);

    const chip = createEl('button', 'chip');
    chip.type = 'button';
    chip.setAttribute('aria-label', '划词翻译');
    chip.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (this.snapshot) {
        this.hideChip();
        void this.openLookupCard(this.snapshot);
      }
    });
    this.chipEl = chip;
    this.renderChipContents();

    const card = createEl('div', 'card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', '划词翻译结果');

    const header = createEl('div', 'card-header');
    const avatarWrap = createEl('div');
    this.avatarWrap = avatarWrap;

    const titleWrap = createEl('div', 'card-title-wrap');
    const title = createEl('div', 'card-title');
    const lang = createEl('div', 'card-lang');
    this.titleEl = title;
    this.langEl = lang;
    titleWrap.appendChild(title);
    titleWrap.appendChild(lang);

    const closeBtn = createEl('button', 'close-btn');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', '关闭');
    closeBtn.appendChild(createCloseSvgIcon(14));
    closeBtn.addEventListener('click', () => this.hideAll());

    header.appendChild(avatarWrap);
    header.appendChild(titleWrap);
    header.appendChild(closeBtn);

    const body = createEl('div', 'card-body');
    const footer = createEl('div', 'card-footer');
    this.bodyEl = body;
    this.footerEl = footer;

    card.appendChild(header);
    card.appendChild(body);
    card.appendChild(footer);
    this.cardEl = card;

    handle.container.appendChild(chip);
    handle.container.appendChild(card);
    this.renderHeaderAvatar();
  }

  private captureSelection(fallbackX: number, fallbackY: number): SelectionSnapshot | null {
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === 'TEXTAREA' ||
        (active.tagName === 'INPUT' &&
          !['password', 'hidden', 'checkbox', 'radio', 'file', 'submit', 'button'].includes(
            (active as HTMLInputElement).type?.toLowerCase() ?? 'text',
          )))
    ) {
      const input = active as HTMLInputElement | HTMLTextAreaElement;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      if (typeof start === 'number' && typeof end === 'number' && end > start) {
        const raw = input.value.slice(start, end);
        const text = raw.trim().slice(0, MAX_SELECTION_LEN);
        if (isMeaningfulSelection(text)) {
          const rect = input.getBoundingClientRect();
          return {
            text,
            anchorX: fallbackX || rect.right,
            anchorY: (fallbackY || rect.bottom) + 8,
            topY: rect.top,
            editable: {
              kind: input.tagName === 'TEXTAREA' ? 'textarea' : 'input',
              element: input,
              start,
              end,
            },
          };
        }
      }
      return null;
    }

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;

    const raw = sel.toString();
    const text = raw.trim().slice(0, MAX_SELECTION_LEN);
    if (!isMeaningfulSelection(text)) return null;

    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const commonEl =
      common.nodeType === 1 ? (common as Element) : common.parentElement;
    if (commonEl?.closest('[data-aichan-host]')) return null;

    const editableHost = commonEl?.closest(
      '[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"]',
    ) as HTMLElement | null;

    const rect = range.getBoundingClientRect();
    const hasValidRect = rect && (rect.width > 0 || rect.height > 0);
    const anchorX = hasValidRect ? rect.right : fallbackX;
    const anchorY = hasValidRect ? rect.bottom + 8 : fallbackY + 12;
    const topY = hasValidRect ? rect.top : fallbackY;

    const context = commonEl?.textContent?.trim().slice(0, 240);

    return {
      text,
      context: context && context !== text ? context : undefined,
      anchorX,
      anchorY,
      topY,
      editable: editableHost
        ? {
            kind: 'contenteditable',
            element: editableHost,
            range: range.cloneRange(),
          }
        : null,
    };
  }

  private showChip(snap: SelectionSnapshot): void {
    this.ensureMounted();
    if (!this.chipEl || !this.cardEl) return;
    this.cardEl.classList.remove('open');
    this.chipEl.classList.add('open');

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const chipW = this.chipEl.offsetWidth || 56;
    const chipH = this.chipEl.offsetHeight || 28;
    const left = Math.min(vw - chipW - 8, Math.max(8, snap.anchorX - chipW / 2));
    let top = snap.anchorY;
    if (top + chipH > vh - 8) {
      top = Math.max(8, snap.topY - chipH - 8);
    }

    this.chipEl.style.left = `${left}px`;
    this.chipEl.style.top = `${top}px`;
  }

  private hideChip(): void {
    this.chipEl?.classList.remove('open');
  }

  private hideAll(): void {
    this.lookupSeq += 1;
    this.hideChip();
    this.cardEl?.classList.remove('open');
    this.mood = 'idle';
  }

  private async openLookupCard(snap: SelectionSnapshot): Promise<void> {
    this.ensureMounted();
    if (!this.cardEl || !this.bodyEl || !this.footerEl || !this.langEl) return;

    const targetLang = resolveTargetLanguage(snap.text, this.config);
    const targetName = LANGUAGE_MAP[targetLang]?.name ?? targetLang;
    const seq = ++this.lookupSeq;
    this.mood = 'translating';
    this.renderHeaderAvatar();

    this.langEl.textContent = `译至 ${targetName}`;
    this.renderLoadingBody(snap.text);
    this.renderFooter(null, snap, false);

    this.cardEl.classList.add('open');
    this.positionCard(snap);

    try {
      const res = await sendMessage({
        type: 'LOOKUP_SELECTION',
        payload: {
          text: snap.text,
          ...(snap.context ? { context: snap.context } : {}),
          targetLang,
          profileId: this.config.activeProfileId,
          pageUrl: location.href,
        },
      });

      if (seq !== this.lookupSeq) return;

      if (!res?.ok || !res.result) {
        this.mood = 'error';
        this.renderHeaderAvatar();
        this.renderErrorBody(snap.text, res?.error || '查询失败');
        this.renderFooter(null, snap, true);
        this.positionCard(snap);
        return;
      }

      this.mood = 'done';
      this.renderHeaderAvatar();
      if (res.result.detectedLang && res.result.detectedLang !== 'unknown') {
        const srcName = LANGUAGE_MAP[res.result.detectedLang]?.name ?? res.result.detectedLang;
        this.langEl.textContent = `${srcName} → ${targetName}`;
      }
      this.renderResultBody(snap.text, res.result, targetLang);
      this.renderFooter(res.result, snap, false);
      this.positionCard(snap);
    } catch (err) {
      if (seq !== this.lookupSeq) return;
      this.mood = 'error';
      this.renderHeaderAvatar();
      const msg = err instanceof Error ? err.message : '通信失败';
      this.renderErrorBody(snap.text, msg);
      this.renderFooter(null, snap, true);
      this.positionCard(snap);
    }
  }

  private positionCard(snap: SelectionSnapshot): void {
    if (!this.cardEl) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const width = this.cardEl.offsetWidth || 332;
    const height = this.cardEl.offsetHeight || 200;

    let left = snap.anchorX - width / 2;
    left = Math.min(vw - width - 8, Math.max(8, left));

    let top = snap.anchorY;
    if (top + height > vh - 8) {
      const aboveTop = snap.topY - height - 10;
      top = aboveTop >= 8 ? aboveTop : Math.max(8, vh - height - 8);
    }

    this.cardEl.style.left = `${left}px`;
    this.cardEl.style.top = `${top}px`;
  }

  private renderChipContents(): void {
    if (!this.chipEl) return;
    while (this.chipEl.firstChild) {
      this.chipEl.removeChild(this.chipEl.firstChild);
    }
    const isMinimal = this.skin.id === 'minimal';
    const avatarUrl = resolveAssetUrl(this.skin.assets.avatar);
    this.chipEl.classList.toggle('minimal', isMinimal || !avatarUrl);

    if (!isMinimal && avatarUrl) {
      const img = document.createElement('img');
      img.className = 'chip-avatar';
      img.src = avatarUrl;
      img.alt = '';
      img.draggable = false;
      this.chipEl.appendChild(img);
    } else {
      this.chipEl.appendChild(createTranslateSvgIcon(14, this.skin.palette.primary));
    }
    this.chipEl.appendChild(createEl('span', undefined, '译'));
  }

  private renderHeaderAvatar(): void {
    if (!this.avatarWrap || !this.titleEl) return;
    while (this.avatarWrap.firstChild) {
      this.avatarWrap.removeChild(this.avatarWrap.firstChild);
    }
    const isMinimal = this.skin.id === 'minimal';
    const moodUrl = resolveAssetUrl(
      this.skin.assets.moods[this.mood] ?? this.skin.assets.avatar,
    );

    if (!isMinimal && moodUrl) {
      const img = document.createElement('img');
      img.className = 'card-avatar';
      img.src = moodUrl;
      img.alt = this.skin.shortName;
      this.avatarWrap.appendChild(img);
    } else {
      const box = createEl('div', 'card-icon');
      box.appendChild(createTranslateSvgIcon(15, this.skin.palette.primary));
      this.avatarWrap.appendChild(box);
    }
    this.titleEl.textContent = isMinimal ? '划词翻译' : `${this.skin.shortName} 娘 · 划词翻译`;
  }

  private clearBody(): void {
    if (!this.bodyEl) return;
    while (this.bodyEl.firstChild) {
      this.bodyEl.removeChild(this.bodyEl.firstChild);
    }
  }

  private appendSourcePreview(text: string): void {
    if (!this.bodyEl) return;
    const preview = text.length > 220 ? `${text.slice(0, 220)}…` : text;
    this.bodyEl.appendChild(createEl('div', 'source-preview', preview));
  }

  private renderLoadingBody(sourceText: string): void {
    if (!this.bodyEl) return;
    this.clearBody();
    this.appendSourcePreview(sourceText);
    const row = createEl('div', 'loading-row');
    row.appendChild(createEl('span', 'spinner'));
    row.appendChild(createEl('span', undefined, '正在翻译与查词…'));
    this.bodyEl.appendChild(row);
  }

  private renderErrorBody(sourceText: string, message: string): void {
    if (!this.bodyEl) return;
    this.clearBody();
    this.appendSourcePreview(sourceText);
    this.bodyEl.appendChild(createEl('div', 'error-box', message));
  }

  private renderResultBody(
    sourceText: string,
    result: SelectionLookupResult,
    targetLang: LanguageCode,
  ): void {
    if (!this.bodyEl) return;
    this.clearBody();
    this.appendSourcePreview(sourceText);

    const main = createEl('div', 'translation-main', result.translation);
    if (LANGUAGE_MAP[targetLang]?.dir === 'rtl') {
      main.setAttribute('dir', 'rtl');
    }
    this.bodyEl.appendChild(main);

    if (result.phonetic || result.partOfSpeech) {
      const meta = createEl('div', 'meta-row');
      if (result.phonetic) {
        meta.appendChild(createEl('span', 'phonetic', result.phonetic));
      }
      if (result.partOfSpeech) {
        meta.appendChild(createEl('span', 'pos', result.partOfSpeech));
      }
      this.bodyEl.appendChild(meta);
    }

    if (result.explanation) {
      this.bodyEl.appendChild(createEl('div', 'explanation', result.explanation));
    }

    if (Array.isArray(result.examples) && result.examples.length > 0) {
      const list = createEl('div', 'examples');
      for (const ex of result.examples.slice(0, 3)) {
        const item = createEl('div', 'example-item');
        item.appendChild(createEl('div', 'example-src', ex.source));
        item.appendChild(createEl('div', 'example-tgt', ex.target));
        list.appendChild(item);
      }
      this.bodyEl.appendChild(list);
    }
  }

  private renderFooter(
    result: SelectionLookupResult | null,
    snap: SelectionSnapshot,
    showRetry: boolean,
  ): void {
    if (!this.footerEl) return;
    while (this.footerEl.firstChild) {
      this.footerEl.removeChild(this.footerEl.firstChild);
    }

    if (showRetry) {
      const retryBtn = createEl('button', 'action-btn primary', '重试');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => {
        void this.openLookupCard(snap);
      });
      this.footerEl.appendChild(retryBtn);
      return;
    }

    if (!result) return;

    const copyBtn = createEl('button', 'action-btn', '复制');
    copyBtn.type = 'button';
    copyBtn.addEventListener('click', async () => {
      const ok = await copyTextSafe(result.translation);
      copyBtn.textContent = ok ? '已复制' : '复制失败';
      setTimeout(() => {
        copyBtn.textContent = '复制';
      }, 1400);
    });
    this.footerEl.appendChild(copyBtn);

    if (snap.editable) {
      const replaceBtn = createEl('button', 'action-btn primary', '替换');
      replaceBtn.type = 'button';
      replaceBtn.addEventListener('click', () => {
        this.applyReplaceInEditable(snap.editable!, result.translation);
        this.hideAll();
      });
      this.footerEl.appendChild(replaceBtn);
    }
  }

  private applyReplaceInEditable(target: EditableTarget, replacement: string): void {
    if (!target.element.isConnected) return;
    if (
      (target.kind === 'input' || target.kind === 'textarea') &&
      typeof target.start === 'number' &&
      typeof target.end === 'number'
    ) {
      const el = target.element as HTMLInputElement | HTMLTextAreaElement;
      const next =
        el.value.slice(0, target.start) + replacement + el.value.slice(target.end);
      setNativeInputValue(el, next);
      const caret = target.start + replacement.length;
      try {
        el.focus();
        el.setSelectionRange(caret, caret);
      } catch {
        // Some input types do not support setSelectionRange.
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    if (target.kind === 'contenteditable' && target.range) {
      try {
        target.element.focus();
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(target.range);
        }
        target.range.deleteContents();
        const node = document.createTextNode(replacement);
        target.range.insertNode(node);
        if (sel) {
          const after = document.createRange();
          after.setStartAfter(node);
          after.collapse(true);
          sel.removeAllRanges();
          sel.addRange(after);
        }
        target.element.dispatchEvent(new Event('input', { bubbles: true }));
      } catch {
        // Ignore if editable DOM changed drastically while popover was open.
      }
    }
  }
}
