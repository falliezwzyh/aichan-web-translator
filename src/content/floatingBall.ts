import { LANGUAGES } from '@/shared/constants';
import type {
  FloatingBallPosition,
  LanguageCode,
  PageTranslationStatus,
  SkinDefinition,
  SkinMood,
} from '@/shared/types';
import {
  applySkinVarsToHost,
  createEl,
  createShadowHost,
  createTranslateSvgIcon,
  resolveAssetUrl,
  type ShadowHostHandle,
} from './shadowUi';

export interface FloatingBallCallbacks {
  onTranslateBilingual: () => void;
  onReplaceMode: () => void;
  onRestoreOriginal: () => void;
  onChangeTargetLang: (lang: LanguageCode) => void;
  onHideBall: () => void;
  onDisableSite: () => void;
  onOpenOptions: () => void;
  onPositionChange: (pos: FloatingBallPosition) => void;
}

const HOST_ID = 'aichan-ball-host';
const BALL_SIZE = 48;
const EDGE_MARGIN = 12;
const DRAG_THRESHOLD_PX = 5;
const RING_RADIUS = 25;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const QUICK_LANGS: LanguageCode[] = ['zh-CN', 'en', 'ja', 'ko'];

const BALL_CSS = `
.ball-wrap {
  position: fixed;
  width: ${BALL_SIZE}px;
  height: ${BALL_SIZE}px;
  pointer-events: auto;
  touch-action: none;
  user-select: none;
  transition: left 0.22s cubic-bezier(0.22, 1, 0.36, 1), top 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}
.ball-wrap.dragging {
  transition: none;
  cursor: grabbing;
}
.ball-btn {
  position: relative;
  width: ${BALL_SIZE}px;
  height: ${BALL_SIZE}px;
  border-radius: 999px;
  border: 2px solid var(--aichan-primary);
  background: var(--aichan-glass-bg);
  box-shadow: var(--aichan-shadow);
  padding: 0;
  margin: 0;
  cursor: pointer;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--aichan-primary);
  transition: transform 0.16s ease, box-shadow 0.18s ease, border-color 0.2s ease;
}
.ball-btn:hover {
  transform: scale(1.06);
}
.ball-btn:active {
  transform: scale(0.96);
}
.ball-btn.minimal {
  border-width: 1.5px;
  border-color: var(--aichan-border);
  background: var(--aichan-surface);
  color: var(--aichan-text);
}
.ball-avatar {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 18%;
  display: block;
  pointer-events: none;
}
.ball-ring {
  position: absolute;
  inset: -4px;
  width: ${BALL_SIZE + 8}px;
  height: ${BALL_SIZE + 8}px;
  pointer-events: none;
  transform: rotate(-90deg);
  opacity: 0;
  transition: opacity 0.2s ease;
}
.ball-ring.visible {
  opacity: 1;
}
.ball-badge {
  position: absolute;
  bottom: -6px;
  left: 50%;
  transform: translateX(-50%);
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--aichan-primary-text);
  background: var(--aichan-primary);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.18s ease;
}
.ball-badge.visible {
  opacity: 1;
}
.ball-badge.error {
  background: #DC2626;
  color: #FFFFFF;
}
.ball-dot {
  position: absolute;
  top: 1px;
  right: 1px;
  width: 10px;
  height: 10px;
  border-radius: 999px;
  border: 2px solid var(--aichan-surface);
  background: #10B981;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.18s ease;
}
.ball-dot.visible {
  opacity: 1;
}
.ball-dot.error {
  background: #EF4444;
}
.menu {
  position: fixed;
  width: 228px;
  padding: 10px;
  border-radius: 14px;
  background: var(--aichan-glass-bg);
  backdrop-filter: blur(12px);
  border: 1px solid var(--aichan-border);
  box-shadow: var(--aichan-shadow);
  color: var(--aichan-text);
  pointer-events: auto;
  display: none;
  flex-direction: column;
  gap: 8px;
  z-index: 2;
}
.menu.open {
  display: flex;
}
.menu-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 7px;
  border-bottom: 1px solid var(--aichan-border);
}
.menu-avatar {
  width: 32px;
  height: 32px;
  border-radius: 999px;
  object-fit: cover;
  object-position: center 18%;
  border: 1.5px solid var(--aichan-primary);
  flex-shrink: 0;
}
.menu-icon-wrap {
  width: 32px;
  height: 32px;
  border-radius: 999px;
  background: var(--aichan-surface-alt);
  color: var(--aichan-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.menu-meta {
  min-width: 0;
  flex: 1;
}
.menu-title {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--aichan-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.menu-status {
  font-size: 11px;
  color: var(--aichan-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.menu-actions {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.menu-btn {
  appearance: none;
  width: 100%;
  border: 1px solid transparent;
  background: transparent;
  color: var(--aichan-text);
  font-size: 12.5px;
  font-weight: 500;
  text-align: left;
  padding: 6px 9px;
  border-radius: 8px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  transition: background-color 0.14s ease, color 0.14s ease;
}
.menu-btn:hover {
  background: var(--aichan-hover-bg);
}
.menu-btn.active {
  background: var(--aichan-primary);
  color: var(--aichan-primary-text);
  font-weight: 600;
}
.menu-btn .hint {
  font-size: 10px;
  opacity: 0.72;
}
.menu-lang {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 6px;
  border-top: 1px solid var(--aichan-border);
}
.menu-lang-label {
  font-size: 11px;
  color: var(--aichan-text-muted);
  padding: 0 2px;
}
.lang-chips {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
}
.lang-chip {
  appearance: none;
  border: 1px solid var(--aichan-border);
  background: var(--aichan-surface);
  color: var(--aichan-text);
  font-size: 10.5px;
  font-weight: 600;
  padding: 4px 2px;
  border-radius: 7px;
  cursor: pointer;
  text-align: center;
}
.lang-chip:hover {
  background: var(--aichan-surface-alt);
}
.lang-chip.active {
  border-color: var(--aichan-primary);
  background: var(--aichan-badge-bg);
  color: var(--aichan-badge-text);
}
.lang-select {
  width: 100%;
  padding: 4px 7px;
  border-radius: 7px;
  border: 1px solid var(--aichan-border);
  background: var(--aichan-surface);
  color: var(--aichan-text);
  font-size: 11.5px;
  outline: none;
  cursor: pointer;
}
.menu-footer {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding-top: 6px;
  border-top: 1px solid var(--aichan-border);
}
.footer-btn {
  appearance: none;
  border: 1px solid var(--aichan-border);
  background: var(--aichan-surface);
  color: var(--aichan-text-muted);
  font-size: 11px;
  padding: 5px 6px;
  border-radius: 7px;
  cursor: pointer;
  text-align: center;
}
.footer-btn:hover {
  color: var(--aichan-text);
  background: var(--aichan-surface-alt);
}
.footer-btn.primary {
  grid-column: span 2;
  border-color: transparent;
  background: var(--aichan-surface-alt);
  color: var(--aichan-badge-text);
  font-weight: 600;
}
`;

