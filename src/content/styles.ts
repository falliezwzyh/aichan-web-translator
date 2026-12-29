import type { SkinDefinition, TranslationStyle } from '@/shared/types';

export const PAGE_STYLE_ATTR = 'data-aichan-style';

export function hexToRgba(hex: string, alpha: number): string {
  const normalized = hex.trim().replace('#', '');
  const safeAlpha = Math.min(1, Math.max(0, alpha));
  if (/^[0-9a-f]{3}$/i.test(normalized)) {
    const r = parseInt(normalized[0] + normalized[0], 16);
    const g = parseInt(normalized[1] + normalized[1], 16);
    const b = parseInt(normalized[2] + normalized[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
  }
  if (/^[0-9a-f]{6}$/i.test(normalized)) {
    const r = parseInt(normalized.slice(0, 2), 16);
    const g = parseInt(normalized.slice(2, 4), 16);
    const b = parseInt(normalized.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
  }
  return hex;
}

export function buildPageStylesheet(skin: SkinDefinition): string {
  const { palette, isDark } = skin;
  const softBg = hexToRgba(palette.primary, isDark ? 0.16 : 0.06);
  const softBorder = hexToRgba(palette.primary, isDark ? 0.28 : 0.16);
  const hoverOutline = hexToRgba(palette.primary, 0.72);
  const hoverBg = hexToRgba(palette.primary, isDark ? 0.12 : 0.05);
  const shimmerMid = hexToRgba(palette.primary, isDark ? 0.26 : 0.16);
  const shimmerBase = hexToRgba(palette.primary, isDark ? 0.1 : 0.06);
  const loadingText = isDark ? palette.badgeText : palette.primary;
  const errorText = isDark ? '#FCA5A5' : '#B91C1C';
  const errorBg = isDark ? 'rgba(248, 113, 113, 0.16)' : 'rgba(239, 68, 68, 0.1)';
  const errorBorder = isDark
    ? 'rgba(248, 113, 113, 0.36)'
    : 'rgba(239, 68, 68, 0.28)';

  return `
:root {
  --aichan-primary: ${palette.primary};
  --aichan-primary-hover: ${palette.primaryHover};
  --aichan-primary-text: ${palette.primaryText};
  --aichan-accent: ${palette.accent};
  --aichan-border: ${palette.border};
  --aichan-bubble-bg: ${palette.bubbleBg};
  --aichan-bubble-border: ${palette.bubbleBorder};
  --aichan-text: ${palette.text};
  --aichan-text-muted: ${palette.textMuted};
  --aichan-soft-bg: ${softBg};
  --aichan-soft-border: ${softBorder};
}

[data-aichan-trans] {
  display: block;
  margin-top: 0.34em;
  margin-bottom: 0.14em;
  font-size: calc(1em * var(--aichan-font-scale, 0.95));
  line-height: 1.62;
  letter-spacing: 0.01em;
  opacity: var(--aichan-opacity, 0.88);
  color: inherit;
  font-weight: 400;
  text-align: start;
  word-break: break-word;
  white-space: pre-wrap;
  transition: opacity 0.2s ease, filter 0.22s ease, background-color 0.2s ease;
}

[data-aichan-trans][data-aichan-style-mode="soft"] {
  padding: 0.24em 0.58em;
  border-radius: 6px;
  background-color: var(--aichan-soft-bg, ${softBg});
  border: 1px solid var(--aichan-soft-border, ${softBorder});
}

[data-aichan-trans][data-aichan-style-mode="border"] {
  padding: 0.12em 0 0.12em 0.68em;
  border-inline-start: 3px solid var(--aichan-primary, ${palette.primary});
  background: transparent;
}

[data-aichan-trans][data-aichan-style-mode="dashed"] {
  padding: 0.08em 0;
  background: transparent;
  text-decoration-line: underline;
  text-decoration-style: dashed;
  text-decoration-color: var(--aichan-accent, ${palette.accent});
  text-decoration-thickness: 1.5px;
  text-underline-offset: 0.28em;
}

[data-aichan-trans][data-aichan-style-mode="blur"] {
  padding: 0.16em 0.42em;
  border-radius: 6px;
  background-color: var(--aichan-soft-bg, ${softBg});
  filter: blur(4.5px);
  opacity: 0.6;
  cursor: pointer;
  user-select: none;
}

[data-aichan-trans][data-aichan-style-mode="blur"]:hover,
[data-aichan-trans][data-aichan-style-mode="blur"]:focus-visible,
[data-aichan-trans][data-aichan-style-mode="blur"][data-aichan-revealed="true"] {
  filter: blur(0);
  opacity: var(--aichan-opacity, 0.9);
  user-select: text;
}

[data-aichan-trans][data-aichan-style-mode="plain"] {
  display: inline;
  margin-top: 0;
  margin-bottom: 0;
  margin-inline-start: 0.4em;
  padding: 0;
  border: none;
  background: transparent;
}

@keyframes aichan-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

@keyframes aichan-pulse {
  0%, 100% { opacity: 0.4; transform: scale(0.88); }
  50% { opacity: 1; transform: scale(1.06); }
}

[data-aichan-loading] {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 0.28em;
  margin-inline-start: 0.25em;
  padding: 0.14em 0.55em;
  border-radius: 999px;
  font-size: 0.78em;
  line-height: 1.4;
  color: ${loadingText};
  background: linear-gradient(90deg, ${shimmerBase} 0%, ${shimmerMid} 50%, ${shimmerBase} 100%);
  background-size: 200% 100%;
  animation: aichan-shimmer 1.6s ease-in-out infinite;
  vertical-align: middle;
  user-select: none;
}

[data-aichan-loading]::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background-color: var(--aichan-primary, ${palette.primary});
  animation: aichan-pulse 1.1s ease-in-out infinite;
}

[data-aichan-error] {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 0.28em;
  padding: 0.18em 0.55em;
  border-radius: 999px;
  font-size: 0.78em;
  line-height: 1.4;
  color: ${errorText};
  background: ${errorBg};
  border: 1px solid ${errorBorder};
  user-select: none;
}

[data-aichan-error] .aichan-retry-btn {
  appearance: none;
  border: none;
  background: #DC2626;
  color: #FFFFFF;
  font-size: 0.92em;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
  cursor: pointer;
  line-height: 1.35;
}

[data-aichan-error] .aichan-retry-btn:hover {
  background: #B91C1C;
}

[data-aichan-hover="true"] {
  outline: 2px dashed ${hoverOutline} !important;
  outline-offset: 2px !important;
  border-radius: 4px !important;
  background-color: ${hoverBg} !important;
  transition: outline-color 0.15s ease, background-color 0.15s ease;
}
`.trim();
}

export function applyPageTheme(
  skin: SkinDefinition,
  fontScale: number,
  opacity: number,
  _style?: TranslationStyle,
): void {
  if (typeof document === 'undefined') return;
  const head = document.head ?? document.documentElement;
  if (!head) return;

  let styleEl = document.querySelector<HTMLStyleElement>(
    `style[${PAGE_STYLE_ATTR}="true"]`,
  );
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.setAttribute(PAGE_STYLE_ATTR, 'true');
    head.appendChild(styleEl);
  }
  styleEl.textContent = buildPageStylesheet(skin);

  const root = document.documentElement;
  if (root?.style) {
    root.style.setProperty('--aichan-primary', skin.palette.primary);
    root.style.setProperty('--aichan-accent', skin.palette.accent);
    root.style.setProperty('--aichan-border', skin.palette.border);
    root.style.setProperty('--aichan-bubble-bg', skin.palette.bubbleBg);
    root.style.setProperty('--aichan-bubble-border', skin.palette.bubbleBorder);
    root.style.setProperty('--aichan-text', skin.palette.text);
    root.style.setProperty('--aichan-text-muted', skin.palette.textMuted);
    root.style.setProperty('--aichan-font-scale', String(fontScale));
    root.style.setProperty('--aichan-opacity', String(opacity));
  }
}

export function createShadowBaseCss(): string {
  return `
:host {
  all: initial;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 14px;
  line-height: 1.5;
  color: var(--aichan-text, #1E1B3A);
  -webkit-font-smoothing: antialiased;
}
*, *::before, *::after {
  box-sizing: border-box;
}
button, select, input {
  font-family: inherit;
}
`.trim();
}
