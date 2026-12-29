import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Globe,
  KeyRound,
  Languages,
  Loader2,
  RotateCcw,
  Settings,
  ShieldBan,
  Sparkles,
} from 'lucide-react';
import { AvatarMoodBadge, SkinPill, ToggleSwitch } from '@/components/Primitives';
import { ThemeProvider } from '@/components/ThemeProvider';
import {
  fetchConfig,
  isRestrictedUrl,
  openOptionsPage,
  persistConfigPatch,
  queryActiveTab,
  sendPageCommand,
  setActiveProfileRemote,
  subscribeConfigChanges,
} from '@/components/storageClient';
import {
  TRANSLATION_MODE_OPTIONS,
  TRANSLATION_STYLE_OPTIONS,
  getActiveProfile,
  getSkinForConfig,
  getSkinForProfile,
  getSkinMoodLabel,
} from '@/components/theme';
import { API_PRESETS, DEFAULT_CONFIG, LANGUAGE_MAP, LANGUAGES } from '@/shared/constants';
import { matchSiteRule } from '@/shared/storage';
import type {
  ExtensionConfig,
  LanguageCode,
  PageTranslationStatus,
  SiteRuleAction,
  SkinMood,
  TranslationMode,
  TranslationStyle,
} from '@/shared/types';
import './popup.css';

