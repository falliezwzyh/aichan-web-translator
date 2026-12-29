export type SkinId =
  | 'gemini'
  | 'deepseek'
  | 'claude'
  | 'gpt'
  | 'qwen'
  | 'kimi'
  | 'grok'
  | 'muse'
  | 'minimal';

export type SkinMood = 'idle' | 'translating' | 'done' | 'error';

export type ApiProtocol = 'openai' | 'gemini' | 'claude';

export type ApiPresetId =
  | 'deepseek'
  | 'siliconflow'
  | 'openrouter'
  | 'groq'
  | 'gemini-openai'
  | 'gemini-native'
  | 'claude-native'
  | 'ollama'
  | 'qwen'
  | 'kimi'
  | 'grok'
  | 'custom';

export interface ApiPreset {
  id: ApiPresetId;
  name: string;
  protocol: ApiProtocol;
  baseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  apiKeyPlaceholder: string;
  requiresApiKey: boolean;
  description: string;
  docsUrl?: string;
  skinHint?: SkinId;
}

export interface ApiProfile {
  id: string;
  name: string;
  presetId: ApiPresetId;
  protocol: ApiProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxConcurrency: number;
  batchSize: number;
  maxBatchChars: number;
  customHeaders?: Record<string, string>;
}

export type TranslationMode = 'bilingual' | 'replace' | 'original';

export type TranslationStyle = 'soft' | 'border' | 'dashed' | 'blur' | 'plain';

export type HoverKey = 'alt' | 'shift' | 'ctrl' | 'none';

export type LanguageCode =
  | 'zh-CN'
  | 'zh-TW'
  | 'en'
  | 'ja'
  | 'ko'
  | 'fr'
  | 'de'
  | 'es'
  | 'ru'
  | 'pt'
  | 'it'
  | 'ar';

export interface LanguageOption {
  code: LanguageCode;
  name: string;
  nativeName: string;
  shortLabel: string;
  dir?: 'ltr' | 'rtl';
}

export interface GlossaryEntry {
  id: string;
  source: string;
  target: string;
  enabled: boolean;
  note?: string;
}

export type SiteRuleAction = 'auto' | 'disable' | 'normal';

export interface SiteRule {
  pattern: string;
  action: SiteRuleAction;
}

export interface SpecialSiteRule {
  id: string;
  name: string;
  hostnames?: string[];
  hostnamePatterns?: string[]; // regex strings tested against hostname
  urlRegex?: string; // regex string tested against origin+pathname
  selectors?: string[]; // exact readable elements to extract
  containerSelectors?: string[]; // primary reading containers to scope extraction
  noTranslateSelectors?: string[]; // extra selectors to skip on this site
  includeUiElements?: boolean; // extract standalone buttons/links/metric labels safely
  detectLanguagePerBlock?: boolean; // skip blocks already in target language
  description?: string;
}

export interface FloatingBallPosition {
  x: number;
  y: number;
}

export interface ExtensionConfig {
  activeProfileId: string;
  profiles: ApiProfile[];
  manualSkinId: SkinId;
  followApiSkin: boolean;
  defaultTargetLang: LanguageCode;
  reverseTargetLang: LanguageCode;
  translationMode: TranslationMode;
  translationStyle: TranslationStyle;
  fontScale: number;
  opacity: number;
  showFloatingBall: boolean;
  floatingBallPosition: FloatingBallPosition | null;
  hoverKey: HoverKey;
  enableSelectionPopup: boolean;
  customPrompt: string;
  glossary: GlossaryEntry[];
  siteRules: SiteRule[];
  ignoreSelectors: string[];
  enableCache: boolean;
  enableSpecialRules: boolean;
  enableInputTranslate: boolean;
  inputTranslateTargetLang: LanguageCode | 'auto';
}

export interface TranslationItem {
  id: string;
  text: string;
  context?: string;
}

export interface TranslatedItem {
  id: string;
  text: string;
  fromCache?: boolean;
}

export interface TokenUsage {
  prompt?: number;
  completion?: number;
  total?: number;
}

export interface TranslationBatchRequest {
  items: TranslationItem[];
  targetLang: LanguageCode;
  sourceLang?: LanguageCode | 'auto';
  profileId?: string;
  pageUrl?: string;
  pageTitle?: string;
  bypassCache?: boolean;
  tabId?: number;
}

export interface TranslationBatchResponse {
  ok: boolean;
  items: TranslatedItem[];
  error?: string;
  errorCode?: string;
  model?: string;
  profileId?: string;
  cachedCount?: number;
  tokenUsage?: TokenUsage;
  latencyMs?: number;
}

export interface SelectionLookupRequest {
  text: string;
  context?: string;
  targetLang: LanguageCode;
  profileId?: string;
  pageUrl?: string;
}

export interface SelectionLookupExample {
  source: string;
  target: string;
}

export interface SelectionLookupResult {
  translation: string;
  phonetic?: string;
  partOfSpeech?: string;
  explanation?: string;
  examples?: SelectionLookupExample[];
  detectedLang?: LanguageCode | 'unknown';
}

export interface SelectionLookupResponse {
  ok: boolean;
  result?: SelectionLookupResult;
  error?: string;
  latencyMs?: number;
  model?: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  model: string;
  protocol: ApiProtocol;
  message: string;
  sampleOutput?: string;
  error?: string;
}

export interface ModelListResult {
  ok: boolean;
  models: string[];
  protocol: ApiProtocol;
  latencyMs: number;
  error?: string;
}

export interface CacheStats {
  entryCount: number;
  approxBytes: number;
  hitCount?: number;
  missCount?: number;
}

export type PageTranslationState =
  | 'idle'
  | 'translating'
  | 'translated'
  | 'error'
  | 'disabled';

export interface PageTranslationStatus {
  tabId?: number;
  url: string;
  state: PageTranslationState;
  mode: TranslationMode;
  targetLang: LanguageCode;
  translatedCount: number;
  totalCount: number;
  pendingCount: number;
  errorCount: number;
  lastError?: string;
  activeSkinId?: SkinId;
  mood: SkinMood;
}

export type PageCommand =
  | { type: 'toggle' }
  | { type: 'cycle' }
  | { type: 'translate'; targetLang?: LanguageCode }
  | { type: 'restore' }
  | { type: 'set-mode'; mode: TranslationMode }
  | { type: 'set-lang'; targetLang: LanguageCode }
  | { type: 'get-status' };

export interface SkinPalette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  border: string;
  primary: string;
  primaryHover: string;
  primaryText: string;
  accent: string;
  badgeBg: string;
  badgeText: string;
  bubbleBg: string;
  bubbleBorder: string;
  shadow: string;
  gradient: string;
}

export interface SkinAssets {
  avatar: string | null;
  hero: string | null;
  moods: Record<SkinMood, string | null>;
}

export interface SkinAttribution {
  author: string;
  sourceNote: string;
}

export interface SkinMatchHints {
  presetIds: (ApiPresetId | string)[];
  urlKeywords: string[];
  modelKeywords: string[];
}

export interface SkinDefinition {
  id: SkinId;
  name: string;
  shortName: string;
  character: string;
  tagline: string;
  isDark: boolean;
  palette: SkinPalette;
  assets: SkinAssets;
  attribution: SkinAttribution;
  matchHints: SkinMatchHints;
}
