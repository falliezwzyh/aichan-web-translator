import type { CacheStats, LanguageCode } from '@/shared/types';
import { hashString } from './glossary';

export const CACHE_DB_NAME = 'aichan_translate_cache';
export const CACHE_STORE_NAME = 'entries';
export const CACHE_DB_VERSION = 1;
export const DEFAULT_MEMORY_LIMIT = 2000;
export const DEFAULT_PERSISTED_LIMIT = 10_000;

export interface CacheKeyParts {
  text: string;
  targetLang: LanguageCode;
  profileId: string;
  model: string;
  glossaryHash: string;
  promptHash: string;
}

export interface CacheRecord {
  key: string;
  value: string;
  bytes: number;
  updatedAt: number;
}

export interface TranslationCacheOptions {
  memoryLimit?: number;
  persistedLimit?: number;
  disableIndexedDB?: boolean;
}

function estimateBytes(key: string, value: string): number {
  return (key.length + value.length) * 2;
}

/**
 * Computes a deterministic collision-resistant cache key digest from all
 * translation parameters that can alter output.
 */
export function buildCacheKey(parts: CacheKeyParts): string {
  const payload = JSON.stringify([
    parts.targetLang,
    parts.profileId,
    parts.model.trim(),
    parts.glossaryHash,
    parts.promptHash,
    parts.text,
  ]);
  // Combine two hashes of forward and length-salted payload to minimize collision risk.
  const hA = hashString(payload);
  const hB = hashString(`${payload.length}:${payload.split('').reverse().join('')}`);
  return `t_${hA}${hB}`;
}

export class TranslationCache {
  private readonly memory = new Map<string, CacheRecord>();
  private readonly memoryLimit: number;
  private readonly persistedLimit: number;
  private readonly disableIndexedDB: boolean;
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private dbFailed = false;
  private hitCount = 0;
  private missCount = 0;
  private memoryBytes = 0;

  constructor(options: TranslationCacheOptions = {}) {
    this.memoryLimit = Math.max(1, options.memoryLimit ?? DEFAULT_MEMORY_LIMIT);
    this.persistedLimit = Math.max(this.memoryLimit, options.persistedLimit ?? DEFAULT_PERSISTED_LIMIT);
    this.disableIndexedDB = options.disableIndexedDB ?? false;
  }

