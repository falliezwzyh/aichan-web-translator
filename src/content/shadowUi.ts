import type { SkinDefinition } from '@/shared/types';
import { createShadowBaseCss, hexToRgba } from './styles';

export interface ShadowHostHandle {
  host: HTMLDivElement;
  shadow: ShadowRoot;
  container: HTMLDivElement;
  styleEl: HTMLStyleElement;
  destroy: () => void;
}

export function resolveAssetUrl(relativePath: string | null | undefined): string | null {
  if (!relativePath) return null;
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
      return chrome.runtime.getURL(relativePath);
    }
  } catch {
    return null;
  }
  return null;
}

export function applySkinVarsToHost(host: HTMLElement, skin: SkinDefinition): void {
  const { palette, isDark } = skin;
  const s = host.style;
  s.setProperty('--aichan-bg', palette.bg);
  s.setProperty('--aichan-surface', palette.surface);
  s.setProperty('--aichan-surface-alt', palette.surfaceAlt);
  s.setProperty('--aichan-text', palette.text);
  s.setProperty('--aichan-text-muted', palette.textMuted);
  s.setProperty('--aichan-border', palette.border);
  s.setProperty('--aichan-primary', palette.primary);
  s.setProperty('--aichan-primary-hover', palette.primaryHover);
  s.setProperty('--aichan-primary-text', palette.primaryText);
  s.setProperty('--aichan-accent', palette.accent);
  s.setProperty('--aichan-badge-bg', palette.badgeBg);
  s.setProperty('--aichan-badge-text', palette.badgeText);
  s.setProperty('--aichan-bubble-bg', palette.bubbleBg);
  s.setProperty('--aichan-bubble-border', palette.bubbleBorder);
  s.setProperty('--aichan-shadow', palette.shadow);
  s.setProperty('--aichan-gradient', palette.gradient);
  s.setProperty('--aichan-glass-bg', hexToRgba(palette.surface, isDark ? 0.92 : 0.96));
  s.setProperty('--aichan-hover-bg', hexToRgba(palette.primary, isDark ? 0.2 : 0.1));
  s.setProperty('--aichan-accent-text', isDark ? palette.badgeText : palette.primary);
  s.setProperty('--aichan-error-text', isDark ? '#FCA5A5' : '#B91C1C');
  s.setProperty(
    '--aichan-error-bg',
    isDark ? 'rgba(248, 113, 113, 0.16)' : 'rgba(239, 68, 68, 0.1)',
  );
  s.setProperty(
    '--aichan-error-border',
    isDark ? 'rgba(248, 113, 113, 0.36)' : 'rgba(239, 68, 68, 0.25)',
  );
}

export function createShadowHost(
  id: string,
  extraCss: string,
  zIndex = 2147483646,
): ShadowHostHandle {
  const existing = document.getElementById(id);
  if (existing) {
    existing.remove();
  }

  const host = document.createElement('div');
  host.id = id;
  host.setAttribute('data-aichan-host', 'true');
  host.setAttribute('translate', 'no');
  host.style.position = 'fixed';
  host.style.top = '0';
  host.style.left = '0';
  host.style.width = '0';
  host.style.height = '0';
  host.style.overflow = 'visible';
  host.style.zIndex = String(zIndex);
  host.style.pointerEvents = 'none';

  const shadow = host.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = `${createShadowBaseCss()}\n\n${extraCss}`;
  shadow.appendChild(styleEl);

  const container = document.createElement('div');
  container.className = 'aichan-shadow-root';
  shadow.appendChild(container);

  const mountTarget = document.documentElement ?? document.body;
  mountTarget.appendChild(host);

  return {
    host,
    shadow,
    container,
    styleEl,
    destroy: () => {
      host.remove();
    },
  };
}

export function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createTranslateSvgIcon(size = 18, color = 'currentColor'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', color);
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const paths = [
    'M5 8l6 6',
    'M4 14l6-6 2-3',
    'M2 5h12',
    'M7 2h1',
    'M22 22l-5-10-5 10',
    'M14 18h6',
  ];
  for (const d of paths) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

export function createCloseSvgIcon(size = 14): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const p1 = document.createElementNS(ns, 'path');
  p1.setAttribute('d', 'M18 6L6 18');
  const p2 = document.createElementNS(ns, 'path');
  p2.setAttribute('d', 'M6 6l12 12');
  svg.appendChild(p1);
  svg.appendChild(p2);
  return svg;
}
