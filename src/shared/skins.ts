import type { SkinDefinition, SkinId } from './types';

export const DEFAULT_SKIN_ID: SkinId = 'gemini';

function makeCharAssets(id: Exclude<SkinId, 'minimal'>): SkinDefinition['assets'] {
  return {
    avatar: `skins/${id}/avatar.webp`,
    hero: `skins/${id}/hero.webp`,
    moods: {
      idle: `skins/${id}/idle.webp`,
      translating: `skins/${id}/translating.webp`,
      done: `skins/${id}/done.webp`,
      error: `skins/${id}/error.webp`,
    },
  };
}

export const SKINS: Record<SkinId, SkinDefinition> = {
  gemini: {
    id: 'gemini',
    name: 'Gemini 娘 · 星芒紫蓝',
    shortName: 'Gemini',
    character: '10_Gemini娘（四角星猫耳）',
    tagline: '四角星异色瞳猫耳少女 · 星芒紫蓝与流金微光',
    isDark: false,
    palette: {
      bg: '#F7F5FF',
      surface: '#FFFFFF',
      surfaceAlt: '#EFEAFF',
      text: '#1E1B3A',
      textMuted: '#635C87',
      border: '#DCD3FB',
      primary: '#6D4AE8',
      primaryHover: '#5B39D4',
      primaryText: '#FFFFFF',
      accent: '#E0A422',
      badgeBg: '#EAE3FF',
      badgeText: '#4F30B8',
      bubbleBg: '#F4F0FF',
      bubbleBorder: '#C7B8FA',
      shadow: '0 8px 24px rgba(93, 63, 211, 0.14)',
      gradient: 'linear-gradient(135deg, #6366F1 0%, #8B5CF6 62%, #EAB308 100%)',
    },
    assets: makeCharAssets('gemini'),
    attribution: {
      author: 'ZipZipPipe（胖次狐）',
      sourceNote: '非商业二创，角色原设定版权归 ZipZipPipe 所有（space.bilibili.com/4168597），不得商用。',
    },
    matchHints: {
      presetIds: ['gemini-openai', 'gemini-native'],
      urlKeywords: ['generativelanguage.googleapis.com', 'aiplatform.googleapis.com', 'aistudio'],
      modelKeywords: ['gemini', 'gemma', 'learnlm'],
    },
  },

  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek 娘 · 鲸鱼女仆',
    shortName: 'DeepSeek',
    character: '03_DeepSeek娘（鲸鱼娘）',
    tagline: '深海冰蓝女仆少女 · 清透海盐蓝与纯白蕾丝',
    isDark: false,
    palette: {
      bg: '#F1F7FD',
      surface: '#FFFFFF',
      surfaceAlt: '#E4F0FB',
      text: '#12263F',
      textMuted: '#4C6B8A',
      border: '#C6DEF5',
      primary: '#1E6BB8',
      primaryHover: '#165696',
      primaryText: '#FFFFFF',
      accent: '#38BDF8',
      badgeBg: '#DCEEFF',
      badgeText: '#144D87',
      bubbleBg: '#EEF6FE',
      bubbleBorder: '#9EC8EE',
      shadow: '0 8px 24px rgba(30, 107, 184, 0.13)',
      gradient: 'linear-gradient(135deg, #1E5AA8 0%, #2E86DE 58%, #67C6F5 100%)',
    },
    assets: makeCharAssets('deepseek'),
    attribution: {
      author: 'ZipZipPipe（胖次狐）',
      sourceNote: '非商业二创，角色原设定版权归 ZipZipPipe 所有（space.bilibili.com/4168597），不得商用。',
    },
    matchHints: {
      presetIds: ['deepseek'],
      urlKeywords: ['api.deepseek.com', 'deepseek'],
      modelKeywords: ['deepseek'],
    },
  },

  claude: {
    id: 'claude',
    name: 'Claude 娘 · 暖琥珀书卷',
    shortName: 'Claude',
    character: '11_Claude娘（橘发持书）',
    tagline: '温柔知性持书少女 · 暖琥珀橙与羊皮纸奶白',
    isDark: false,
    palette: {
      bg: '#FCF7F1',
      surface: '#FFFFFF',
      surfaceAlt: '#F6ECE0',
      text: '#2F1F16',
      textMuted: '#785A49',
      border: '#E9D3BC',
      primary: '#C85D2A',
      primaryHover: '#AD4D20',
      primaryText: '#FFFFFF',
      accent: '#E09132',
      badgeBg: '#FAE8D7',
      badgeText: '#963F18',
      bubbleBg: '#FBF2E8',
      bubbleBorder: '#E5BD98',
      shadow: '0 8px 24px rgba(200, 93, 42, 0.13)',
      gradient: 'linear-gradient(135deg, #B84C21 0%, #D97736 60%, #EBB156 100%)',
    },
    assets: makeCharAssets('claude'),
    attribution: {
      author: 'ZipZipPipe（胖次狐）',
      sourceNote: '非商业二创，角色原设定版权归 ZipZipPipe 所有（space.bilibili.com/4168597），不得商用。',
    },
    matchHints: {
      presetIds: ['claude-native'],
      urlKeywords: ['api.anthropic.com', 'anthropic'],
      modelKeywords: ['claude', 'sonnet', 'opus', 'haiku'],
    },
  },

  gpt: {
    id: 'gpt',
    name: 'GPT 娘 · 云白银龙',
    shortName: 'GPT',
    character: '02_GPT娘（白龙娘）',
    tagline: '云巅银角白龙少女 · 纯净云白与银青微芒',
    isDark: false,
    palette: {
      bg: '#F4F9FA',
      surface: '#FFFFFF',
      surfaceAlt: '#E7F2F5',
      text: '#1B2D36',
      textMuted: '#58717D',
      border: '#CBE0E6',
      primary: '#16838A',
      primaryHover: '#116B71',
      primaryText: '#FFFFFF',
      accent: '#7A86D6',
      badgeBg: '#E1F2F4',
      badgeText: '#0F5F64',
      bubbleBg: '#EFF7F9',
      bubbleBorder: '#AED3DC',
      shadow: '0 8px 24px rgba(22, 131, 138, 0.12)',
      gradient: 'linear-gradient(135deg, #10A37F 0%, #36A6BA 58%, #98A5E3 100%)',
    },
    assets: makeCharAssets('gpt'),
    attribution: {
      author: 'ZipZipPipe（胖次狐）',
      sourceNote: '非商业二创，角色原设定版权归 ZipZipPipe 所有（space.bilibili.com/4168597），不得商用。',
    },
    matchHints: {
      presetIds: [],
      urlKeywords: ['api.openai.com', 'openai.azure.com'],
      modelKeywords: ['gpt-', 'chatgpt', 'openai/', 'o1-', 'o3-', 'o4-'],
    },
  },

  qwen: {
    id: 'qwen',
    name: 'Qwen 娘 · 青花墨瓷',
    shortName: 'Qwen',
    character: '05_通义千问娘（执扇青瓷）',
    tagline: '执扇青花古韵少女 · 碧玉青黛与墨蓝白瓷',
    isDark: false,
    palette: {
      bg: '#F2F6FA',
      surface: '#FFFFFF',
      surfaceAlt: '#E3ECF6',
      text: '#19223C',
      textMuted: '#515F80',
      border: '#C5D3E8',
      primary: '#2A627E',
      primaryHover: '#204E66',
      primaryText: '#FFFFFF',
      accent: '#5C6BC0',
      badgeBg: '#DDEAF2',
      badgeText: '#1C4B63',
      bubbleBg: '#EDF3F9',
      bubbleBorder: '#A3BED6',
      shadow: '0 8px 24px rgba(42, 98, 126, 0.13)',
      gradient: 'linear-gradient(135deg, #1E6B7B 0%, #3F63A8 58%, #7986CB 100%)',
    },
    assets: makeCharAssets('qwen'),
    attribution: {
      author: 'ZipZipPipe（胖次狐）',
      sourceNote: '非商业二创，角色原设定版权归 ZipZipPipe 所有（space.bilibili.com/4168597），不得商用。',
    },
    matchHints: {
      presetIds: ['qwen'],
      urlKeywords: ['dashscope.aliyuncs.com', 'dashscope-intl.aliyuncs.com', 'qwen'],
      modelKeywords: ['qwen', 'qwq', 'tongyi'],
    },
  },

  kimi: {
    id: 'kimi',
    name: 'Kimi 娘 · 月夜靛岚',
    shortName: 'Kimi',
    character: '06_Kimi娘（月影女仆）',
    tagline: '月下长笛银发少女 · 月夜靛蓝与薰衣草银',
    isDark: false,
    palette: {
      bg: '#F5F5FC',
      surface: '#FFFFFF',
      surfaceAlt: '#E8E9F7',
      text: '#1B1E3D',
      textMuted: '#5B608A',
      border: '#CECFEC',
      primary: '#3B429F',
      primaryHover: '#2F3584',
      primaryText: '#FFFFFF',
      accent: '#8B7EC8',
      badgeBg: '#E4E6FA',
      badgeText: '#2E3480',
      bubbleBg: '#F0F1FB',
      bubbleBorder: '#B4B7E5',
      shadow: '0 8px 24px rgba(59, 66, 159, 0.14)',
      gradient: 'linear-gradient(135deg, #252A63 0%, #4850AE 58%, #9A90D6 100%)',
    },
    assets: makeCharAssets('kimi'),
    attribution: {
      author: 'ZipZipPipe（胖次狐）',
      sourceNote: '非商业二创，角色原设定版权归 ZipZipPipe 所有（space.bilibili.com/4168597），不得商用。',
    },
    matchHints: {
      presetIds: ['kimi'],
      urlKeywords: ['api.moonshot.cn', 'api.moonshot.ai', 'moonshot'],
      modelKeywords: ['kimi', 'moonshot'],
    },
  },

  grok: {
    id: 'grok',
    name: 'Grok 娘 · 绯夜鎏金',
    shortName: 'Grok',
    character: '09_Grok娘（绯夜吸血鬼）',
    tagline: '友善的暗夜吸血鬼 · 绯红深渊与鎏金月冕',
    isDark: true,
    palette: {
      bg: '#141016',
      surface: '#1F1821',
      surfaceAlt: '#2B202C',
      text: '#F7EFE6',
      textMuted: '#BFAEB3',
      border: '#4A313A',
      primary: '#C83B4C',
      primaryHover: '#B02E3F',
      primaryText: '#FFFFFF',
      accent: '#E2B659',
      badgeBg: '#3A1F28',
      badgeText: '#F5C97B',
      bubbleBg: '#231924',
      bubbleBorder: '#6B3D4B',
      shadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
      gradient: 'linear-gradient(135deg, #8F1D2C 0%, #C83B4C 54%, #D9AA4E 100%)',
    },
    assets: makeCharAssets('grok'),
    attribution: {
      author: 'ZipZipPipe（胖次狐）',
      sourceNote: '非商业二创，角色原设定版权归 ZipZipPipe 所有（space.bilibili.com/4168597），不得商用。',
    },
    matchHints: {
      presetIds: ['grok'],
      urlKeywords: ['api.x.ai', 'x.ai'],
      modelKeywords: ['grok'],
    },
  },

  muse: {
    id: 'muse',
    name: 'Muse 娘 · 晴空湛蓝',
    shortName: 'Muse',
    character: '19_Muse娘（Meta AI）',
    tagline: '眼镜兽耳元气少女 · 科技晴空蓝与纯白清爽感',
    isDark: false,
    palette: {
      bg: '#F2F8FF',
      surface: '#FFFFFF',
      surfaceAlt: '#E2F0FF',
      text: '#0F2544',
      textMuted: '#4A6B94',
      border: '#C1DCFB',
      primary: '#0064E0',
      primaryHover: '#0051B8',
      primaryText: '#FFFFFF',
      accent: '#2FA4FF',
      badgeBg: '#DCEBFF',
      badgeText: '#0049A8',
      bubbleBg: '#EDF5FF',
      bubbleBorder: '#97C5FA',
      shadow: '0 8px 24px rgba(0, 100, 224, 0.13)',
      gradient: 'linear-gradient(135deg, #0054C7 0%, #0082FB 58%, #47B5FF 100%)',
    },
    assets: makeCharAssets('muse'),
    attribution: {
      author: 'B站「识知不失智」',
      sourceNote:
        '非商业二创，原图来源作品页标注“欢迎二创”（来源作者栏未标注，许可记录 unknown），不得商用。',
    },
    matchHints: {
      presetIds: [],
      urlKeywords: ['api.llama.com', 'meta.ai'],
      modelKeywords: ['meta-llama', 'llama', 'muse'],
    },
  },

  minimal: {
    id: 'minimal',
    name: '极简纯净模式',
    shortName: '极简',
    character: '无角色立绘',
    tagline: '清爽克制的自适应中性界面，专注沉浸式阅读',
    isDark: false,
    palette: {
      bg: '#F8FAFC',
      surface: '#FFFFFF',
      surfaceAlt: '#F1F5F9',
      text: '#0F172A',
      textMuted: '#64748B',
      border: '#E2E8F0',
      primary: '#334155',
      primaryHover: '#1E293B',
      primaryText: '#FFFFFF',
      accent: '#3B82F6',
      badgeBg: '#E2E8F0',
      badgeText: '#334155',
      bubbleBg: '#F1F5F9',
      bubbleBorder: '#CBD5E1',
      shadow: '0 6px 20px rgba(15, 23, 42, 0.08)',
      gradient: 'linear-gradient(135deg, #334155 0%, #475569 60%, #64748B 100%)',
    },
    assets: {
      avatar: null,
      hero: null,
      moods: {
        idle: null,
        translating: null,
        done: null,
        error: null,
      },
    },
    attribution: {
      author: 'AiChan Web Translator',
      sourceNote: '内置极简配色方案，无外部角色图像资源。',
    },
    matchHints: {
      presetIds: [],
      urlKeywords: [],
      modelKeywords: [],
    },
  },
};