  private async openDb(): Promise<IDBDatabase | null> {
    if (this.disableIndexedDB || this.dbFailed) return null;
    if (typeof indexedDB === 'undefined' || !indexedDB?.open) {
      this.dbFailed = true;
      return null;
    }
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(CACHE_STORE_NAME)) {
            const store = db.createObjectStore(CACHE_STORE_NAME, { keyPath: 'key' });
            store.createIndex('updatedAt', 'updatedAt', { unique: false });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
          this.dbFailed = true;
          resolve(null);
        };
        request.onblocked = () => {
          resolve(null);
        };
      } catch {
        this.dbFailed = true;
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  private touchMemory(record: CacheRecord): void {
    const existing = this.memory.get(record.key);
    if (existing) {
      this.memoryBytes -= existing.bytes;
      this.memory.delete(record.key);
    }
    this.memory.set(record.key, record);
    this.memoryBytes += record.bytes;

    while (this.memory.size > this.memoryLimit) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.memory.get(oldestKey);
      if (oldest) this.memoryBytes -= oldest.bytes;
      this.memory.delete(oldestKey);
    }
  }

  async getMany(keys: string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    if (keys.length === 0) return result;

    const missingKeys: string[] = [];
    const now = Date.now();

    for (const key of keys) {
      const cached = this.memory.get(key);
      if (cached) {
        this.touchMemory({ ...cached, updatedAt: now });
        result.set(key, cached.value);
        this.hitCount += 1;
      } else {
        missingKeys.push(key);
      }
    }

    if (missingKeys.length === 0) {
      return result;
    }

    const db = await this.openDb();
    if (!db) {
      this.missCount += missingKeys.length;
      return result;
    }

    try {
      const found = await new Promise<CacheRecord[]>((resolve) => {
        const tx = db.transaction(CACHE_STORE_NAME, 'readonly');
        const store = tx.objectStore(CACHE_STORE_NAME);
        const records: CacheRecord[] = [];
        let pending = missingKeys.length;

        for (const key of missingKeys) {
          const req = store.get(key);
          req.onsuccess = () => {
            const val = req.result as CacheRecord | undefined;
            if (val && typeof val.value === 'string') {
              records.push(val);
            }
            pending -= 1;
            if (pending === 0) resolve(records);
          };
          req.onerror = () => {
            pending -= 1;
            if (pending === 0) resolve(records);
          };
        }

        tx.onerror = () => resolve(records);
      });

      const foundKeys = new Set<string>();
      for (const rec of found) {
        foundKeys.add(rec.key);
        this.touchMemory({
          key: rec.key,
          value: rec.value,
          bytes: rec.bytes || estimateBytes(rec.key, rec.value),
          updatedAt: now,
        });
        result.set(rec.key, rec.value);
        this.hitCount += 1;
      }
      this.missCount += Math.max(0, missingKeys.length - foundKeys.size);
    } catch {
      this.missCount += missingKeys.length;
    }

    return result;
  }

  async setMany(entries: Array<{ key: string; value: string }>): Promise<void> {
    if (entries.length === 0) return;
    const now = Date.now();
    const records: CacheRecord[] = [];

    for (const entry of entries) {
      if (!entry.key || !entry.value) continue;
      const record: CacheRecord = {
        key: entry.key,
        value: entry.value,
        bytes: estimateBytes(entry.key, entry.value),
        updatedAt: now,
      };
      this.touchMemory(record);
      records.push(record);
    }

    if (records.length === 0) return;

    const db = await this.openDb();
    if (!db) return;

    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(CACHE_STORE_NAME);
        for (const rec of records) {
          store.put(rec);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
      void this.trimPersisted(db);
    } catch {
      // Ignore persistence failures; in-memory LRU remains intact.
    }
  }

  private async trimPersisted(db: IDBDatabase): Promise<void> {
    try {
      const count = await new Promise<number>((resolve) => {
        const tx = db.transaction(CACHE_STORE_NAME, 'readonly');
        const req = tx.objectStore(CACHE_STORE_NAME).count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(0);
      });
      const overflow = count - this.persistedLimit;
      if (overflow <= 0) return;

      await new Promise<void>((resolve) => {
        const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
        const index = tx.objectStore(CACHE_STORE_NAME).index('updatedAt');
        let deleted = 0;
        const cursorReq = index.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor || deleted >= overflow) return;
          cursor.delete();
          deleted += 1;
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Best-effort trim only.
    }
  }

  async getStats(): Promise<CacheStats> {
    const db = await this.openDb();
    if (!db) {
      return {
        entryCount: this.memory.size,
        approxBytes: Math.max(0, this.memoryBytes),
        hitCount: this.hitCount,
        missCount: this.missCount,
      };
    }

    try {
      const stats = await new Promise<{ entryCount: number; approxBytes: number }>((resolve) => {
        const tx = db.transaction(CACHE_STORE_NAME, 'readonly');
        const store = tx.objectStore(CACHE_STORE_NAME);
        let entryCount = 0;
        let approxBytes = 0;
        const cursorReq = store.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) {
            resolve({ entryCount, approxBytes });
            return;
          }
          const rec = cursor.value as CacheRecord;
          entryCount += 1;
          approxBytes +=
            typeof rec.bytes === 'number' && Number.isFinite(rec.bytes)
              ? rec.bytes
              : estimateBytes(rec.key ?? '', rec.value ?? '');
          cursor.continue();
        };
        cursorReq.onerror = () =>
          resolve({
            entryCount: this.memory.size,
            approxBytes: Math.max(0, this.memoryBytes),
          });
      });

      return {
        entryCount: Math.max(stats.entryCount, this.memory.size),
        approxBytes: Math.max(stats.approxBytes, Math.max(0, this.memoryBytes)),
        hitCount: this.hitCount,
        missCount: this.missCount,
      };
    } catch {
      return {
        entryCount: this.memory.size,
        approxBytes: Math.max(0, this.memoryBytes),
        hitCount: this.hitCount,
        missCount: this.missCount,
      };
    }
  }

  async clear(): Promise<number> {
    const previousMemoryCount = this.memory.size;
    let persistedCount = 0;

    const db = await this.openDb();
    if (db) {
      try {
        persistedCount = await new Promise<number>((resolve) => {
          const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
          const store = tx.objectStore(CACHE_STORE_NAME);
          let count = 0;
          const countReq = store.count();
          countReq.onsuccess = () => {
            count = countReq.result;
          };
          store.clear();
          tx.oncomplete = () => resolve(count);
          tx.onerror = () => resolve(0);
        });
      } catch {
        // Ignore IDB clear failure.
      }
    }

    this.memory.clear();
    this.memoryBytes = 0;
    this.hitCount = 0;
    this.missCount = 0;
    return Math.max(previousMemoryCount, persistedCount);
  }
}

export const translationCache = new TranslationCache();