function clampYRatio(value: number): number {
  if (!Number.isFinite(value)) return 0.72;
  return Math.min(0.92, Math.max(0.08, value));
}

function normalizePos(pos: FloatingBallPosition | null): {
  edge: 'left' | 'right';
  yRatio: number;
} {
  if (!pos) return { edge: 'right', yRatio: 0.72 };
  const vw = Math.max(1, window.innerWidth || 1280);
  const vh = Math.max(1, window.innerHeight || 720);
  const normX = pos.x > 1 ? pos.x / vw : pos.x;
  const normY = pos.y > 1 ? pos.y / vh : pos.y;
  return {
    edge: normX < 0.5 ? 'left' : 'right',
    yRatio: clampYRatio(normY),
  };
}

export class FloatingBall {
  private handle: ShadowHostHandle | null = null;
  private wrap: HTMLDivElement | null = null;
  private ballBtn: HTMLButtonElement | null = null;
  private ringSvg: SVGSVGElement | null = null;
  private ringProgress: SVGCircleElement | null = null;
  private badgeEl: HTMLSpanElement | null = null;
  private dotEl: HTMLSpanElement | null = null;
  private menuEl: HTMLDivElement | null = null;

  private menuAvatarWrap: HTMLDivElement | null = null;
  private menuTitleEl: HTMLDivElement | null = null;
  private menuStatusEl: HTMLDivElement | null = null;
  private btnBilingual: HTMLButtonElement | null = null;
  private btnReplace: HTMLButtonElement | null = null;
  private btnOriginal: HTMLButtonElement | null = null;
  private langChips = new Map<LanguageCode, HTMLButtonElement>();
  private langSelect: HTMLSelectElement | null = null;

