import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, STORAGE_KEY_CONFIG, createDefaultProfile } from './constants';
import {
  isDomainMatch,
  loadConfig,
  matchSiteRule,
  onConfigChanged,
  patchConfig,
  saveConfig,
} from './storage';
import type { SiteRule } from './types';

type StorageListener = (
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string,
) => void;

function createMockChromeStorage() {
  const store = new Map<string, unknown>();
  const listeners = new Set<StorageListener>();

  const emit = (key: string, oldValue: unknown, newValue: unknown) => {
    for (const listener of listeners) {
      listener({ [key]: { oldValue, newValue } }, 'local');
    }
  };

  const mockChrome = {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: store.get(key) })),
        set: vi.fn(async (items: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(items)) {
            const oldValue = store.get(k);
            store.set(k, v);
            emit(k, oldValue, v);
          }
        }),
      },
      onChanged: {
        addListener: vi.fn((fn: StorageListener) => listeners.add(fn)),
        removeListener: vi.fn((fn: StorageListener) => listeners.delete(fn)),
      },
    },
  };

  return { mockChrome, store, listeners };
}

describe('isDomainMatch', () => {
  it('matches exact domains and subdomains case-insensitively', () => {
    expect(isDomainMatch('https://github.com/user/repo', 'github.com')).toBe(true);
    expect(isDomainMatch('https://docs.github.com/en', 'GITHUB.COM')).toBe(true);
    expect(isDomainMatch('https://notgithub.com/', 'github.com')).toBe(false);
  });

  it('supports wildcard subdomain and path patterns', () => {
    expect(isDomainMatch('https://sub.example.com/a', '*.example.com')).toBe(true);
    expect(isDomainMatch('https://a.b.example.com/a', '*.example.com')).toBe(true);
    expect(isDomainMatch('https://example.com/a', '*.example.com')).toBe(true);
    expect(isDomainMatch('https://example.org/a', '*.example.com')).toBe(false);
    expect(isDomainMatch('https://example.com/docs/api', 'example.com/docs/*')).toBe(true);
    expect(isDomainMatch('https://example.com/blog/post', 'example.com/docs/*')).toBe(false);
    expect(isDomainMatch('https://example.com/app', 'https://example.com/app*')).toBe(true);
    expect(isDomainMatch('https://example.com/app', '*')).toBe(true);
  });

  it('returns false for empty or invalid inputs', () => {
    expect(isDomainMatch('', 'example.com')).toBe(false);
    expect(isDomainMatch('https://example.com', '   ')).toBe(false);
    expect(isDomainMatch('http://[::1', 'example.com')).toBe(false);
  });
});

describe('matchSiteRule', () => {
  const rules: SiteRule[] = [
    { pattern: 'docs.github.com', action: 'auto' },
    { pattern: 'github.com', action: 'disable' },
    { pattern: '*.news.ycombinator.com', action: 'auto' },
    { pattern: '   ', action: 'disable' },
  ];

  it('uses first-match ordering so specific overrides win', () => {
    expect(matchSiteRule('https://docs.github.com/en/actions', rules)).toEqual({
      pattern: 'docs.github.com',
      action: 'auto',
    });
    expect(matchSiteRule('https://github.com/openai/openai-node', rules)).toEqual({
      pattern: 'github.com',
      action: 'disable',
    });
    expect(matchSiteRule('https://news.ycombinator.com/news', rules)).toEqual({
      pattern: '*.news.ycombinator.com',
      action: 'auto',
    });
  });

  it('returns null when no rules match', () => {
    expect(matchSiteRule('https://developer.mozilla.org/', rules)).toBeNull();
    expect(matchSiteRule('https://example.com/', [])).toBeNull();
  });
});

