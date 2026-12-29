import { DEFAULT_CONFIG } from '@/shared/constants';
import { sendMessage } from '@/shared/messages';
import { loadConfig, onConfigChanged, saveConfig } from '@/shared/storage';
import type {
  ApiProfile,
  CacheStats,
  ConnectionTestResult,
  ExtensionConfig,
  ModelListResult,
  PageCommand,
  PageTranslationStatus,
} from '@/shared/types';

const PREVIEW_STORAGE_KEY = 'aichan_preview_config_v1';

let memoryConfig: ExtensionConfig | null = null;
const previewListeners = new Set<
  (newConfig: ExtensionConfig, oldConfig: ExtensionConfig) => void
>();

function cloneConfig(config: ExtensionConfig): ExtensionConfig {
  return JSON.parse(JSON.stringify(config)) as ExtensionConfig;
}

export function hasExtensionStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

export function hasExtensionRuntime(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.sendMessage);
}

export function hasExtensionTabs(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.tabs?.query);
}

export function isRestrictedUrl(url?: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.startsWith('chrome://') ||
    lower.startsWith('chrome-extension://') ||
    lower.startsWith('edge://') ||
    lower.startsWith('about:') ||
    lower.startsWith('devtools://') ||
    lower.startsWith('view-source:') ||
    lower.startsWith('moz-extension://') ||
    lower.includes('chromewebstore.google.com') ||
    lower.includes('chrome.google.com/webstore')
  );
}

function readPreviewConfig(): ExtensionConfig {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ExtensionConfig>;
        return {
          ...cloneConfig(DEFAULT_CONFIG),
          ...parsed,
          profiles:
            Array.isArray(parsed.profiles) && parsed.profiles.length > 0
              ? parsed.profiles
              : cloneConfig(DEFAULT_CONFIG).profiles,
        };
      }
    } catch {
      // Fall back to in-memory config when localStorage is unavailable or corrupted.
    }
  }
  if (!memoryConfig) {
    memoryConfig = cloneConfig(DEFAULT_CONFIG);
  }
  return cloneConfig(memoryConfig);
}

function writePreviewConfig(config: ExtensionConfig): ExtensionConfig {
  const prev = readPreviewConfig();
  const next = cloneConfig(config);
  memoryConfig = next;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota / privacy mode failures in preview mode.
    }
  }
  for (const listener of previewListeners) {
    listener(cloneConfig(next), prev);
  }
  return cloneConfig(next);
}

export async function fetchConfig(): Promise<ExtensionConfig> {
  if (hasExtensionStorage()) {
    return loadConfig();
  }
  return readPreviewConfig();
}

export async function persistConfig(
  config: ExtensionConfig,
): Promise<ExtensionConfig> {
  if (hasExtensionStorage()) {
    return saveConfig(config);
  }
  return writePreviewConfig(config);
}

export async function persistConfigPatch(
  patch: Partial<ExtensionConfig>,
): Promise<ExtensionConfig> {
  const current = await fetchConfig();
  const merged: ExtensionConfig = {
    ...current,
    ...patch,
    profiles: patch.profiles ?? current.profiles,
    glossary: patch.glossary ?? current.glossary,
    siteRules: patch.siteRules ?? current.siteRules,
    ignoreSelectors: patch.ignoreSelectors ?? current.ignoreSelectors,
  };
  return persistConfig(merged);
}

export async function setActiveProfileRemote(
  profileId: string,
): Promise<ExtensionConfig> {
  if (hasExtensionRuntime()) {
    try {
      const res = await sendMessage({
        type: 'SET_ACTIVE_PROFILE',
        payload: { profileId },
      });
      if (res?.ok && res.config) {
        return res.config;
      }
    } catch {
      // Fall through to direct storage update if background worker is asleep or stubbed.
    }
  }
  return persistConfigPatch({ activeProfileId: profileId });
}

export function subscribeConfigChanges(
  listener: (newConfig: ExtensionConfig, oldConfig: ExtensionConfig) => void,
): () => void {
  if (hasExtensionStorage()) {
    return onConfigChanged(listener);
  }
  previewListeners.add(listener);
  const storageHandler = (ev: StorageEvent) => {
    if (ev.key === PREVIEW_STORAGE_KEY) {
      listener(readPreviewConfig(), memoryConfig ?? cloneConfig(DEFAULT_CONFIG));
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', storageHandler);
  }
  return () => {
    previewListeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', storageHandler);
    }
  };
}

