import { sendTabMessage, type ExtensionMessage } from '@/shared/messages';
import { getSkinById } from '@/shared/skins';
import { loadConfig, patchConfig, saveConfig } from '@/shared/storage';
import type { PageCommand, PageTranslationStatus } from '@/shared/types';
import { listProfileModels, testProfileConnection } from './adapters';
import { translationCache } from './cache';
import { lookupSelection, translateBatch } from './engine';
import { requestQueue } from './queue';

export const MENU_TRANSLATE_PAGE = 'aichan-translate-page';
export const MENU_TRANSLATE_SELECTION = 'aichan-translate-selection';

function isRestrictedUrl(url?: string): boolean {
  if (!url) return false;
  return (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('https://chrome.google.com/webstore') ||
    url.startsWith('https://chromewebstore.google.com')
  );
}

export async function updateActionBadge(
  status: PageTranslationStatus,
  fallbackTabId?: number,
): Promise<void> {
  const tabId = status.tabId ?? fallbackTabId;
  if (typeof chrome === 'undefined' || !chrome.action?.setBadgeText) return;

  const skin = getSkinById(status.activeSkinId);
  let text = '';
  let color = skin.palette.primary || '#6D4AE8';

  if (status.state === 'translating') {
    if (status.totalCount > 0) {
      const pct = Math.min(99, Math.round((status.translatedCount / status.totalCount) * 100));
      text = pct > 0 ? `${pct}%` : '...';
    } else {
      text = '...';
    }
  } else if (status.state === 'translated') {
    text = status.errorCount > 0 ? '!' : '译';
    color = status.errorCount > 0 ? '#DC2626' : skin.palette.primary || '#10B981';
  } else if (status.state === 'error') {
    text = '!';
    color = '#DC2626';
  }

  try {
    await chrome.action.setBadgeText({ text, ...(tabId !== undefined ? { tabId } : {}) });
    if (text && chrome.action.setBadgeBackgroundColor) {
      await chrome.action.setBadgeBackgroundColor({
        color,
        ...(tabId !== undefined ? { tabId } : {}),
      });
    }
  } catch {
    // Tab may have closed before badge update finished.
  }
}

async function queryActiveTab(): Promise<chrome.tabs.Tab | null> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query) return null;
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] ?? null;
}

export async function forwardPageCommand(
  command: PageCommand,
  explicitTabId?: number,
): Promise<{ ok: boolean; status?: PageTranslationStatus; error?: string }> {
  let tabId = explicitTabId;
  let tabUrl: string | undefined;

  if (tabId === undefined) {
    const active = await queryActiveTab();
    tabId = active?.id;
    tabUrl = active?.url;
  } else if (typeof chrome !== 'undefined' && chrome.tabs?.get) {
    try {
      const tab = await chrome.tabs.get(tabId);
      tabUrl = tab?.url;
    } catch {
      // Tab lookup may fail if tab was just closed.
    }
  }

  if (tabId === undefined) {
    return { ok: false, error: '未找到当前活动标签页' };
  }
  if (isRestrictedUrl(tabUrl)) {
    return { ok: false, error: '浏览器内置页面不支持翻译脚本' };
  }

  const dispatchOnce = () =>
    sendTabMessage(tabId as number, {
      type: 'PAGE_COMMAND',
      payload: { command, tabId },
    });

  try {
    const res = await dispatchOnce();
    return res ?? { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const missingReceiver = msg.includes('Receiving end does not exist');

    if (
      missingReceiver &&
      typeof chrome !== 'undefined' &&
      chrome.scripting?.executeScript
    ) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ['content.js'],
        });
        const delays = [60, 120, 240];
        let lastErr: unknown = err;
        for (const delay of delays) {
          await new Promise((r) => setTimeout(r, delay));
          try {
            const retryRes = await dispatchOnce();
            return retryRes ?? { ok: true };
          } catch (retryErr) {
            lastErr = retryErr;
          }
        }
        const retryMsg = lastErr instanceof Error ? lastErr.message : String(lastErr);
        return {
          ok: false,
          error: retryMsg.includes('Receiving end does not exist')
            ? '脚本注入后尚未就绪，请稍候或刷新本页重试'
            : retryMsg,
        };
      } catch (injectErr) {
        const injectMsg =
          injectErr instanceof Error ? injectErr.message : String(injectErr);
        return {
          ok: false,
          error: injectMsg.includes('Cannot access')
            ? '当前页面受浏览器安全限制，无法自动注入翻译脚本'
            : '当前页面尚未加载翻译脚本，请刷新后重试',
        };
      }
    }

    return {
      ok: false,
      error: missingReceiver
        ? '当前页面尚未加载翻译脚本，请刷新后重试'
        : msg,
    };
  }
}

