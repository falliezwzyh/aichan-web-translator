import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Database,
  Download,
  HeartHandshake,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { SectionCard, ToggleSwitch } from '@/components/Primitives';
import { clearCacheRemote, fetchCacheStatsRemote } from '@/components/storageClient';
import { SKIN_LIST } from '@/shared/skins';
import type { CacheStats, ExtensionConfig } from '@/shared/types';
import {
  downloadTextFile,
  exportConfigJson,
  formatBytes,
  parseImportedConfig,
} from '../configBackup';

export interface DataTabProps {
  config: ExtensionConfig;
  onSaveConfig: (next: ExtensionConfig, toastMsg?: string) => Promise<void>;
  onSavePatch: (patch: Partial<ExtensionConfig>, toastMsg?: string) => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

export function DataTab({
  config,
  onSaveConfig,
  onSavePatch,
  onNotify,
}: DataTabProps) {
  const [stats, setStats] = useState<CacheStats>({
    entryCount: 0,
    approxBytes: 0,
    hitCount: 0,
    missCount: 0,
  });
  const [loadingStats, setLoadingStats] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [redactApiKeys, setRedactApiKeys] = useState(true);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const loadStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const res = await fetchCacheStatsRemote();
      if (res.ok) {
        setStats(res.stats);
      } else if (res.error) {
        onNotify(res.error, 'error');
      }
    } finally {
      setLoadingStats(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const handleClearCache = async () => {
    setClearing(true);
    try {
      const res = await clearCacheRemote();
      if (res.ok) {
        onNotify(
          `已清空翻译缓存${typeof res.cleared === 'number' ? `（${res.cleared} 条）` : ''}`,
          'success',
        );
        await loadStats();
      } else {
        onNotify(res.error || '清空缓存失败', 'error');
      }
    } finally {
      setClearing(false);
    }
  };

  const handleExportConfig = () => {
    const json = exportConfigJson(config, redactApiKeys);
    const suffix = redactApiKeys ? 'safe' : 'full';
    downloadTextFile(`aichan-translate-config-${suffix}.json`, json);
    onNotify(
      redactApiKeys
        ? '已导出脱敏配置 JSON（已排除 API Key）'
        : '已导出完整配置 JSON（请妥善保管密钥）',
      'success',
    );
  };

  const handleImportConfig = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const raw = await file.text();
    const parsed = parseImportedConfig(raw, config);
    if (!parsed.ok) {
      onNotify(parsed.error, 'error');
      return;
    }
    await onSaveConfig(
      parsed.config,
      parsed.warnings.length > 0
        ? `导入成功：${parsed.warnings.join('；')}`
        : '已导入并应用配置备份',
    );
  };

  const hits = stats.hitCount ?? 0;
  const misses = stats.missCount ?? 0;
  const totalLookups = hits + misses;
  const hitRate = totalLookups > 0 ? `${((hits / totalLookups) * 100).toFixed(1)}%` : '—';

  // Group character attributions cleanly directly from SKINS metadata
  const groupedCredits = SKIN_LIST.filter((s) => s.id !== 'minimal').reduce<
    { author: string; sourceNote: string; names: string[] }[]
  >((acc, skin) => {
    const existing = acc.find(
      (item) =>
        item.author === skin.attribution.author &&
        item.sourceNote === skin.attribution.sourceNote,
    );
    if (existing) {
      existing.names.push(skin.shortName);
    } else {
      acc.push({
        author: skin.attribution.author,
        sourceNote: skin.attribution.sourceNote,
        names: [skin.shortName],
      });
    }
    return acc;
  }, []);

  return (
    <div className="ac-tab-stack">
      {/* Cache Section */}
      <SectionCard
        title="本地翻译缓存"
        description="使用 IndexedDB + 内存 LRU 双层缓存，重复访问同一页面秒开且不消耗 Token。"
        icon={<Database size={16} />}
        action={
          <ToggleSwitch
            checked={config.enableCache}
            ariaLabel="启用本地翻译缓存"
            onChange={(checked) =>
              void onSavePatch(
                { enableCache: checked },
                checked ? '已启用本地翻译缓存' : '已暂停使用翻译缓存',
              )
            }
          />
        }
      >
        <div className="ac-stats-grid">
          <div className="ac-stat-card">
            <span className="ac-stat-label">缓存条目</span>
            <strong className="ac-stat-value">
              {stats.entryCount.toLocaleString()}
            </strong>
          </div>
          <div className="ac-stat-card">
            <span className="ac-stat-label">估算占用</span>
            <strong className="ac-stat-value">{formatBytes(stats.approxBytes)}</strong>
          </div>
          <div className="ac-stat-card">
            <span className="ac-stat-label">命中次数</span>
            <strong className="ac-stat-value">{hits.toLocaleString()}</strong>
          </div>
          <div className="ac-stat-card">
            <span className="ac-stat-label">命中率</span>
            <strong className="ac-stat-value">{hitRate}</strong>
          </div>
        </div>

        <div className="ac-inline-actions" style={{ marginTop: 14 }}>
          <button
            type="button"
            className="ac-btn ac-btn-secondary"
            disabled={loadingStats}
            onClick={() => void loadStats()}
          >
            {loadingStats ? (
              <Loader2 size={14} className="ac-spin" />
            ) : (
              <RefreshCw size={14} />
            )}
            刷新统计
          </button>
          <button
            type="button"
            className="ac-btn ac-btn-danger"
            disabled={clearing}
            onClick={() => void handleClearCache()}
          >
            {clearing ? (
              <Loader2 size={14} className="ac-spin" />
            ) : (
              <Trash2 size={14} />
            )}
            清空翻译缓存
          </button>
        </div>
      </SectionCard>

      {/* Config Backup */}
      <SectionCard
        title="配置备份与迁移"
        description="导出当前全部设置（API Profile、术语表、站点规则、皮肤偏好等）或从 JSON 恢复。"
        icon={<Download size={16} />}
      >
        <label className="ac-checkbox-row">
          <input
            type="checkbox"
            checked={redactApiKeys}
            onChange={(e) => setRedactApiKeys(e.target.checked)}
          />
          <span>
            <strong>脱敏排除 API Key（推荐默认开启）</strong>
            <span className="ac-hint" style={{ display: 'block' }}>
              导出时自动清空 apiKey 及敏感请求头，便于安全分享；重新导入时将自动保留本地同名 Profile 的现有密钥。
            </span>
          </span>
        </label>

        <div className="ac-inline-actions" style={{ marginTop: 14 }}>
          <button
            type="button"
            className="ac-btn ac-btn-primary"
            onClick={handleExportConfig}
          >
            <Download size={15} />
            导出配置 JSON
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportConfig(e)}
          />
          <button
            type="button"
            className="ac-btn ac-btn-secondary"
            onClick={() => importInputRef.current?.click()}
          >
            <Upload size={15} />
            导入配置 JSON
          </button>
        </div>
      </SectionCard>

      {/* Attributions */}
      <SectionCard
        title="版权与致谢（非商业二创）"
        description="本扩展为开源/非商业二次创作工具，仅用于个人学习与阅读辅助，严禁商业用途。"
        icon={<HeartHandshake size={16} />}
      >
        <div className="ac-credits-list">
          {groupedCredits.map((group) => (
            <div key={group.author} className="ac-credit-card">
              <div className="ac-credit-head">
                <strong>{group.author}</strong>
                <div className="ac-credit-tags">
                  {group.names.map((name) => (
                    <span key={name} className="ac-chip">
                      {name}
                    </span>
                  ))}
                </div>
              </div>
              <p className="ac-credit-note">{group.sourceNote}</p>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