export async function queryActiveTab(): Promise<chrome.tabs.Tab | null> {
  if (!hasExtensionTabs()) return null;
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0] ?? null;
  } catch {
    return null;
  }
}

export async function sendPageCommand(
  command: PageCommand,
  tabId?: number,
): Promise<{ ok: boolean; status?: PageTranslationStatus; error?: string }> {
  if (!hasExtensionRuntime()) {
    return { ok: false, error: '当前处于预览模式，请在 Chrome 扩展中操作网页翻译。' };
  }
  try {
    const response = await sendMessage({
      type: 'PAGE_COMMAND',
      payload: { command, ...(tabId !== undefined ? { tabId } : {}) },
    });
    return response ?? { ok: false, error: '未收到后台响应' };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '发送页面指令失败',
    };
  }
}

export async function testProfileConnectionRemote(
  profile: ApiProfile,
): Promise<ConnectionTestResult> {
  if (!hasExtensionRuntime()) {
    return {
      ok: false,
      latencyMs: 0,
      model: profile.model,
      protocol: profile.protocol,
      message: '预览模式无法调用后台测试接口',
      error: '当前处于非扩展预览环境，加载至 Chrome 后可发起真实连接测试。',
    };
  }
  try {
    return await sendMessage({
      type: 'TEST_CONNECTION',
      payload: { profile },
    });
  } catch (err) {
    return {
      ok: false,
      latencyMs: 0,
      model: profile.model,
      protocol: profile.protocol,
      message: '连接测试失败',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function listProfileModelsRemote(
  profile: ApiProfile,
): Promise<ModelListResult> {
  if (!hasExtensionRuntime()) {
    return {
      ok: false,
      models: [],
      protocol: profile.protocol,
      latencyMs: 0,
      error: '当前处于预览模式，加载至 Chrome 后可自动获取模型列表。',
    };
  }
  try {
    return await sendMessage({
      type: 'LIST_MODELS',
      payload: { profile },
    });
  } catch (err) {
    return {
      ok: false,
      models: [],
      protocol: profile.protocol,
      latencyMs: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchCacheStatsRemote(): Promise<{
  ok: boolean;
  stats: CacheStats;
  error?: string;
}> {
  if (!hasExtensionRuntime()) {
    return {
      ok: true,
      stats: { entryCount: 0, approxBytes: 0, hitCount: 0, missCount: 0 },
    };
  }
  try {
    const res = await sendMessage({ type: 'GET_CACHE_STATS' });
    return (
      res ?? {
        ok: false,
        stats: { entryCount: 0, approxBytes: 0, hitCount: 0, missCount: 0 },
        error: '无法读取缓存统计',
      }
    );
  } catch (err) {
    return {
      ok: false,
      stats: { entryCount: 0, approxBytes: 0, hitCount: 0, missCount: 0 },
      error: err instanceof Error ? err.message : '读取缓存统计失败',
    };
  }
}

export async function clearCacheRemote(): Promise<{
  ok: boolean;
  cleared?: number;
  error?: string;
}> {
  if (!hasExtensionRuntime()) {
    return { ok: true, cleared: 0 };
  }
  try {
    const res = await sendMessage({ type: 'CLEAR_CACHE' });
    return res ?? { ok: false, error: '清空缓存失败' };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '清空缓存失败',
    };
  }
}

export function openOptionsPage(tab?: string): void {
  const hash = tab ? `#${tab.replace(/^#/, '')}` : '';
  if (
    typeof chrome !== 'undefined' &&
    chrome.runtime?.getURL &&
    chrome.tabs?.create
  ) {
    const url = `${chrome.runtime.getURL('options.html')}${hash}`;
    void chrome.tabs.create({ url });
    return;
  }
  if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
    void chrome.runtime.openOptionsPage();
    return;
  }
  if (typeof window !== 'undefined') {
    window.open(`./options.html${hash}`, '_blank', 'noopener,noreferrer');
  }
}

export function openShortcutsPage(): boolean {
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
    return true;
  }
  return false;
}
