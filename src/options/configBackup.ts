import {
  DEFAULT_CONFIG,
  DEFAULT_IGNORE_SELECTORS,
  LANGUAGE_MAP,
} from '@/shared/constants';
import { SKINS } from '@/shared/skins';
import type {
  ApiProfile,
  ExtensionConfig,
  GlossaryEntry,
  LanguageCode,
  SiteRule,
  SkinId,
  TranslationMode,
  TranslationStyle,
} from '@/shared/types';

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'x-goog-api-key',
  'api-key',
]);

function cloneDeep<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function sanitizeConfigForExport(
  config: ExtensionConfig,
  redactApiKeys: boolean,
): ExtensionConfig {
  const cloned = cloneDeep(config);
  if (!redactApiKeys) return cloned;

  cloned.profiles = cloned.profiles.map((profile) => {
    const nextHeaders = profile.customHeaders
      ? Object.fromEntries(
          Object.entries(profile.customHeaders).map(([key, val]) => [
            key,
            SENSITIVE_HEADER_KEYS.has(key.trim().toLowerCase()) ? '' : val,
          ]),
        )
      : undefined;
    return {
      ...profile,
      apiKey: '',
      ...(nextHeaders ? { customHeaders: nextHeaders } : {}),
    };
  });

  return cloned;
}

export function exportConfigJson(
  config: ExtensionConfig,
  redactApiKeys = true,
): string {
  const sanitized = sanitizeConfigForExport(config, redactApiKeys);
  return JSON.stringify(
    {
      format: 'aichan-translate-config',
      version: 1,
      redacted: redactApiKeys,
      exportedAt: new Date().toISOString(),
      config: sanitized,
    },
    null,
    2,
  );
}

const VALID_MODES = new Set<TranslationMode>(['bilingual', 'replace', 'original']);
const VALID_STYLES = new Set<TranslationStyle>([
  'soft',
  'border',
  'dashed',
  'blur',
  'plain',
]);
const VALID_HOVER_KEYS = new Set(['alt', 'shift', 'ctrl', 'none']);

function isValidLang(value: unknown): value is LanguageCode {
  return typeof value === 'string' && value in LANGUAGE_MAP;
}

function isValidSkin(value: unknown): value is SkinId {
  return typeof value === 'string' && value in SKINS;
}

