import { LANGUAGE_MAP } from '@/shared/constants';
import type {
  LanguageCode,
  SkinDefinition,
  TranslationMode,
  TranslationStyle,
} from '@/shared/types';
import { buildFragmentFromTranslated, type InlineTagMap } from './inlineTags';
import { applyPageTheme } from './styles';

export interface RendererOptions {
  skin: SkinDefinition;
  mode: TranslationMode;
  style: TranslationStyle;
  fontScale: number;
  opacity: number;
  onRetryBlock?: (element: Element) => void;
}

export interface BlockRecord {
  element: Element;
  originalNodes: ChildNode[];
  originalDir: string | null;
  translatedText?: string;
  inlineMap?: InlineTagMap;
  targetLang?: LanguageCode;
  transNode?: HTMLSpanElement;
  loadingNode?: HTMLSpanElement;
  errorNode?: HTMLSpanElement;
  errorMessage?: string;
  replacedNodes: Node[];
  isReplaced: boolean;
  appliedMode: TranslationMode;
  isHoverForced?: boolean;
}

const TRANS_ATTR = 'data-aichan-trans';
const LOADING_ATTR = 'data-aichan-loading';
const ERROR_ATTR = 'data-aichan-error';
const STYLE_ATTR = 'data-aichan-style-mode';

function isOwnChildNode(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const el = node as Element;
  return (
    el.hasAttribute(TRANS_ATTR) ||
    el.hasAttribute(LOADING_ATTR) ||
    el.hasAttribute(ERROR_ATTR)
  );
}

export class TranslationRenderer {
  private readonly records = new Map<Element, BlockRecord>();
  private skin: SkinDefinition;
  private mode: TranslationMode;
  private style: TranslationStyle;
  private fontScale: number;
  private opacity: number;
  private onRetryBlock?: (element: Element) => void;

  constructor(options: RendererOptions) {
    this.skin = options.skin;
    this.mode = options.mode;
    this.style = options.style;
    this.fontScale = options.fontScale;
    this.opacity = options.opacity;
    this.onRetryBlock = options.onRetryBlock;
    this.syncStyles();
  }

  setOnRetryBlock(cb: (element: Element) => void): void {
    this.onRetryBlock = cb;
  }

  getMode(): TranslationMode {
    return this.mode;
  }

  getStyle(): TranslationStyle {
    return this.style;
  }

  getRecord(element: Element): BlockRecord | undefined {
    return this.records.get(element);
  }

  hasTranslation(element: Element, targetLang?: LanguageCode): boolean {
    const rec = this.records.get(element);
    if (!rec || rec.translatedText === undefined) return false;
    if (targetLang && rec.targetLang !== targetLang) return false;
    return true;
  }

  getTranslatedElementsSet(): Set<Element> {
    const set = new Set<Element>();
    for (const [el, rec] of this.records) {
      if (el.isConnected && rec.translatedText !== undefined) {
        set.add(el);
      }
    }
    return set;
  }

  syncStyles(): void {
    applyPageTheme(this.skin, this.fontScale, this.opacity, this.style);
  }

  updateVisualSettings(next: {
    skin?: SkinDefinition;
    mode?: TranslationMode;
    style?: TranslationStyle;
    fontScale?: number;
    opacity?: number;
  }): void {
    const modeChanged = next.mode !== undefined && next.mode !== this.mode;
    const styleChanged = next.style !== undefined && next.style !== this.style;

    if (next.skin) this.skin = next.skin;
    if (next.mode !== undefined) this.mode = next.mode;
    if (next.style !== undefined) this.style = next.style;
    if (next.fontScale !== undefined) this.fontScale = next.fontScale;
    if (next.opacity !== undefined) this.opacity = next.opacity;

    this.syncStyles();

    if (styleChanged) {
      for (const rec of this.records.values()) {
        if (rec.transNode) {
          rec.transNode.setAttribute(STYLE_ATTR, this.style);
          rec.transNode.removeAttribute('data-aichan-revealed');
        }
      }
    }

    if (modeChanged) {
      for (const rec of this.records.values()) {
        rec.isHoverForced = false;
        if (rec.translatedText !== undefined) {
          this.renderRecord(rec, this.mode);
        } else if (this.mode === 'original') {
          this.clearLoadingNode(rec);
          this.clearErrorNode(rec);
        }
      }
    }
  }

