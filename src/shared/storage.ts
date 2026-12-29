import {
  DEFAULT_CONFIG,
  DEFAULT_IGNORE_SELECTORS,
  LANGUAGE_MAP,
  STORAGE_KEY_CONFIG,
} from './constants';
import type { ApiProfile, ExtensionConfig, SiteRule } from './types';

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function normalizeConfig(raw: Partial<ExtensionConfig> | undefined): ExtensionConfig {
  const baseProfiles: ApiProfile[] =
    Array.isArray(raw?.profiles) && raw.profiles.length > 0
      ? raw.profiles.map((profile) => ({
          ...profile,
          temperature: Number.isFinite(profile.temperature) ? profile.temperature : 0.2,
          maxConcurrency: Math.max(
            1,
            Math.round(Number.isFinite(profile.maxConcurrency) ? profile.maxConcurrency : 3),
          ),
          batchSize: Math.max(
            1,
            Math.round(Number.isFinite(profile.batchSize) ? profile.batchSize : 12),
          ),
          maxBatchChars: Math.max(
            200,
            Math.round(Number.isFinite(profile.maxBatchChars) ? profile.maxBatchChars : 2400),
          ),
        }))
      : DEFAULT_CONFIG.profiles.map((p) => ({ ...p }));

  const activeProfileId = baseProfiles.some((p) => p.id === raw?.activeProfileId)
    ? (raw!.activeProfileId as string)
    : baseProfiles[0].id;

  return {
    ...DEFAULT_CONFIG,
    ...raw,
    activeProfileId,
    profiles: baseProfiles,
    fontScale: clamp(raw?.fontScale ?? DEFAULT_CONFIG.fontScale, 0.7, 1.6),
    opacity: clamp(raw?.opacity ?? DEFAULT_CONFIG.opacity, 0.3, 1.0),
    glossary: Array.isArray(raw?.glossary) ? raw.glossary : [],
    siteRules: Array.isArray(raw?.siteRules) ? raw.siteRules : [],
    ignoreSelectors: Array.isArray(raw?.ignoreSelectors)
      ? raw.ignoreSelectors
      : [...DEFAULT_IGNORE_SELECTORS],
    enableSpecialRules:
      typeof raw?.enableSpecialRules === 'boolean'
        ? raw.enableSpecialRules
        : DEFAULT_CONFIG.enableSpecialRules,
    enableInputTranslate:
      typeof raw?.enableInputTranslate === 'boolean'
        ? raw.enableInputTranslate
        : DEFAULT_CONFIG.enableInputTranslate,
    inputTranslateTargetLang:
      raw?.inputTranslateTargetLang === 'auto' ||
      (typeof raw?.inputTranslateTargetLang === 'string' &&
        raw.inputTranslateTargetLang in LANGUAGE_MAP)
        ? raw.inputTranslateTargetLang
        : DEFAULT_CONFIG.inputTranslateTargetLang,
    floatingBallPosition:
      raw?.floatingBallPosition &&
      Number.isFinite(raw.floatingBallPosition.x) &&
      Number.isFinite(raw.floatingBallPosition.y)
        ? { x: raw.floatingBallPosition.x, y: raw.floatingBallPosition.y }
        : null,
  };
}

function getStorageArea(): chrome.storage.LocalStorageArea {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    throw new Error('chrome.storage.local is unavailable');
  }
  return chrome.storage.local;
}

export async function loadConfig(): Promise<ExtensionConfig> {
  const area = getStorageArea();
  const data = await area.get(STORAGE_KEY_CONFIG);
  const raw = data[STORAGE_KEY_CONFIG] as Partial<ExtensionConfig> | undefined;
  return normalizeConfig(raw);
}

export async function saveConfig(config: ExtensionConfig): Promise<ExtensionConfig> {
  const area = getStorageArea();
  const normalized = normalizeConfig(config);
  await area.set({ [STORAGE_KEY_CONFIG]: normalized });
  return normalized;
}

export async function patchConfig(
  patch: Partial<ExtensionConfig>,
): Promise<ExtensionConfig> {
  const current = await loadConfig();
  const merged: ExtensionConfig = {
    ...current,
    ...patch,
    profiles: patch.profiles ?? current.profiles,
    glossary: patch.glossary ?? current.glossary,
    siteRules: patch.siteRules ?? current.siteRules,
    ignoreSelectors: patch.ignoreSelectors ?? current.ignoreSelectors,
  };
  return saveConfig(merged);
}

export function onConfigChanged(
  listener: (newConfig: ExtensionConfig, oldConfig: ExtensionConfig) => void,
): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return () => {};
  }
  const handler = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local') return;
    const change = changes[STORAGE_KEY_CONFIG];
    if (!change) return;
    const newConfig = normalizeConfig(
      change.newValue as Partial<ExtensionConfig> | undefined,
    );
    const oldConfig = normalizeConfig(
      change.oldValue as Partial<ExtensionConfig> | undefined,
    );
    listener(newConfig, oldConfig);
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

function escapeRegex(value: string): string {
  return value.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern.split('*').map(escapeRegex).join('.*');
  return new RegExp(`^${escaped}$`, 'i');
}

function parseUrlSafe(input: string): URL | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed);
  } catch {
    try {
      return new URL(`https://${trimmed}`);
    } catch {
      return null;
    }
  }
}

/**
 * Matches a URL or hostname against a domain or glob pattern:
 * - "example.com" matches "example.com" and subdomains like "docs.example.com".
 * - "*.example.com" matches "sub.example.com", "a.b.example.com", and "example.com".
 * - Patterns containing "/" or "://" match against host+pathname or origin+pathname.
 */
export function isDomainMatch(urlOrHost: string, rawPattern: string): boolean {
  const pattern = rawPattern.trim().toLowerCase();
  if (!pattern || !urlOrHost.trim()) return false;

  const parsed = parseUrlSafe(urlOrHost);
  if (!parsed) return false;

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const fullNoHash = `${parsed.protocol}//${host}${parsed.port ? `:${parsed.port}` : ''}${parsed.pathname}${parsed.search}`.toLowerCase();
  const hostPath = `${host}${parsed.pathname}`.toLowerCase();

  if (pattern === '*') return true;

  if (pattern.includes('://')) {
    const normalizedPattern = pattern.split('#')[0];
    return globToRegex(normalizedPattern).test(fullNoHash);
  }

  if (pattern.includes('/')) {
    const normalizedPattern = pattern.split('#')[0];
    const target = normalizedPattern.includes('?')
      ? `${host}${parsed.pathname}${parsed.search}`.toLowerCase()
      : hostPath;
    return globToRegex(normalizedPattern).test(target);
  }

  const normalizedHostPattern = pattern.replace(/\.$/, '');

  if (normalizedHostPattern.startsWith('*.')) {
    const suffix = normalizedHostPattern.slice(2);
    if (!suffix) return false;
    return host === suffix || host.endsWith(`.${suffix}`);
  }

  if (normalizedHostPattern.includes('*')) {
    return globToRegex(normalizedHostPattern).test(host);
  }

  return host === normalizedHostPattern || host.endsWith(`.${normalizedHostPattern}`);
}

/**
 * Returns the first matching SiteRule for the given URL (first-match wins so
 * users can place specific overrides ahead of broader domain rules).
 */
export function matchSiteRule(url: string, rules: SiteRule[]): SiteRule | null {
  if (!url || !Array.isArray(rules) || rules.length === 0) return null;
  for (const rule of rules) {
    if (!rule || !rule.pattern?.trim()) continue;
    if (isDomainMatch(url, rule.pattern)) {
      return rule;
    }
  }
  return null;
}