export function parseImportedConfig(
  rawJson: string,
  currentConfig: ExtensionConfig,
):
  | { ok: true; config: ExtensionConfig; warnings: string[] }
  | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      error: `JSON 格式错误：${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: '导入内容必须是有效的 JSON 对象' };
  }

  const envelope = parsed as Record<string, unknown>;
  const rawConfig =
    envelope.format === 'aichan-translate-config' &&
    envelope.config &&
    typeof envelope.config === 'object'
      ? (envelope.config as Partial<ExtensionConfig>)
      : (envelope as Partial<ExtensionConfig>);

  const warnings: string[] = [];
  const currentProfilesById = new Map<string, ApiProfile>(
    currentConfig.profiles.map((p) => [p.id, p]),
  );

  let nextProfiles: ApiProfile[] = currentConfig.profiles;
  if (Array.isArray(rawConfig.profiles) && rawConfig.profiles.length > 0) {
    const validProfiles = rawConfig.profiles.filter(
      (p): p is ApiProfile =>
        Boolean(p) &&
        typeof p === 'object' &&
        typeof p.id === 'string' &&
        p.id.trim().length > 0 &&
        typeof p.name === 'string' &&
        typeof p.baseUrl === 'string' &&
        typeof p.model === 'string',
    );

    if (validProfiles.length === 0) {
      return { ok: false, error: 'profiles 数组为空或缺少必填字段（id / name / baseUrl / model）' };
    }

    let preservedKeys = 0;
    nextProfiles = validProfiles.map((p) => {
      const existing = currentProfilesById.get(p.id);
      const shouldPreserveKey = !p.apiKey && Boolean(existing?.apiKey);
      if (shouldPreserveKey) preservedKeys += 1;

      const protocol =
        p.protocol === 'gemini' || p.protocol === 'claude' ? p.protocol : 'openai';

      return {
        ...p,
        protocol,
        apiKey: shouldPreserveKey ? existing!.apiKey : p.apiKey ?? '',
        temperature: Number.isFinite(p.temperature)
          ? Math.min(2, Math.max(0, p.temperature))
          : 0.2,
        maxConcurrency: Math.min(
          12,
          Math.max(1, Math.round(Number.isFinite(p.maxConcurrency) ? p.maxConcurrency : 3)),
        ),
        batchSize: Math.min(
          40,
          Math.max(1, Math.round(Number.isFinite(p.batchSize) ? p.batchSize : 12)),
        ),
        maxBatchChars: Math.min(
          8000,
          Math.max(500, Math.round(Number.isFinite(p.maxBatchChars) ? p.maxBatchChars : 2400)),
        ),
      };
    });

    if (preservedKeys > 0) {
      warnings.push(`检测到脱敏备份，已保留本地 ${preservedKeys} 个同名 Profile 的 API Key`);
    }
  } else {
    warnings.push('备份中未包含 API Profiles，已保留当前本地接口配置');
  }

  const activeProfileId =
    typeof rawConfig.activeProfileId === 'string' &&
    nextProfiles.some((p) => p.id === rawConfig.activeProfileId)
      ? rawConfig.activeProfileId
      : nextProfiles[0].id;

  const glossary: GlossaryEntry[] = Array.isArray(rawConfig.glossary)
    ? rawConfig.glossary
        .filter(
          (g): g is GlossaryEntry =>
            Boolean(g) &&
            typeof g.source === 'string' &&
            g.source.trim().length > 0 &&
            typeof g.target === 'string' &&
            g.target.trim().length > 0,
        )
        .map((g, idx) => ({
          id: typeof g.id === 'string' && g.id.trim() ? g.id : `term-${Date.now()}-${idx}`,
          source: g.source.trim(),
          target: g.target.trim(),
          enabled: g.enabled !== false,
          ...(typeof g.note === 'string' && g.note.trim() ? { note: g.note.trim() } : {}),
        }))
    : currentConfig.glossary;

  const siteRules: SiteRule[] = Array.isArray(rawConfig.siteRules)
    ? rawConfig.siteRules
        .filter(
          (r): r is SiteRule =>
            Boolean(r) &&
            typeof r.pattern === 'string' &&
            r.pattern.trim().length > 0 &&
            (r.action === 'auto' || r.action === 'disable' || r.action === 'normal'),
        )
        .map((r) => ({ pattern: r.pattern.trim(), action: r.action }))
    : currentConfig.siteRules;

  const ignoreSelectors = Array.isArray(rawConfig.ignoreSelectors)
    ? rawConfig.ignoreSelectors
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
    : currentConfig.ignoreSelectors.length > 0
      ? currentConfig.ignoreSelectors
      : [...DEFAULT_IGNORE_SELECTORS];

  const merged: ExtensionConfig = {
    ...DEFAULT_CONFIG,
    ...currentConfig,
    activeProfileId,
    profiles: nextProfiles,
    manualSkinId: isValidSkin(rawConfig.manualSkinId)
      ? rawConfig.manualSkinId
      : currentConfig.manualSkinId,
    followApiSkin:
      typeof rawConfig.followApiSkin === 'boolean'
        ? rawConfig.followApiSkin
        : currentConfig.followApiSkin,
    defaultTargetLang: isValidLang(rawConfig.defaultTargetLang)
      ? rawConfig.defaultTargetLang
      : currentConfig.defaultTargetLang,
    reverseTargetLang: isValidLang(rawConfig.reverseTargetLang)
      ? rawConfig.reverseTargetLang
      : currentConfig.reverseTargetLang,
    translationMode:
      typeof rawConfig.translationMode === 'string' &&
      VALID_MODES.has(rawConfig.translationMode as TranslationMode)
        ? (rawConfig.translationMode as TranslationMode)
        : currentConfig.translationMode,
    translationStyle:
      typeof rawConfig.translationStyle === 'string' &&
      VALID_STYLES.has(rawConfig.translationStyle as TranslationStyle)
        ? (rawConfig.translationStyle as TranslationStyle)
        : currentConfig.translationStyle,
    fontScale:
      typeof rawConfig.fontScale === 'number' && Number.isFinite(rawConfig.fontScale)
        ? Math.min(1.6, Math.max(0.7, rawConfig.fontScale))
        : currentConfig.fontScale,
    opacity:
      typeof rawConfig.opacity === 'number' && Number.isFinite(rawConfig.opacity)
        ? Math.min(1, Math.max(0.3, rawConfig.opacity))
        : currentConfig.opacity,
    showFloatingBall:
      typeof rawConfig.showFloatingBall === 'boolean'
        ? rawConfig.showFloatingBall
        : currentConfig.showFloatingBall,
    floatingBallPosition:
      rawConfig.floatingBallPosition === null ||
      (rawConfig.floatingBallPosition &&
        Number.isFinite(rawConfig.floatingBallPosition.x) &&
        Number.isFinite(rawConfig.floatingBallPosition.y))
        ? rawConfig.floatingBallPosition
        : currentConfig.floatingBallPosition,
    hoverKey:
      typeof rawConfig.hoverKey === 'string' && VALID_HOVER_KEYS.has(rawConfig.hoverKey)
        ? (rawConfig.hoverKey as ExtensionConfig['hoverKey'])
        : currentConfig.hoverKey,
    enableSelectionPopup:
      typeof rawConfig.enableSelectionPopup === 'boolean'
        ? rawConfig.enableSelectionPopup
        : currentConfig.enableSelectionPopup,
    customPrompt:
      typeof rawConfig.customPrompt === 'string'
        ? rawConfig.customPrompt
        : currentConfig.customPrompt,
    glossary,
    siteRules,
    ignoreSelectors,
    enableCache:
      typeof rawConfig.enableCache === 'boolean'
        ? rawConfig.enableCache
        : currentConfig.enableCache,
    enableSpecialRules:
      typeof rawConfig.enableSpecialRules === 'boolean'
        ? rawConfig.enableSpecialRules
        : currentConfig.enableSpecialRules,
    enableInputTranslate:
      typeof rawConfig.enableInputTranslate === 'boolean'
        ? rawConfig.enableInputTranslate
        : currentConfig.enableInputTranslate,
    inputTranslateTargetLang:
      rawConfig.inputTranslateTargetLang === 'auto' ||
      isValidLang(rawConfig.inputTranslateTargetLang)
        ? rawConfig.inputTranslateTargetLang
        : currentConfig.inputTranslateTargetLang,
  };

  return { ok: true, config: merged, warnings };
}

export function parseGlossaryJson(
  rawJson: string,
): { ok: true; entries: GlossaryEntry[] } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      error: `术语表 JSON 无效：${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { glossary?: unknown }).glossary)
      ? (parsed as { glossary: unknown[] }).glossary
      : null;

  if (!list) {
    return { ok: false, error: '请提供术语数组 JSON（含 source 和 target 字段）' };
  }

  const entries: GlossaryEntry[] = [];
  list.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Partial<GlossaryEntry>;
    if (typeof obj.source !== 'string' || !obj.source.trim()) return;
    if (typeof obj.target !== 'string' || !obj.target.trim()) return;
    entries.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id : `term-${Date.now()}-${idx}`,
      source: obj.source.trim(),
      target: obj.target.trim(),
      enabled: obj.enabled !== false,
      ...(typeof obj.note === 'string' && obj.note.trim() ? { note: obj.note.trim() } : {}),
    });
  });

  if (entries.length === 0) {
    return { ok: false, error: '未解析到有效的术语条目' };
  }

  return { ok: true, entries };
}

export function parseCustomHeadersJson(
  raw: string,
): { ok: true; headers?: Record<string, string> } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, headers: undefined };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      ok: false,
      error: `请求头 JSON 格式有误：${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: '自定义请求头必须是 JSON 对象，例如 {"X-Title": "AiChan"}' };
  }
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    const key = k.trim();
    if (!key) continue;
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') {
      return { ok: false, error: `请求头 "${key}" 的值必须是字符串` };
    }
    headers[key] = String(v);
  }
  return {
    ok: true,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'application/json;charset=utf-8',
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