  showLoading(element: Element): void {
    if (!element.isConnected) return;
    const rec = this.getOrCreateRecord(element);
    this.clearErrorNode(rec);
    if (rec.loadingNode?.isConnected) return;

    const span = document.createElement('span');
    span.setAttribute(LOADING_ATTR, 'true');
    span.setAttribute('translate', 'no');
    span.textContent = '翻译中';
    rec.loadingNode = span;
    element.appendChild(span);
  }

  clearLoading(element: Element): void {
    const rec = this.records.get(element);
    if (!rec) return;
    this.clearLoadingNode(rec);
  }

  clearAllLoading(): void {
    for (const rec of this.records.values()) {
      this.clearLoadingNode(rec);
    }
  }

  showError(element: Element, message: string): void {
    if (!element.isConnected) return;
    const rec = this.getOrCreateRecord(element);
    this.clearLoadingNode(rec);
    this.clearErrorNode(rec);

    const isInvalidated =
      /Extension context invalidated/i.test(message) ||
      message.includes('扩展已更新，请刷新本页');
    const safeMessage = isInvalidated
      ? '扩展已更新，请刷新本页'
      : (message || '翻译失败').slice(0, 64);
    rec.errorMessage = safeMessage;

    const wrap = document.createElement('span');
    wrap.setAttribute(ERROR_ATTR, 'true');
    wrap.setAttribute('translate', 'no');

    const label = document.createElement('span');
    label.textContent = safeMessage;
    wrap.appendChild(label);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'aichan-retry-btn';
    btn.textContent = isInvalidated ? '刷新页面' : '重试';
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (isInvalidated) {
        location.reload();
        return;
      }
      this.onRetryBlock?.(element);
    });
    wrap.appendChild(btn);

    rec.errorNode = wrap;
    element.appendChild(wrap);
  }

  clearError(element: Element): void {
    const rec = this.records.get(element);
    if (!rec) return;
    this.clearErrorNode(rec);
  }

  applyTranslation(
    element: Element,
    translatedText: string,
    targetLang: LanguageCode,
    options?: {
      forceMode?: TranslationMode;
      isHover?: boolean;
      inlineMap?: InlineTagMap;
    },
  ): void {
    if (!element.isConnected) return;
    const rec = this.getOrCreateRecord(element);
    this.clearLoadingNode(rec);
    this.clearErrorNode(rec);

    rec.translatedText = translatedText;
    rec.targetLang = targetLang;
    if (options?.inlineMap !== undefined) {
      rec.inlineMap = options.inlineMap;
    }
    if (options?.isHover) {
      rec.isHoverForced = true;
    }

    const renderMode = options?.forceMode ?? this.mode;
    this.renderRecord(rec, renderMode);
  }

  /**
   * Toggle a single already-translated block's visibility without affecting the rest of the page.
   * Returns true if now visible, false if hidden.
   */
  toggleSingleBlockVisibility(element: Element): boolean | null {
    const rec = this.records.get(element);
    if (!rec || rec.translatedText === undefined) return null;

    if (rec.appliedMode === 'original') {
      const targetMode = this.mode === 'replace' ? 'replace' : 'bilingual';
      rec.isHoverForced = true;
      this.renderRecord(rec, targetMode);
      return true;
    }

    rec.isHoverForced = false;
    this.renderRecord(rec, 'original');
    return false;
  }

  restoreAll(keepCache = true): void {
    for (const [el, rec] of this.records) {
      rec.isHoverForced = false;
      this.clearLoadingNode(rec);
      this.clearErrorNode(rec);
      this.restoreOriginalNodes(rec);
      if (rec.transNode) {
        rec.transNode.remove();
      }
      rec.appliedMode = 'original';
      if (!keepCache) {
        rec.translatedText = undefined;
        rec.inlineMap = undefined;
        rec.targetLang = undefined;
        rec.transNode = undefined;
        this.records.delete(el);
      }
    }
  }

  clearCache(): void {
    this.restoreAll(false);
  }

  pruneDisconnected(): number {
    let removed = 0;
    for (const [el] of this.records) {
      if (!el.isConnected) {
        this.records.delete(el);
        removed += 1;
      }
    }
    return removed;
  }

  private getOrCreateRecord(element: Element): BlockRecord {
    let rec = this.records.get(element);
    if (!rec) {
      rec = {
        element,
        originalNodes: [],
        originalDir: element.getAttribute('dir'),
        replacedNodes: [],
        isReplaced: false,
        appliedMode: 'original',
      };
      this.records.set(element, rec);
    }
    return rec;
  }

  private clearLoadingNode(rec: BlockRecord): void {
    if (rec.loadingNode) {
      rec.loadingNode.remove();
      rec.loadingNode = undefined;
    }
  }

  private clearErrorNode(rec: BlockRecord): void {
    if (rec.errorNode) {
      rec.errorNode.remove();
      rec.errorNode = undefined;
    }
    rec.errorMessage = undefined;
  }

  private restoreOriginalNodes(rec: BlockRecord): void {
    if (!rec.isReplaced) return;
    const { element } = rec;

    for (const node of rec.replacedNodes) {
      if (node.parentNode === element) {
        element.removeChild(node);
      }
    }
    rec.replacedNodes = [];

    if (rec.transNode && rec.transNode.parentNode === element) {
      element.removeChild(rec.transNode);
    }

    // Remove any unexpected leftover non-own nodes only if we are restoring exact saved nodes.
    while (element.firstChild) {
      element.removeChild(element.firstChild);
    }

    for (const orig of rec.originalNodes) {
      element.appendChild(orig);
    }
    rec.originalNodes = [];

    if (rec.originalDir === null) {
      element.removeAttribute('dir');
    } else {
      element.setAttribute('dir', rec.originalDir);
    }

    rec.isReplaced = false;
  }

  private renderRecord(rec: BlockRecord, targetMode: TranslationMode): void {
    const { element, translatedText, targetLang, inlineMap } = rec;
    if (translatedText === undefined) return;
    const isRtl = targetLang ? LANGUAGE_MAP[targetLang]?.dir === 'rtl' : false;

    if (targetMode === 'original') {
      this.restoreOriginalNodes(rec);
      if (rec.transNode) {
        rec.transNode.remove();
      }
      rec.appliedMode = 'original';
      return;
    }

    if (targetMode === 'replace') {
      if (rec.transNode) {
        rec.transNode.remove();
      }
      if (!rec.isReplaced) {
        // Move live original child nodes into memory so restoring preserves links, markup, and event listeners.
        const saved: ChildNode[] = [];
        const children = Array.from(element.childNodes);
        for (const child of children) {
          if (isOwnChildNode(child)) continue;
          element.removeChild(child);
          saved.push(child);
        }
        rec.originalNodes = saved;
        rec.isReplaced = true;
      }

      // Clear previous replacement nodes cleanly before inserting updated nodes.
      for (const node of rec.replacedNodes) {
        if (node.parentNode === element) {
          element.removeChild(node);
        }
      }
      rec.replacedNodes = [];

      // SECURITY: render either via sanitized DocumentFragment (inline tags) or TextNode — never innerHTML.
      if (inlineMap) {
        const frag = buildFragmentFromTranslated(translatedText, inlineMap);
        const inserted = Array.from(frag.childNodes);
        element.appendChild(frag);
        rec.replacedNodes = inserted;
      } else {
        const textNode = document.createTextNode(translatedText);
        element.appendChild(textNode);
        rec.replacedNodes = [textNode];
      }

      if (isRtl) {
        element.setAttribute('dir', 'rtl');
      } else if (rec.originalDir === null) {
        element.removeAttribute('dir');
      } else {
        element.setAttribute('dir', rec.originalDir);
      }

      rec.appliedMode = 'replace';
      return;
    }

    // Bilingual mode: restore original live nodes if switching from replace mode.
    this.restoreOriginalNodes(rec);

    if (!rec.transNode) {
      const span = document.createElement('span');
      span.setAttribute(TRANS_ATTR, 'true');
      span.setAttribute('translate', 'no');
      span.addEventListener('click', (ev) => {
        if (this.style !== 'blur') return;
        const currentlyRevealed = span.getAttribute('data-aichan-revealed') === 'true';
        if (!currentlyRevealed) {
          ev.preventDefault();
          ev.stopPropagation();
          span.setAttribute('data-aichan-revealed', 'true');
        }
      });
      rec.transNode = span;
    }

    rec.transNode.setAttribute(STYLE_ATTR, this.style);
    if (isRtl) {
      rec.transNode.setAttribute('dir', 'rtl');
    } else {
      rec.transNode.removeAttribute('dir');
    }
    if (targetLang) {
      rec.transNode.setAttribute('lang', targetLang);
    }

    // SECURITY: strictly render via sanitized DocumentFragment or textContent — never innerHTML.
    if (inlineMap) {
      const frag = buildFragmentFromTranslated(translatedText, inlineMap);
      rec.transNode.replaceChildren(frag);
    } else {
      rec.transNode.textContent = translatedText;
    }

    if (rec.transNode.parentNode !== element) {
      element.appendChild(rec.transNode);
    }

    rec.appliedMode = 'bilingual';
  }
}