  private skin: SkinDefinition;
  private status: PageTranslationStatus;
  private edge: 'left' | 'right' = 'right';
  private yRatio = 0.72;
  private menuOpen = false;
  private dragging = false;
  private movedDuringDrag = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private originLeft = 0;
  private originTop = 0;

  private readonly callbacks: FloatingBallCallbacks;

  private readonly onDocPointerDown = (ev: MouseEvent): void => {
    if (!this.menuOpen || !this.handle) return;
    const path = ev.composedPath?.() ?? [];
    if (path.includes(this.handle.host)) return;
    this.setMenuOpen(false);
  };

  private readonly onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape' && this.menuOpen) {
      this.setMenuOpen(false);
    }
  };

  private readonly onResize = (): void => {
    this.applyPosition();
    if (this.menuOpen) this.positionMenu();
  };

  constructor(
    skin: SkinDefinition,
    status: PageTranslationStatus,
    position: FloatingBallPosition | null,
    callbacks: FloatingBallCallbacks,
  ) {
    this.skin = skin;
    this.status = status;
    this.callbacks = callbacks;
    const norm = normalizePos(position);
    this.edge = norm.edge;
    this.yRatio = norm.yRatio;
  }

  mount(): void {
    if (this.handle) return;
    const handle = createShadowHost(HOST_ID, BALL_CSS, 2147483646);
    this.handle = handle;
    applySkinVarsToHost(handle.host, this.skin);

    const wrap = createEl('div', 'ball-wrap');
    this.wrap = wrap;

    const ballBtn = createEl('button', 'ball-btn');
    ballBtn.type = 'button';
    ballBtn.setAttribute('aria-label', 'AI娘翻译快捷菜单');
    ballBtn.title = 'AI娘翻译（点击展开菜单，拖动吸附边缘，Alt+T 翻译）';
    this.ballBtn = ballBtn;

    const { svg, progress } = this.buildProgressRing();
    this.ringSvg = svg;
    this.ringProgress = progress;

    const badge = createEl('span', 'ball-badge');
    this.badgeEl = badge;

    const dot = createEl('span', 'ball-dot');
    this.dotEl = dot;

    wrap.appendChild(svg);
    wrap.appendChild(ballBtn);
    wrap.appendChild(badge);
    wrap.appendChild(dot);

    this.buildMenu(handle.container);
    handle.container.appendChild(wrap);

    this.bindDragEvents(ballBtn, wrap);
    this.updateSkinAndMood();
    this.updateStatusUI();
    this.applyPosition();

    document.addEventListener('mousedown', this.onDocPointerDown);
    document.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('resize', this.onResize);
  }

  unmount(): void {
    if (!this.handle) return;
    document.removeEventListener('mousedown', this.onDocPointerDown);
    document.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('resize', this.onResize);
    this.menuOpen = false;
    this.handle.destroy();
    this.handle = null;
    this.wrap = null;
    this.ballBtn = null;
    this.menuEl = null;
    this.langChips.clear();
  }

  isMounted(): boolean {
    return this.handle !== null;
  }

  setSkin(skin: SkinDefinition): void {
    this.skin = skin;
    if (!this.handle) return;
    applySkinVarsToHost(this.handle.host, skin);
    this.updateSkinAndMood();
  }

  setStatus(status: PageTranslationStatus): void {
    this.status = status;
    if (!this.handle) return;
    this.updateSkinAndMood();
    this.updateStatusUI();
  }

  setPosition(pos: FloatingBallPosition | null): void {
    if (this.dragging) return;
    const norm = normalizePos(pos);
    this.edge = norm.edge;
    this.yRatio = norm.yRatio;
    this.applyPosition();
  }

  private buildProgressRing(): { svg: SVGSVGElement; progress: SVGCircleElement } {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'ball-ring');
    svg.setAttribute('viewBox', '0 0 56 56');

    const track = document.createElementNS(ns, 'circle');
    track.setAttribute('cx', '28');
    track.setAttribute('cy', '28');
    track.setAttribute('r', String(RING_RADIUS));
    track.setAttribute('fill', 'none');
    track.setAttribute('stroke', 'rgba(148, 163, 184, 0.35)');
    track.setAttribute('stroke-width', '3');

    const progress = document.createElementNS(ns, 'circle');
    progress.setAttribute('cx', '28');
    progress.setAttribute('cy', '28');
    progress.setAttribute('r', String(RING_RADIUS));
    progress.setAttribute('fill', 'none');
    progress.setAttribute('stroke', 'var(--aichan-primary)');
    progress.setAttribute('stroke-width', '3');
    progress.setAttribute('stroke-linecap', 'round');
    progress.setAttribute('stroke-dasharray', String(RING_CIRCUMFERENCE));
    progress.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE));

    svg.appendChild(track);
    svg.appendChild(progress);
    return { svg, progress };
  }

  private buildMenu(container: HTMLDivElement): void {
    const menu = createEl('div', 'menu');
    this.menuEl = menu;

    const header = createEl('div', 'menu-header');
    const avatarWrap = createEl('div');
    this.menuAvatarWrap = avatarWrap;

    const meta = createEl('div', 'menu-meta');
    const title = createEl('div', 'menu-title', this.skin.shortName);
    const statusText = createEl('div', 'menu-status', '待翻译');
    this.menuTitleEl = title;
    this.menuStatusEl = statusText;
    meta.appendChild(title);
    meta.appendChild(statusText);

    header.appendChild(avatarWrap);
    header.appendChild(meta);
    menu.appendChild(header);

    const actions = createEl('div', 'menu-actions');
    const btnBi = createEl('button', 'menu-btn');
    btnBi.type = 'button';
    btnBi.appendChild(createEl('span', undefined, '整页翻译 / 双语对照'));
    btnBi.appendChild(createEl('span', 'hint', 'Alt+T'));
    btnBi.addEventListener('click', () => {
      this.setMenuOpen(false);
      this.callbacks.onTranslateBilingual();
    });
    this.btnBilingual = btnBi;

    const btnRep = createEl('button', 'menu-btn');
    btnRep.type = 'button';
    btnRep.appendChild(createEl('span', undefined, '仅译文'));
    btnRep.appendChild(createEl('span', 'hint', 'Alt+R'));
    btnRep.addEventListener('click', () => {
      this.setMenuOpen(false);
      this.callbacks.onReplaceMode();
    });
    this.btnReplace = btnRep;

    const btnOrig = createEl('button', 'menu-btn');
    btnOrig.type = 'button';
    btnOrig.appendChild(createEl('span', undefined, '恢复原文'));
    btnOrig.addEventListener('click', () => {
      this.setMenuOpen(false);
      this.callbacks.onRestoreOriginal();
    });
    this.btnOriginal = btnOrig;

    actions.appendChild(btnBi);
    actions.appendChild(btnRep);
    actions.appendChild(btnOrig);
    menu.appendChild(actions);

    const langSection = createEl('div', 'menu-lang');
    langSection.appendChild(createEl('div', 'menu-lang-label', '目标语言'));

    const chips = createEl('div', 'lang-chips');
    for (const code of QUICK_LANGS) {
      const opt = LANGUAGES.find((l) => l.code === code);
      if (!opt) continue;
      const chip = createEl('button', 'lang-chip', opt.shortLabel);
      chip.type = 'button';
      chip.addEventListener('click', () => {
        this.callbacks.onChangeTargetLang(code);
        this.setMenuOpen(false);
      });
      this.langChips.set(code, chip);
      chips.appendChild(chip);
    }
    langSection.appendChild(chips);

    const select = createEl('select', 'lang-select');
    select.setAttribute('aria-label', '选择目标语言');
    for (const lang of LANGUAGES) {
      const opt = createEl('option', undefined, `${lang.name} (${lang.nativeName})`);
      opt.value = lang.code;
      select.appendChild(opt);
    }
    select.addEventListener('change', () => {
      this.callbacks.onChangeTargetLang(select.value as LanguageCode);
      this.setMenuOpen(false);
    });
    this.langSelect = select;
    langSection.appendChild(select);
    menu.appendChild(langSection);

    const footer = createEl('div', 'menu-footer');
    const hideBtn = createEl('button', 'footer-btn', '隐藏悬浮球');
    hideBtn.type = 'button';
    hideBtn.addEventListener('click', () => {
      this.setMenuOpen(false);
      this.callbacks.onHideBall();
    });

    const disableBtn = createEl('button', 'footer-btn', '禁用本站');
    disableBtn.type = 'button';
    disableBtn.addEventListener('click', () => {
      this.setMenuOpen(false);
      this.callbacks.onDisableSite();
    });

    const optBtn = createEl('button', 'footer-btn primary', '打开设置');
    optBtn.type = 'button';
    optBtn.addEventListener('click', () => {
      this.setMenuOpen(false);
      this.callbacks.onOpenOptions();
    });

    footer.appendChild(hideBtn);
    footer.appendChild(disableBtn);
    footer.appendChild(optBtn);
    menu.appendChild(footer);

    container.appendChild(menu);
  }

  private bindDragEvents(btn: HTMLButtonElement, wrap: HTMLDivElement): void {
    btn.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      this.dragging = true;
      this.movedDuringDrag = false;
      this.dragStartX = ev.clientX;
      this.dragStartY = ev.clientY;
      const rect = wrap.getBoundingClientRect();
      this.originLeft = rect.left;
      this.originTop = rect.top;
      wrap.classList.add('dragging');
      try {
        btn.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore capture failure in test environments.
      }
    });

    btn.addEventListener('pointermove', (ev) => {
      if (!this.dragging) return;
      const dx = ev.clientX - this.dragStartX;
      const dy = ev.clientY - this.dragStartY;
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        this.movedDuringDrag = true;
        if (this.menuOpen) this.setMenuOpen(false);
      }
      if (!this.movedDuringDrag) return;
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const left = Math.min(vw - BALL_SIZE - 4, Math.max(4, this.originLeft + dx));
      const top = Math.min(vh - BALL_SIZE - 4, Math.max(4, this.originTop + dy));
      wrap.style.left = `${left}px`;
      wrap.style.top = `${top}px`;
    });

    const finishDrag = (ev: PointerEvent): void => {
      if (!this.dragging) return;
      this.dragging = false;
      wrap.classList.remove('dragging');
      try {
        btn.releasePointerCapture(ev.pointerId);
      } catch {
        // Ignore.
      }

      if (this.movedDuringDrag) {
        const vw = Math.max(1, window.innerWidth || 1280);
        const vh = Math.max(1, window.innerHeight || 720);
        const centerX = ev.clientX;
        const centerY = ev.clientY;
        this.edge = centerX < vw / 2 ? 'left' : 'right';
        this.yRatio = clampYRatio(centerY / vh);
        this.applyPosition();
        this.callbacks.onPositionChange({
          x: this.edge === 'left' ? 0 : 1,
          y: Number(this.yRatio.toFixed(4)),
        });
      } else {
        this.setMenuOpen(!this.menuOpen);
      }
    };

    btn.addEventListener('pointerup', finishDrag);
    btn.addEventListener('pointercancel', finishDrag);
  }

  private setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    if (!this.menuEl) return;
    this.menuEl.classList.toggle('open', open);
    if (open) {
      this.positionMenu();
    }
  }

  private applyPosition(): void {
    if (!this.wrap) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const left =
      this.edge === 'left' ? EDGE_MARGIN : Math.max(EDGE_MARGIN, vw - BALL_SIZE - EDGE_MARGIN);
    const maxTop = Math.max(EDGE_MARGIN, vh - BALL_SIZE - EDGE_MARGIN);
    const top = Math.min(maxTop, Math.max(EDGE_MARGIN, Math.round(vh * this.yRatio - BALL_SIZE / 2)));

    this.wrap.style.left = `${left}px`;
    this.wrap.style.top = `${top}px`;
  }

  private positionMenu(): void {
    if (!this.menuEl || !this.wrap) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const ballRect = this.wrap.getBoundingClientRect();
    const menuWidth = 228;
    const menuHeight = this.menuEl.offsetHeight || 290;

    let left =
      this.edge === 'left'
        ? ballRect.right + 10
        : ballRect.left - menuWidth - 10;
    left = Math.min(vw - menuWidth - 10, Math.max(10, left));

    let top = ballRect.top + ballRect.height / 2 - menuHeight / 2;
    top = Math.min(vh - menuHeight - 10, Math.max(10, top));

    this.menuEl.style.left = `${left}px`;
    this.menuEl.style.top = `${top}px`;
  }

  private updateSkinAndMood(): void {
    if (!this.ballBtn || !this.menuAvatarWrap || !this.menuTitleEl) return;
    const mood: SkinMood = this.status.mood ?? 'idle';
    const isMinimal = this.skin.id === 'minimal';
    const moodUrl = resolveAssetUrl(this.skin.assets.moods[mood]);

    this.ballBtn.classList.toggle('minimal', isMinimal || !moodUrl);
    while (this.ballBtn.firstChild) {
      this.ballBtn.removeChild(this.ballBtn.firstChild);
    }

    if (!isMinimal && moodUrl) {
      const img = document.createElement('img');
      img.className = 'ball-avatar';
      img.src = moodUrl;
      img.alt = this.skin.shortName;
      img.draggable = false;
      this.ballBtn.appendChild(img);
    } else {
      this.ballBtn.appendChild(createTranslateSvgIcon(20, this.skin.palette.primary));
    }

    while (this.menuAvatarWrap.firstChild) {
      this.menuAvatarWrap.removeChild(this.menuAvatarWrap.firstChild);
    }
    const headerUrl = resolveAssetUrl(this.skin.assets.moods[mood] ?? this.skin.assets.avatar);
    if (!isMinimal && headerUrl) {
      const mImg = document.createElement('img');
      mImg.className = 'menu-avatar';
      mImg.src = headerUrl;
      mImg.alt = this.skin.shortName;
      this.menuAvatarWrap.appendChild(mImg);
    } else {
      const iconBox = createEl('div', 'menu-icon-wrap');
      iconBox.appendChild(createTranslateSvgIcon(16, this.skin.palette.primary));
      this.menuAvatarWrap.appendChild(iconBox);
    }

    this.menuTitleEl.textContent = isMinimal ? '极简翻译' : `${this.skin.shortName} 娘`;
  }

  private updateStatusUI(): void {
    const { state, totalCount, translatedCount, errorCount, mode, targetLang } = this.status;
    const isTranslating = state === 'translating';
    const pct =
      totalCount > 0
        ? Math.min(100, Math.round((translatedCount / totalCount) * 100))
        : 0;

    if (this.ringSvg && this.ringProgress) {
      this.ringSvg.classList.toggle('visible', isTranslating);
      const offset = RING_CIRCUMFERENCE * (1 - pct / 100);
      this.ringProgress.setAttribute('stroke-dashoffset', String(offset));
    }

    if (this.badgeEl) {
      if (isTranslating) {
        this.badgeEl.textContent = `${pct}%`;
        this.badgeEl.className = 'ball-badge visible';
      } else if (state === 'error') {
        this.badgeEl.textContent = '异常';
        this.badgeEl.className = 'ball-badge visible error';
      } else {
        this.badgeEl.className = 'ball-badge';
      }
    }

    if (this.dotEl) {
      if (!isTranslating && state === 'translated') {
        this.dotEl.className = errorCount > 0 ? 'ball-dot visible error' : 'ball-dot visible';
      } else if (!isTranslating && state === 'error') {
        this.dotEl.className = 'ball-dot visible error';
      } else {
        this.dotEl.className = 'ball-dot';
      }
    }

    if (this.menuStatusEl) {
      if (isTranslating) {
        this.menuStatusEl.textContent = `翻译中 ${translatedCount}/${totalCount} (${pct}%)`;
      } else if (state === 'translated') {
        this.menuStatusEl.textContent =
          errorCount > 0
            ? `完成 ${translatedCount}/${totalCount} · 失败 ${errorCount}`
            : `已翻译 ${translatedCount}/${totalCount} 段`;
      } else if (state === 'error') {
        this.menuStatusEl.textContent = this.status.lastError || `翻译异常 (${errorCount})`;
      } else {
        this.menuStatusEl.textContent = '点击开始翻译当前页';
      }
    }

    this.btnBilingual?.classList.toggle('active', mode === 'bilingual' && state !== 'idle');
    this.btnReplace?.classList.toggle('active', mode === 'replace' && state !== 'idle');
    this.btnOriginal?.classList.toggle('active', mode === 'original' || state === 'idle');

    for (const [code, chip] of this.langChips) {
      chip.classList.toggle('active', code === targetLang);
    }
    if (this.langSelect && this.langSelect.value !== targetLang) {
      this.langSelect.value = targetLang;
    }
  }
}
