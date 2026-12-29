import { getSkinById, resolveActiveSkin } from '@/shared/skins';
import type {
  ApiProfile,
  ExtensionConfig,
  SkinDefinition,
  SkinMood,
  TranslationMode,
  TranslationStyle,
} from '@/shared/types';

export const CSS_VAR_KEYS = [
  '--ac-bg',
  '--ac-surface',
  '--ac-surface-alt',
  '--ac-text',
  '--ac-text-muted',
  '--ac-border',
  '--ac-primary',
  '--ac-primary-hover',
  '--ac-primary-text',
  '--ac-accent',
  '--ac-badge-bg',
  '--ac-badge-text',
  '--ac-bubble-bg',
  '--ac-bubble-border',
  '--ac-shadow',
  '--ac-gradient',
] as const;

export type ThemeCssVarKey = (typeof CSS_VAR_KEYS)[number];

export function skinToCssVariables(
  skin: SkinDefinition,
): Record<ThemeCssVarKey, string> {
  const { palette } = skin;
  return {
    '--ac-bg': palette.bg,
    '--ac-surface': palette.surface,
    '--ac-surface-alt': palette.surfaceAlt,
    '--ac-text': palette.text,
    '--ac-text-muted': palette.textMuted,
    '--ac-border': palette.border,
    '--ac-primary': palette.primary,
    '--ac-primary-hover': palette.primaryHover,
    '--ac-primary-text': palette.primaryText,
    '--ac-accent': palette.accent,
    '--ac-badge-bg': palette.badgeBg,
    '--ac-badge-text': palette.badgeText,
    '--ac-bubble-bg': palette.bubbleBg,
    '--ac-bubble-border': palette.bubbleBorder,
    '--ac-shadow': palette.shadow,
    '--ac-gradient': palette.gradient,
  };
}

/**
 * Resolves a relative asset path (e.g. "skins/gemini/avatar.webp") for both
 * MV3 extension runtime and standalone Vite dev / preview / Playwright contexts.
 */
export function resolveAssetUrl(
  relativePath: string | null | undefined,
): string | null {
  if (!relativePath) return null;
  const normalized = relativePath.replace(/^\/+/, '');
  if (!normalized) return null;

  if (
    typeof chrome !== 'undefined' &&
    chrome.runtime &&
    typeof chrome.runtime.getURL === 'function'
  ) {
    return chrome.runtime.getURL(normalized);
  }
  return `./${normalized}`;
}

export function getActiveProfile(config: ExtensionConfig): ApiProfile | undefined {
  return (
    config.profiles.find((p) => p.id === config.activeProfileId) ??
    config.profiles[0]
  );
}

export function getSkinForConfig(config: ExtensionConfig): SkinDefinition {
  const activeProfile = getActiveProfile(config);
  return resolveActiveSkin(
    {
      manualSkinId: config.manualSkinId,
      followApiSkin: config.followApiSkin,
    },
    activeProfile ?? null,
  );
}

export function getSkinForProfile(
  profile: ApiProfile,
  fallbackSkinId: ExtensionConfig['manualSkinId'] = 'minimal',
): SkinDefinition {
  return resolveActiveSkin(
    {
      manualSkinId: fallbackSkinId,
      followApiSkin: true,
    },
    profile,
  );
}

export function getSkinMoodLabel(mood: SkinMood): string {
  switch (mood) {
    case 'idle':
      return '待机';
    case 'translating':
      return '翻译中';
    case 'done':
      return '完成';
    case 'error':
      return '异常';
  }
}

export function getSkinByIdSafe(id: string | undefined | null): SkinDefinition {
  return getSkinById(id);
}

export const MOOD_ORDER: SkinMood[] = ['idle', 'translating', 'done', 'error'];

export const TRANSLATION_MODE_OPTIONS: {
  value: TranslationMode;
  label: string;
  hint: string;
}[] = [
  { value: 'bilingual', label: '双语对照', hint: '保留原文并附带译文' },
  { value: 'replace', label: '仅译文', hint: '直接替换为目标语言' },
  { value: 'original', label: '原文', hint: '恢复并显示原始网页' },
];

export const TRANSLATION_STYLE_OPTIONS: {
  value: TranslationStyle;
  label: string;
  shortLabel: string;
  description: string;
}[] = [
  {
    value: 'soft',
    label: '柔和弱化',
    shortLabel: '柔和',
    description: '轻柔背景与适中对比，适合长文阅读',
  },
  {
    value: 'border',
    label: '主题竖线',
    shortLabel: '竖线',
    description: '左侧强调色竖条，层级清晰利落',
  },
  {
    value: 'dashed',
    label: '虚线下划线',
    shortLabel: '虚线',
    description: '轻盈虚线标注译文段落，不干扰版式',
  },
  {
    value: 'blur',
    label: '模糊揭晓',
    shortLabel: '模糊',
    description: '默认柔焦隐藏，悬停即可查看译文',
  },
  {
    value: 'plain',
    label: '纯净无框',
    shortLabel: '纯净',
    description: '无额外背景与边框，最接近原站排版',
  },
];
