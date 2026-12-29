import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Languages,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { SkinPill, ToastMessage, type ToastState } from '@/components/Primitives';
import { ThemeProvider } from '@/components/ThemeProvider';
import {
  fetchConfig,
  persistConfig,
  persistConfigPatch,
  subscribeConfigChanges,
} from '@/components/storageClient';
import {
  getActiveProfile,
  getSkinForConfig,
  resolveAssetUrl,
} from '@/components/theme';
import { DEFAULT_CONFIG } from '@/shared/constants';
import type { ExtensionConfig } from '@/shared/types';
import { ApiTab } from './components/ApiTab';
import { DataTab } from './components/DataTab';
import { SkinsTab } from './components/SkinsTab';
import { TranslationTab } from './components/TranslationTab';
import './options.css';

type TabId = 'api' | 'skins' | 'translation' | 'data';

const TAB_META: {
  id: TabId;
  label: string;
  title: string;
  subtitle: string;
  icon: typeof Wrench;
}[] = [
  {
    id: 'api',
    label: 'API 接口',
    title: 'API 接口配置',
    subtitle: '管理多套模型服务商 Profile，支持 OpenAI 兼容、Gemini 与 Claude 原生协议。',
    icon: Wrench,
  },
  {
    id: 'skins',
    label: '皮肤与外观',
    title: '皮肤与外观',
    subtitle: '9 套角色与极简主题，支持跟随当前 API 自动变身与双语译文样式实时预览。',
    icon: Palette,
  },
  {
    id: 'translation',
    label: '翻译与规则',
    title: '翻译策略与规则',
    subtitle: '配置智能双向语言、系统提示词、术语表、站点规则、忽略选择器与快捷键。',
    icon: SlidersHorizontal,
  },
  {
    id: 'data',
    label: '缓存与数据',
    title: '缓存、备份与致谢',
    subtitle: '查看本地双层缓存占用、导入导出脱敏配置以及非商业二创版权说明。',
    icon: Database,
  },
];

function readTabFromHash(): TabId {
  if (typeof window === 'undefined') return 'api';
  const hash = window.location.hash.replace(/^#/, '').toLowerCase();
  if (hash === 'skins' || hash === 'translation' || hash === 'data' || hash === 'api') {
    return hash;
  }
  return 'api';
}

export function Options() {
  const [config, setConfig] = useState<ExtensionConfig>(DEFAULT_CONFIG);
  const [activeTab, setActiveTab] = useState<TabId>(readTabFromHash);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const skin = useMemo(() => getSkinForConfig(config), [config]);
  const activeProfile = useMemo(() => getActiveProfile(config), [config]);
  const heroUrl = resolveAssetUrl(skin.assets.hero ?? skin.assets.avatar);

  const notify = useCallback(
    (message: string, tone: ToastState['tone'] = 'info') => {
      setToast({ message, tone });
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 2800);
    },
    [],
  );

  useEffect(() => {
    let mounted = true;
    void fetchConfig().then((loaded) => {
      if (mounted) setConfig(loaded);
    });

    const unsub = subscribeConfigChanges((next) => {
      if (mounted) setConfig(next);
    });

    const handleHashChange = () => {
      setActiveTab(readTabFromHash());
    };
    window.addEventListener('hashchange', handleHashChange);

    return () => {
      mounted = false;
      unsub();
      window.removeEventListener('hashchange', handleHashChange);
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const handleSelectTab = (tab: TabId) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${tab}`);
    }
  };

  const handleSavePatch = useCallback(
    async (patch: Partial<ExtensionConfig>, toastMsg?: string) => {
      setConfig((prev) => ({ ...prev, ...patch }));
      const saved = await persistConfigPatch(patch);
      setConfig(saved);
      if (toastMsg) notify(toastMsg, 'success');
    },
    [notify],
  );

  const handleSaveConfig = useCallback(
    async (next: ExtensionConfig, toastMsg?: string) => {
      setConfig(next);
      const saved = await persistConfig(next);
      setConfig(saved);
      if (toastMsg) notify(toastMsg, 'success');
    },
    [notify],
  );

  const currentTabMeta =
    TAB_META.find((t) => t.id === activeTab) ?? TAB_META[0];

  return (
    <ThemeProvider skin={skin} className="ac-options-shell">
      <div className="ac-options-layout">
        {/* Sticky Left Sidebar */}
        <aside className="ac-options-sidebar">
          <div className="ac-hero-mini-card">
            <div className="ac-hero-mini-banner">
              {heroUrl ? (
                <img src={heroUrl} alt={skin.name} />
              ) : (
                <div className="ac-hero-mini-minimal">
                  <Languages size={30} />
                  <span>极简自适应</span>
                </div>
              )}
            </div>
            <div className="ac-hero-mini-body">
              <h1 className="ac-hero-mini-title">
                {skin.id === 'minimal' ? 'AiChan Web Translator' : `${skin.shortName} 娘`}
              </h1>
              <p className="ac-hero-mini-tagline">{skin.tagline}</p>
              <div className="ac-hero-mini-chips">
                <SkinPill
                  skin={skin}
                  suffix={config.followApiSkin ? '跟随API' : '手动'}
                  onClick={() => handleSelectTab('skins')}
                />
                {config.followApiSkin ? (
                  <span className="ac-chip">
                    <Sparkles size={10} />
                    自动变身
                  </span>
                ) : null}
              </div>
              <div className="ac-hero-mini-model">
                <span>当前模型</span>
                <strong title={activeProfile?.model}>
                  {activeProfile?.model || '未配置'}
                </strong>
              </div>
            </div>
          </div>

          <nav className="ac-options-nav" aria-label="设置导航">
            {TAB_META.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`ac-nav-btn${activeTab === item.id ? ' is-active' : ''}`}
                  aria-current={activeTab === item.id ? 'page' : undefined}
                  onClick={() => handleSelectTab(item.id)}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="ac-sidebar-foot">
            <strong>AI娘网页翻译 · AiChan Web Translator</strong>
            <div>v1.0.0 · 非商业二次创作扩展</div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="ac-options-main">
          <header className="ac-page-header">
            <div>
              <h2 className="ac-page-title">{currentTabMeta.title}</h2>
              <p className="ac-page-subtitle">{currentTabMeta.subtitle}</p>
            </div>
          </header>

          {activeTab === 'api' ? (
            <ApiTab
              config={config}
              onSavePatch={handleSavePatch}
              onNotify={notify}
            />
          ) : activeTab === 'skins' ? (
            <SkinsTab config={config} onSavePatch={handleSavePatch} />
          ) : activeTab === 'translation' ? (
            <TranslationTab
              config={config}
              onSavePatch={handleSavePatch}
              onNotify={notify}
            />
          ) : (
            <DataTab
              config={config}
              onSaveConfig={handleSaveConfig}
              onSavePatch={handleSavePatch}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      <ToastMessage toast={toast} />
    </ThemeProvider>
  );
}
