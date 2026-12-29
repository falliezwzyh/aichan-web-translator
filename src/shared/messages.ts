import type {
  ApiProfile,
  CacheStats,
  ConnectionTestResult,
  ExtensionConfig,
  ModelListResult,
  PageCommand,
  PageTranslationStatus,
  SelectionLookupRequest,
  SelectionLookupResponse,
  TranslationBatchRequest,
  TranslationBatchResponse,
} from './types';

export type ExtensionMessage =
  | { type: 'TRANSLATE_BATCH'; payload: TranslationBatchRequest }
  | { type: 'LOOKUP_SELECTION'; payload: SelectionLookupRequest }
  | { type: 'TEST_CONNECTION'; payload: { profile: ApiProfile } }
  | { type: 'LIST_MODELS'; payload: { profile: ApiProfile } }
  | { type: 'GET_CACHE_STATS' }
  | { type: 'CLEAR_CACHE' }
  | { type: 'GET_CONFIG' }
  | {
      type: 'SAVE_CONFIG';
      payload: { config: ExtensionConfig } | { patch: Partial<ExtensionConfig> };
    }
  | { type: 'SET_ACTIVE_PROFILE'; payload: { profileId: string } }
  | { type: 'PAGE_COMMAND'; payload: { command: PageCommand; tabId?: number } }
  | { type: 'PAGE_STATUS_UPDATE'; payload: PageTranslationStatus }
  | { type: 'ABORT_TAB'; payload: { tabId?: number } }
  | { type: 'OPEN_OPTIONS'; payload?: { tab?: string } };

export interface ExtensionMessageResponseMap {
  TRANSLATE_BATCH: TranslationBatchResponse;
  LOOKUP_SELECTION: SelectionLookupResponse;
  TEST_CONNECTION: ConnectionTestResult;
  LIST_MODELS: ModelListResult;
  GET_CACHE_STATS: { ok: boolean; stats: CacheStats; error?: string };
  CLEAR_CACHE: { ok: boolean; cleared?: number; error?: string };
  GET_CONFIG: { ok: boolean; config: ExtensionConfig; error?: string };
  SAVE_CONFIG: { ok: boolean; config?: ExtensionConfig; error?: string };
  SET_ACTIVE_PROFILE: { ok: boolean; config?: ExtensionConfig; error?: string };
  PAGE_COMMAND: { ok: boolean; status?: PageTranslationStatus; error?: string };
  PAGE_STATUS_UPDATE: { ok: boolean };
  ABORT_TAB: { ok: boolean; aborted?: number };
  OPEN_OPTIONS: { ok: boolean };
}

export type MessageOfType<T extends ExtensionMessage['type']> = Extract<
  ExtensionMessage,
  { type: T }
>;

export type ResponseOfType<T extends ExtensionMessage['type']> =
  ExtensionMessageResponseMap[T];

export function sendMessage<T extends ExtensionMessage['type']>(
  message: MessageOfType<T>,
): Promise<ResponseOfType<T>> {
  return new Promise<ResponseOfType<T>>((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      reject(new Error('chrome.runtime.sendMessage is unavailable'));
      return;
    }
    chrome.runtime.sendMessage(message, (response: ResponseOfType<T>) => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message || 'Unknown runtime messaging error'));
        return;
      }
      resolve(response);
    });
  });
}

export function sendTabMessage<T extends ExtensionMessage['type']>(
  tabId: number,
  message: MessageOfType<T>,
): Promise<ResponseOfType<T>> {
  return new Promise<ResponseOfType<T>>((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.tabs?.sendMessage) {
      reject(new Error('chrome.tabs.sendMessage is unavailable'));
      return;
    }
    chrome.tabs.sendMessage(tabId, message, (response: ResponseOfType<T>) => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message || 'Unknown tab messaging error'));
        return;
      }
      resolve(response);
    });
  });
}