describe('config storage helpers', () => {
  let mock: ReturnType<typeof createMockChromeStorage>;

  beforeEach(() => {
    mock = createMockChromeStorage();
    vi.stubGlobal('chrome', mock.mockChrome);
  });

  it('returns normalized defaults when storage is empty', async () => {
    const config = await loadConfig();
    expect(config.activeProfileId).toBe(DEFAULT_CONFIG.activeProfileId);
    expect(config.manualSkinId).toBe('gemini');
    expect(config.followApiSkin).toBe(true);
    expect(config.profiles.length).toBeGreaterThanOrEqual(1);
    expect(config.fontScale).toBe(0.95);
    expect(config.opacity).toBe(0.88);
    expect(config.enableSpecialRules).toBe(true);
    expect(config.enableInputTranslate).toBe(true);
    expect(config.inputTranslateTargetLang).toBe('auto');
  });

  it('backfills v1.1 fields when loading legacy persisted configs', async () => {
    const dsProfile = createDefaultProfile('deepseek', { id: 'ds-legacy' });
    mock.store.set(STORAGE_KEY_CONFIG, {
      activeProfileId: 'ds-legacy',
      profiles: [dsProfile],
      defaultTargetLang: 'zh-CN',
      enableSpecialRules: undefined,
      enableInputTranslate: undefined,
      inputTranslateTargetLang: undefined,
    });

    const loaded = await loadConfig();
    expect(loaded.enableSpecialRules).toBe(true);
    expect(loaded.enableInputTranslate).toBe(true);
    expect(loaded.inputTranslateTargetLang).toBe('auto');

    mock.store.set(STORAGE_KEY_CONFIG, {
      activeProfileId: 'ds-legacy',
      profiles: [dsProfile],
      enableSpecialRules: false,
      enableInputTranslate: false,
      inputTranslateTargetLang: 'en',
    });

    const explicit = await loadConfig();
    expect(explicit.enableSpecialRules).toBe(false);
    expect(explicit.enableInputTranslate).toBe(false);
    expect(explicit.inputTranslateTargetLang).toBe('en');

    mock.store.set(STORAGE_KEY_CONFIG, {
      activeProfileId: 'ds-legacy',
      profiles: [dsProfile],
      inputTranslateTargetLang: 'invalid-lang',
    });

    const invalid = await loadConfig();
    expect(invalid.inputTranslateTargetLang).toBe('auto');
  });

  it('normalizes invalid persisted values and falls back activeProfileId', async () => {
    const dsProfile = createDefaultProfile('deepseek', { id: 'ds-1' });
    mock.store.set(STORAGE_KEY_CONFIG, {
      activeProfileId: 'missing-id',
      profiles: [{ ...dsProfile, batchSize: 0, maxConcurrency: -2, maxBatchChars: 10 }],
      fontScale: 99,
      opacity: 0.01,
    });

    const loaded = await loadConfig();
    expect(loaded.activeProfileId).toBe('ds-1');
    expect(loaded.profiles[0].batchSize).toBe(1);
    expect(loaded.profiles[0].maxConcurrency).toBe(1);
    expect(loaded.profiles[0].maxBatchChars).toBe(200);
    expect(loaded.fontScale).toBe(1.6);
    expect(loaded.opacity).toBe(0.3);
  });

  it('saves, patches, and broadcasts config changes', async () => {
    const listener = vi.fn();
    const unsub = onConfigChanged(listener);

    const saved = await saveConfig({
      ...DEFAULT_CONFIG,
      defaultTargetLang: 'ja',
    });
    expect(saved.defaultTargetLang).toBe('ja');

    const patched = await patchConfig({
      translationMode: 'replace',
      manualSkinId: 'deepseek',
      showFloatingBall: false,
    });
    expect(patched.defaultTargetLang).toBe('ja');
    expect(patched.translationMode).toBe('replace');
    expect(patched.manualSkinId).toBe('deepseek');
    expect(patched.showFloatingBall).toBe(false);

    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener.mock.calls[1][0].manualSkinId).toBe('deepseek');
    expect(listener.mock.calls[1][1].translationMode).toBe('bilingual');

    unsub();
    await patchConfig({ enableCache: false });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