async function openOptionsTab(tab?: string): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.runtime) return;
  if (tab?.trim() && chrome.tabs?.create && chrome.runtime.getURL) {
    const encoded = encodeURIComponent(tab.trim());
    await chrome.tabs.create({
      url: chrome.runtime.getURL(`options.html?tab=${encoded}#${encoded}`),
    });
    return;
  }
  if (chrome.runtime.openOptionsPage) {
    await chrome.runtime.openOptionsPage();
  }
}

export async function handleMessage(
  message: ExtensionMessage,
  sender: chrome.runtime.MessageSender,
): Promise<unknown> {
  try {
    switch (message.type) {
      case 'TRANSLATE_BATCH':
        return await translateBatch(message.payload, sender.tab?.id);

      case 'LOOKUP_SELECTION':
        return await lookupSelection(message.payload, sender.tab?.id);

      case 'TEST_CONNECTION': {
        return await testProfileConnection(message.payload.profile);
      }

      case 'LIST_MODELS': {
        return await listProfileModels(message.payload.profile);
      }

      case 'GET_CACHE_STATS': {
        const stats = await translationCache.getStats();
        return { ok: true, stats };
      }

      case 'CLEAR_CACHE': {
        const cleared = await translationCache.clear();
        return { ok: true, cleared };
      }

      case 'GET_CONFIG': {
        const config = await loadConfig();
        return { ok: true, config };
      }

      case 'SAVE_CONFIG': {
        const config =
          'config' in message.payload
            ? await saveConfig(message.payload.config)
            : await patchConfig(message.payload.patch);
        return { ok: true, config };
      }

      case 'SET_ACTIVE_PROFILE': {
        const current = await loadConfig();
        const exists = current.profiles.some((p) => p.id === message.payload.profileId);
        if (!exists) {
          return { ok: false, error: '指定的 API 配置不存在' };
        }
        const config = await patchConfig({ activeProfileId: message.payload.profileId });
        return { ok: true, config };
      }

      case 'PAGE_COMMAND':
        return await forwardPageCommand(message.payload.command, message.payload.tabId);

      case 'PAGE_STATUS_UPDATE':
        await updateActionBadge(message.payload, sender.tab?.id);
        return { ok: true };

      case 'ABORT_TAB': {
        const tabId = message.payload?.tabId ?? sender.tab?.id;
        const aborted = tabId !== undefined ? requestQueue.abortTab(tabId) : 0;
        return { ok: true, aborted };
      }

      case 'OPEN_OPTIONS':
        await openOptionsTab(message.payload?.tab);
        return { ok: true };

      default:
        return { ok: false, error: '未知消息类型' };
    }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: errorMsg };
  }
}

export async function handleCommand(command: string): Promise<void> {
  if (command === 'toggle-translate') {
    await forwardPageCommand({ type: 'toggle' });
  } else if (command === 'cycle-mode') {
    await forwardPageCommand({ type: 'cycle' });
  }
}

export function setupContextMenus(): void {
  if (typeof chrome === 'undefined' || !chrome.contextMenus?.create) return;
  try {
    chrome.contextMenus.removeAll(() => {
      // Clear previous error if any before recreating menus.
      void chrome.runtime?.lastError;
      chrome.contextMenus.create({
        id: MENU_TRANSLATE_PAGE,
        title: 'AI娘翻译本页',
        contexts: ['page', 'frame'],
      });
      chrome.contextMenus.create({
        id: MENU_TRANSLATE_SELECTION,
        title: '划词翻译',
        contexts: ['selection'],
      });
    });
  } catch {
    // Ignore context menu setup failures on restricted environments.
  }
}

export function registerBackgroundListeners(): void {
  if (typeof chrome === 'undefined') return;

  chrome.runtime?.onInstalled?.addListener(() => {
    setupContextMenus();
  });

  chrome.runtime?.onMessage?.addListener((rawMessage, sender, sendResponse) => {
    if (!rawMessage || typeof rawMessage !== 'object' || !('type' in rawMessage)) {
      return false;
    }
    handleMessage(rawMessage as ExtensionMessage, sender)
      .then((response) => sendResponse(response))
      .catch((err) => {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    return true;
  });

  chrome.commands?.onCommand?.addListener((command) => {
    handleCommand(command).catch(() => {});
  });

  chrome.contextMenus?.onClicked?.addListener((info, tab) => {
    const tabId = tab?.id;
    if (info.menuItemId === MENU_TRANSLATE_PAGE) {
      forwardPageCommand({ type: 'toggle' }, tabId).catch(() => {});
    } else if (info.menuItemId === MENU_TRANSLATE_SELECTION) {
      forwardPageCommand({ type: 'translate' }, tabId).catch(() => {});
    }
  });

  chrome.tabs?.onRemoved?.addListener((tabId) => {
    requestQueue.abortTab(tabId);
  });
}