function getHostname(url?: string): string | null {
  if (!url || isRestrictedUrl(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.hostname || null;
  } catch {
    return null;
  }
}

export function Popup() {
  const [config, setConfig] = useState<ExtensionConfig>(DEFAULT_CONFIG);
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null);
  const [status, setStatus] = useState<PageTranslationStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const tabIdRef = useRef<number | undefined>(undefined);

  const skin = useMemo(() => getSkinForConfig(config), [config]);
  const activeProfile = useMemo(() => getActiveProfile(config), [config]);
  const activePreset = activeProfile ? API_PRESETS[activeProfile.presetId] : undefined;

  const tabUrl = tab?.url ?? '';
  const restricted = isRestrictedUrl(tabUrl);
  const hostname = useMemo(() => getHostname(tabUrl), [tabUrl]);

  const missingApiKey = useMemo(() => {
    if (!activeProfile) return true;
    const requires = activePreset ? activePreset.requiresApiKey : false;
    return requires && !activeProfile.apiKey.trim();
  }, [activeProfile, activePreset]);

  const matchedRule = useMemo(() => {
    if (!tabUrl || restricted) return null;
    return matchSiteRule(tabUrl, config.siteRules);
  }, [tabUrl, restricted, config.siteRules]);

  const currentSiteAction: SiteRuleAction = matchedRule?.action ?? 'normal';

  const mood: SkinMood = useMemo(() => {
    if (status?.mood) return status.mood;
    if (busy) return 'translating';
    if (restricted) return 'idle';
    if (missingApiKey) return 'error';
    return 'idle';
  }, [status?.mood, busy, restricted, missingApiKey]);

  const effectiveMode: TranslationMode = status?.mode ?? config.translationMode;
  const effectiveTargetLang: LanguageCode =
    status?.targetLang ?? config.defaultTargetLang;

  const isTranslated =
    effectiveMode !== 'original' &&
    (status?.state === 'translated' || (status?.translatedCount ?? 0) > 0);
  const isTranslating = status?.state === 'translating' || busy;

  const progressPercent = useMemo(() => {
    if (!status || status.totalCount <= 0) {
      return isTranslating ? 18 : 0;
    }
    return Math.min(100, Math.round((status.translatedCount / status.totalCount) * 100));
  }, [status, isTranslating]);

  const syncStatus = useCallback(async (tabId?: number, url?: string) => {
    if (!tabId || isRestrictedUrl(url)) return;
    const res = await sendPageCommand({ type: 'get-status' }, tabId);
    if (res.ok && res.status) {
      setStatus(res.status);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const [loaded, activeTab] = await Promise.all([fetchConfig(), queryActiveTab()]);
      if (!mounted) return;
      setConfig(loaded);
      setTab(activeTab);
      tabIdRef.current = activeTab?.id;
      if (activeTab?.id && !isRestrictedUrl(activeTab.url)) {
        await syncStatus(activeTab.id, activeTab.url);
      }
    })();

    const unsubConfig = subscribeConfigChanges((next) => {
      if (mounted) setConfig(next);
    });

    let removeMsgListener: (() => void) | undefined;
    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
      const handler = (
        message: { type?: string; payload?: PageTranslationStatus },
        sender?: chrome.runtime.MessageSender,
      ) => {
        if (message?.type !== 'PAGE_STATUS_UPDATE' || !message.payload) return;
        const msgTabId = message.payload.tabId ?? sender?.tab?.id;
        setStatus((prev) => {
          if (tabIdRef.current && msgTabId !== undefined && msgTabId !== tabIdRef.current) {
            return prev;
          }
          return message.payload!;
        });
      };
      chrome.runtime.onMessage.addListener(handler);
      removeMsgListener = () => chrome.runtime.onMessage.removeListener(handler);
    }

    return () => {
      mounted = false;
      unsubConfig();
      removeMsgListener?.();
    };
  }, [syncStatus]);

  const updateConfig = useCallback(async (patch: Partial<ExtensionConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
    const saved = await persistConfigPatch(patch);
    setConfig(saved);
  }, []);

  const handlePrimaryAction = async () => {
    setNotice(null);
    if (restricted) {
      setNotice('浏览器受限页面（如 chrome://、商店页）无法注入翻译脚本。');
      return;
    }
    if (missingApiKey && !isTranslated) {
      openOptionsPage('api');
      return;
    }

    setBusy(true);
    try {
      const cmd = isTranslated
        ? ({ type: 'restore' } as const)
        : ({ type: 'translate', targetLang: effectiveTargetLang } as const);
      const res = await sendPageCommand(cmd, tab?.id);
      if (res.ok && res.status) {
        setStatus(res.status);
      } else if (!res.ok && res.error) {
        setNotice(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleModeChange = async (mode: TranslationMode) => {
    setNotice(null);
    await updateConfig({ translationMode: mode });
    if (tab?.id && !restricted) {
      const res = await sendPageCommand({ type: 'set-mode', mode }, tab.id);
      if (res.ok && res.status) {
        setStatus(res.status);
      }
    }
  };

  const handleTargetLangChange = async (lang: LanguageCode) => {
    setNotice(null);
    await updateConfig({ defaultTargetLang: lang });
    if (tab?.id && !restricted) {
      const res = await sendPageCommand(
        { type: 'set-lang', targetLang: lang },
        tab.id,
      );
      if (res.ok && res.status) {
        setStatus(res.status);
      }
    }
  };

  const handleProfileSwitch = async (profileId: string) => {
    setNotice(null);
    const updated = await setActiveProfileRemote(profileId);
    setConfig(updated);
  };

  const handleStyleChange = async (style: TranslationStyle) => {
    await updateConfig({ translationStyle: style });
  };

  const handleSiteRuleChange = async (action: SiteRuleAction) => {
    if (!hostname) return;
    const filtered = config.siteRules.filter(
      (r) => r.pattern.toLowerCase() !== hostname.toLowerCase(),
    );
    const nextRules =
      action === 'normal'
        ? filtered
        : [{ pattern: hostname, action }, ...filtered];
    await updateConfig({ siteRules: nextRules });
  };

  const targetLangOption = LANGUAGE_MAP[effectiveTargetLang];
  const reverseLangOption = LANGUAGE_MAP[config.reverseTargetLang];
  const smartPairHint =
    effectiveTargetLang === 'zh-CN' || effectiveTargetLang === 'zh-TW'
      ? `外语→${targetLangOption.shortLabel} / 中文→${reverseLangOption.shortLabel}`
      : `自动→${targetLangOption.name}`;

  const profileSkinDot = activeProfile
    ? getSkinForProfile(activeProfile, config.manualSkinId).palette.gradient
    : skin.palette.gradient;

  return (
    <ThemeProvider skin={skin} className="ac-popup-shell">
      <div className="ac-popup-accent-ribbon" aria-hidden="true" />

      {/* Hero Header */}
      <header className="ac-popup-hero">
        <AvatarMoodBadge
          skin={skin}
          mood={mood}
          size={58}
          preferHero
          className={`ac-popup-hero-portrait${mood === 'translating' ? ' is-translating' : ''}`}
        />
        <div className="ac-popup-hero-info">
          <div className="ac-popup-hero-title-row">
            <h1 className="ac-popup-hero-title">
              {skin.id === 'minimal' ? 'AiChan 翻译' : `${skin.shortName} 娘`}
            </h1>
          </div>
          <p className="ac-popup-hero-tagline">{skin.tagline}</p>
          <div className="ac-popup-hero-meta">
            {config.followApiSkin ? (
              <span className="ac-popup-follow-badge" title="根据当前 API 自动切换皮肤">
                <Sparkles size={10} />
                跟随API
              </span>
            ) : (
              <span className="ac-popup-follow-badge">手动皮肤</span>
            )}
            <span className="ac-popup-mood-chip">{getSkinMoodLabel(mood)}</span>
          </div>
        </div>
        <div className="ac-popup-hero-actions">
          <button
            type="button"
            className="ac-icon-btn"
            aria-label="打开设置页面"
            title="打开完整设置"
            onClick={() => openOptionsPage()}
          >
            <Settings size={17} />
          </button>
        </div>
      </header>

      <main className="ac-popup-body">
        {/* Primary Action Bar */}
        <section className="ac-popup-cta-row">
          <button
            type="button"
            className="ac-btn ac-btn-primary ac-popup-primary-btn"
            disabled={restricted || isTranslating}
            onClick={handlePrimaryAction}
          >
            {isTranslating ? (
              <>
                <Loader2 size={16} className="ac-spin" />
                正在翻译本页…
              </>
            ) : isTranslated ? (
              <>
                <RotateCcw size={16} />
                恢复原文
              </>
            ) : (
              <>
                <Languages size={16} />
                翻译本页
              </>
            )}
          </button>
        </section>

        <div className="ac-segmented" role="group" aria-label="显示模式">
          {TRANSLATION_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`ac-segmented-btn${effectiveMode === opt.value ? ' is-active' : ''}`}
              title={opt.hint}
              onClick={() => void handleModeChange(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Live Status Bar */}
        <section className="ac-popup-status" aria-live="polite">
          <div className="ac-popup-status-row">
            <span className="ac-popup-status-label">
              {status?.state === 'translating'
                ? '实时进度'
                : status?.state === 'translated'
                  ? '翻译已完成'
                  : status?.state === 'error'
                    ? '翻译出现异常'
                    : status?.state === 'disabled'
                      ? '当前站点已禁用'
                      : '准备就绪'}
            </span>
            <span className="ac-popup-status-metrics">
              {status && status.totalCount > 0
                ? `已译 ${status.translatedCount}/${status.totalCount} · 待译 ${status.pendingCount} · 失败 ${status.errorCount}`
                : activeProfile
                  ? `${activeProfile.model || '未填模型'}`
                  : '未选择接口'}
            </span>
          </div>

          <div className="ac-progress-track">
            <div
              className={`ac-progress-fill${isTranslating ? ' is-shimmer' : ''}`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {restricted ? (
            <div className="ac-popup-alert">
              <div className="ac-popup-alert-text">
                <ShieldBan size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>浏览器内置页（chrome:// 等）不支持翻译脚本。</span>
              </div>
            </div>
          ) : missingApiKey ? (
            <div className="ac-popup-alert">
              <div className="ac-popup-alert-text">
                <KeyRound size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>当前接口尚未填写 API Key</span>
              </div>
              <button
                type="button"
                className="ac-btn ac-btn-primary ac-btn-sm"
                onClick={() => openOptionsPage('api')}
              >
                去配置 API
              </button>
            </div>
          ) : status?.state === 'error' && status.lastError ? (
            <div className="ac-popup-alert is-error">
              <div className="ac-popup-alert-text">
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{status.lastError}</span>
              </div>
            </div>
          ) : notice ? (
            <div className="ac-popup-alert is-info">
              <div className="ac-popup-alert-text">
                <span>{notice}</span>
              </div>
            </div>
          ) : null}
        </section>

        {/* Quick Controls */}
        <section className="ac-popup-controls">
          <div className="ac-popup-field">
            <div className="ac-popup-field-label-row">
              <label htmlFor="popup-target-lang" className="ac-popup-field-label">
                <Globe size={12} />
                目标语言
              </label>
              <span className="ac-popup-lang-hint">{smartPairHint}</span>
            </div>
            <select
              id="popup-target-lang"
              className="ac-select ac-popup-select-compact"
              value={effectiveTargetLang}
              onChange={(e) => void handleTargetLangChange(e.target.value as LanguageCode)}
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name === lang.nativeName
                    ? lang.name
                    : `${lang.name}（${lang.nativeName}）`}
                </option>
              ))}
            </select>
          </div>

          <div className="ac-popup-field">
            <div className="ac-popup-field-label-row">
              <label htmlFor="popup-api-profile" className="ac-popup-field-label">
                <Sparkles size={12} />
                当前接口
              </label>
              <button
                type="button"
                className="ac-btn ac-btn-ghost ac-btn-sm"
                style={{ padding: '1px 5px', fontSize: 11 }}
                onClick={() => openOptionsPage('api')}
              >
                管理
              </button>
            </div>
            <div className="ac-popup-select-wrap">
              <span
                className="ac-popup-profile-dot"
                style={{ background: profileSkinDot }}
                aria-hidden="true"
              />
              <select
                id="popup-api-profile"
                className="ac-select ac-popup-select-compact ac-popup-select-with-dot"
                value={config.activeProfileId}
                onChange={(e) => void handleProfileSwitch(e.target.value)}
              >
                {config.profiles.map((profile) => {
                  const pSkin = getSkinForProfile(profile, config.manualSkinId);
                  return (
                    <option key={profile.id} value={profile.id}>
                      {profile.name} · {profile.model || '未填模型'} [{pSkin.shortName}]
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div className="ac-popup-field">
            <span className="ac-popup-field-label">译文样式</span>
            <div className="ac-style-pills" role="group" aria-label="译文样式">
              {TRANSLATION_STYLE_OPTIONS.map((styleOpt) => (
                <button
                  key={styleOpt.value}
                  type="button"
                  className={`ac-style-pill${config.translationStyle === styleOpt.value ? ' is-active' : ''}`}
                  title={styleOpt.description}
                  onClick={() => void handleStyleChange(styleOpt.value)}
                >
                  {styleOpt.shortLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="ac-popup-bottom-row">
            <div className="ac-site-rule-group" role="group" aria-label="当前站点规则">
              {(
                [
                  { value: 'normal', label: '默认' },
                  { value: 'auto', label: '自动翻译' },
                  { value: 'disable', label: '禁用本站' },
                ] as const
              ).map((item) => (
                <button
                  key={item.value}
                  type="button"
                  disabled={!hostname}
                  className={`ac-site-rule-btn${currentSiteAction === item.value ? ' is-active' : ''}`}
                  title={
                    hostname
                      ? `${hostname}：${item.label}`
                      : '当前页面无有效域名'
                  }
                  onClick={() => void handleSiteRuleChange(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="ac-popup-ball-toggle">
              <span>悬浮球</span>
              <ToggleSwitch
                checked={config.showFloatingBall}
                ariaLabel="切换悬浮球显示"
                onChange={(checked) => void updateConfig({ showFloatingBall: checked })}
              />
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="ac-popup-footer">
        <div className="ac-popup-shortcuts">
          <span className="ac-popup-shortcut-item">
            <kbd className="ac-kbd">Alt+T</kbd>
            双语
          </span>
          <span className="ac-popup-shortcut-item">
            <kbd className="ac-kbd">Alt+R</kbd>
            模式
          </span>
        </div>
        <SkinPill
          skin={skin}
          onClick={() => openOptionsPage('skins')}
          title={`当前皮肤：${skin.name}（点击切换）`}
        />
      </footer>
    </ThemeProvider>
  );
}