export const SKIN_LIST: SkinDefinition[] = [
  SKINS.gemini,
  SKINS.deepseek,
  SKINS.claude,
  SKINS.gpt,
  SKINS.qwen,
  SKINS.kimi,
  SKINS.grok,
  SKINS.muse,
  SKINS.minimal,
];

const CHARACTER_SKINS: SkinDefinition[] = SKIN_LIST.filter((s) => s.id !== 'minimal');

export function getSkinById(id: SkinId | string | undefined | null): SkinDefinition {
  if (id && id in SKINS) {
    return SKINS[id as SkinId];
  }
  return SKINS[DEFAULT_SKIN_ID];
}

export function resolveActiveSkin(
  config: { manualSkinId: SkinId; followApiSkin: boolean },
  activeProfile?: {
    presetId?: string;
    baseUrl?: string;
    model?: string;
    protocol?: string;
  } | null,
): SkinDefinition {
  const fallback = getSkinById(config.manualSkinId);
  if (!config.followApiSkin || !activeProfile) {
    return fallback;
  }

  const presetId = (activeProfile.presetId ?? '').trim().toLowerCase();
  if (presetId) {
    for (const skin of CHARACTER_SKINS) {
      if (skin.matchHints.presetIds.some((p) => p.toLowerCase() === presetId)) {
        return skin;
      }
    }
  }

  // Prefer model name matching over endpoint URL so multi-model gateways
  // (OpenRouter, SiliconFlow, Groq, Ollama, custom proxies) pick the true model skin.
  const model = (activeProfile.model ?? '').trim().toLowerCase();
  if (model) {
    for (const skin of CHARACTER_SKINS) {
      if (skin.matchHints.modelKeywords.some((kw) => model.includes(kw.toLowerCase()))) {
        return skin;
      }
    }
  }

  const baseUrl = (activeProfile.baseUrl ?? '').trim().toLowerCase();
  if (baseUrl) {
    for (const skin of CHARACTER_SKINS) {
      if (skin.matchHints.urlKeywords.some((kw) => baseUrl.includes(kw.toLowerCase()))) {
        return skin;
      }
    }
  }

  // Protocol fallback for native Gemini / Claude endpoints with custom proxy URLs
  const protocol = (activeProfile.protocol ?? '').trim().toLowerCase();
  if (protocol === 'gemini') return SKINS.gemini;
  if (protocol === 'claude') return SKINS.claude;

  return fallback;
}
