import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  exportConfigJson,
  formatBytes,
  parseCustomHeadersJson,
  parseGlossaryJson,
  parseImportedConfig,
  sanitizeConfigForExport,
} from '@/options/configBackup';
import { DEFAULT_CONFIG, createDefaultProfile } from '@/shared/constants';
import { SKIN_LIST } from '@/shared/skins';
import { CSS_VAR_KEYS, resolveAssetUrl, skinToCssVariables } from './theme';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('skinToCssVariables', () => {
  it('generates all 16 non-empty CSS variables for all 9 skins', () => {
    expect(SKIN_LIST).toHaveLength(9);

    for (const skin of SKIN_LIST) {
      const vars = skinToCssVariables(skin);
      for (const key of CSS_VAR_KEYS) {
        expect(vars[key], `skin "${skin.id}" missing "${key}"`).toBeTruthy();
        expect(typeof vars[key]).toBe('string');
        expect(vars[key].trim().length).toBeGreaterThan(0);
      }
      expect(vars['--ac-primary']).toBe(skin.palette.primary);
      expect(vars['--ac-bg']).toBe(skin.palette.bg);
      expect(vars['--ac-gradient']).toBe(skin.palette.gradient);
    }
  });
});

describe('resolveAssetUrl', () => {
  it('returns null for null/undefined/empty path', () => {
    expect(resolveAssetUrl(null)).toBeNull();
    expect(resolveAssetUrl(undefined)).toBeNull();
    expect(resolveAssetUrl('')).toBeNull();
  });

  it('uses relative ./ path outside Chrome extension runtime', () => {
    vi.stubGlobal('chrome', undefined);
    expect(resolveAssetUrl('skins/gemini/avatar.webp')).toBe('./skins/gemini/avatar.webp');
    expect(resolveAssetUrl('/skins/grok/hero.webp')).toBe('./skins/grok/hero.webp');
  });

  it('uses chrome.runtime.getURL when available', () => {
    const getURL = vi.fn((p: string) => `chrome-extension://abc123/${p}`);
    vi.stubGlobal('chrome', { runtime: { getURL } });

    expect(resolveAssetUrl('skins/claude/idle.webp')).toBe(
      'chrome-extension://abc123/skins/claude/idle.webp',
    );
    expect(getURL).toHaveBeenCalledWith('skins/claude/idle.webp');
  });
});

describe('configBackup helpers', () => {
  const sampleConfig = {
    ...DEFAULT_CONFIG,
    profiles: [
      createDefaultProfile('deepseek', {
        id: 'p-ds',
        apiKey: 'sk-secret-123',
        customHeaders: {
          Authorization: 'Bearer sk-header-secret',
          'X-Title': 'AiChan',
        },
      }),
    ],
    activeProfileId: 'p-ds',
  };

  it('sanitizes apiKey and sensitive headers when redactApiKeys=true', () => {
    const safe = sanitizeConfigForExport(sampleConfig, true);
    expect(safe.profiles[0].apiKey).toBe('');
    expect(safe.profiles[0].customHeaders?.Authorization).toBe('');
    expect(safe.profiles[0].customHeaders?.['X-Title']).toBe('AiChan');
    // Original must remain untouched
    expect(sampleConfig.profiles[0].apiKey).toBe('sk-secret-123');
  });

  it('preserves apiKey when redactApiKeys=false', () => {
    const full = sanitizeConfigForExport(sampleConfig, false);
    expect(full.profiles[0].apiKey).toBe('sk-secret-123');
    expect(full.profiles[0].customHeaders?.Authorization).toBe('Bearer sk-header-secret');
  });

  it('round-trips exported redacted JSON and preserves matching local API keys', () => {
    const json = exportConfigJson(sampleConfig, true);
    const parsed = parseImportedConfig(json, sampleConfig);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.config.profiles[0].apiKey).toBe('sk-secret-123');
    expect(parsed.warnings.length).toBeGreaterThan(0);
  });

  it('rejects malformed JSON cleanly', () => {
    const parsed = parseImportedConfig('{not valid json', sampleConfig);
    expect(parsed.ok).toBe(false);
  });

  it('parses glossary JSON and rejects empty/invalid payloads', () => {
    const ok = parseGlossaryJson(
      JSON.stringify([{ source: 'LLM', target: '大语言模型', note: '术语' }]),
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.entries[0].source).toBe('LLM');
      expect(ok.entries[0].enabled).toBe(true);
    }

    expect(parseGlossaryJson('{"foo":"bar"}').ok).toBe(false);
  });

  it('validates custom headers JSON', () => {
    expect(parseCustomHeadersJson('')).toEqual({ ok: true, headers: undefined });
    expect(parseCustomHeadersJson('{"X-Test":"1"}')).toEqual({
      ok: true,
      headers: { 'X-Test': '1' },
    });
    expect(parseCustomHeadersJson('["bad"]').ok).toBe(false);
  });

  it('formats byte sizes readably', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.00 MB');
  });
});
