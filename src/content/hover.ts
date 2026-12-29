import type { HoverKey } from '@/shared/types';
import { extractSingleBlock } from './extractor';

export interface HoverTranslatorCallbacks {
  onHoverTrigger: (element: Element, isToggleClick: boolean) => void;
}

const HOVER_ATTR = 'data-aichan-hover';
const DWELL_DELAY_MS = 140;

function isModifierPressed(ev: MouseEvent, key: HoverKey): boolean {
  if (key === 'none') return false;
  if (key === 'alt') return ev.altKey && !ev.ctrlKey && !ev.metaKey;
  if (key === 'shift') return ev.shiftKey && !ev.ctrlKey && !ev.metaKey;
  if (key === 'ctrl') return (ev.ctrlKey || ev.metaKey) && !ev.altKey;
  return false;
}

function isReleaseOfHoverKey(ev: KeyboardEvent, key: HoverKey): boolean {
  if (key === 'alt') return ev.key === 'Alt';
  if (key === 'shift') return ev.key === 'Shift';
  if (key === 'ctrl') return ev.key === 'Control' || ev.key === 'Meta';
  return false;
}

export class HoverTranslator {
  private hoverKey: HoverKey;
  private ignoreSelectors: string[];
  private enabled = true;
  private readonly callbacks: HoverTranslatorCallbacks;

  private highlightedEl: Element | null = null;
  private lastTriggeredEl: Element | null = null;
  private dwellTimer: ReturnType<typeof setTimeout> | null = null;
  private started = false;

  private readonly onMouseMove = (ev: MouseEvent): void => {
    if (!this.enabled || this.hoverKey === 'none') {
      this.clearHighlight();
      return;
    }
    if (!isModifierPressed(ev, this.hoverKey)) {
      this.clearHighlight();
      this.lastTriggeredEl = null;
      return;
    }

    const target = ev.target instanceof Element ? ev.target : null;
    if (!target || target.closest('[data-aichan-host]')) {
      this.clearHighlight();
      return;
    }

    const block = extractSingleBlock(target, this.ignoreSelectors);
    if (!block) {
      this.clearHighlight();
      return;
    }

    if (this.highlightedEl !== block.element) {
      this.clearHighlight();
      this.highlightedEl = block.element;
      this.highlightedEl.setAttribute(HOVER_ATTR, 'true');

      if (this.lastTriggeredEl !== block.element) {
        this.scheduleDwell(block.element);
      }
    }
  };

  private readonly onClick = (ev: MouseEvent): void => {
    if (!this.enabled || this.hoverKey === 'none') return;
    if (!isModifierPressed(ev, this.hoverKey)) return;

    const target = ev.target instanceof Element ? ev.target : null;
    if (!target || target.closest('[data-aichan-host]')) return;

    const block = extractSingleBlock(target, this.ignoreSelectors);
    if (!block) return;

    ev.preventDefault();
    ev.stopPropagation();
    this.cancelDwell();
    this.lastTriggeredEl = block.element;
    this.callbacks.onHoverTrigger(block.element, true);
  };

  private readonly onKeyUp = (ev: KeyboardEvent): void => {
    if (isReleaseOfHoverKey(ev, this.hoverKey)) {
      this.clearHighlight();
      this.lastTriggeredEl = null;
    }
  };

  private readonly onWindowBlur = (): void => {
    this.clearHighlight();
    this.lastTriggeredEl = null;
  };

  constructor(
    hoverKey: HoverKey,
    ignoreSelectors: string[],
    callbacks: HoverTranslatorCallbacks,
  ) {
    this.hoverKey = hoverKey;
    this.ignoreSelectors = ignoreSelectors;
    this.callbacks = callbacks;
  }

  updateConfig(hoverKey: HoverKey, ignoreSelectors: string[], enabled: boolean): void {
    this.hoverKey = hoverKey;
    this.ignoreSelectors = ignoreSelectors;
    this.enabled = enabled;
    if (!enabled || hoverKey === 'none') {
      this.clearHighlight();
      this.lastTriggeredEl = null;
    }
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    document.addEventListener('mousemove', this.onMouseMove, { passive: true });
    document.addEventListener('click', this.onClick, true);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.clearHighlight();
    this.lastTriggeredEl = null;
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('click', this.onClick, true);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
  }

  private scheduleDwell(element: Element): void {
    this.cancelDwell();
    this.dwellTimer = setTimeout(() => {
      this.dwellTimer = null;
      if (!this.enabled || !element.isConnected || this.highlightedEl !== element) {
        return;
      }
      this.lastTriggeredEl = element;
      this.callbacks.onHoverTrigger(element, false);
    }, DWELL_DELAY_MS);
  }

  private cancelDwell(): void {
    if (this.dwellTimer !== null) {
      clearTimeout(this.dwellTimer);
      this.dwellTimer = null;
    }
  }

  private clearHighlight(): void {
    this.cancelDwell();
    if (this.highlightedEl) {
      this.highlightedEl.removeAttribute(HOVER_ATTR);
      this.highlightedEl = null;
    }
  }
}
