import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { SectionCard, SkinPill } from '@/components/Primitives';
import {
  listProfileModelsRemote,
  testProfileConnectionRemote,
} from '@/components/storageClient';
import { getSkinForProfile } from '@/components/theme';
import { API_PRESETS, API_PRESET_LIST, createDefaultProfile } from '@/shared/constants';
import type {
  ApiPresetId,
  ApiProfile,
  ApiProtocol,
  ConnectionTestResult,
  ExtensionConfig,
} from '@/shared/types';
import { parseCustomHeadersJson } from '../configBackup';

export interface ApiTabProps {
  config: ExtensionConfig;
  onSavePatch: (patch: Partial<ExtensionConfig>, toastMsg?: string) => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

export function ApiTab({ config, onSavePatch, onNotify }: ApiTabProps) {
  const [selectedId, setSelectedId] = useState<string>(config.activeProfileId);
  const [showPresetMenu, setShowPresetMenu] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [headersDraft, setHeadersDraft] = useState('');
  const [headersError, setHeadersError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelCache, setModelCache] = useState<Record<string, string[]>>({});
  const [modelFetchError, setModelFetchError] = useState<string | null>(null);
  const [modelFetchLatency, setModelFetchLatency] = useState<number | null>(null);
  const [modelFilter, setModelFilter] = useState('');
  const [showAllModels, setShowAllModels] = useState(false);
  const addMenuRef = useRef<HTMLDivElement | null>(null);
  const autoFetchedSigsRef = useRef<Set<string>>(new Set());
  const modelReqIdRef = useRef(0);

  useEffect(() => {
    if (!showPresetMenu) return;
    const handlePointerDown = (ev: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(ev.target as Node)) {
        setShowPresetMenu(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setShowPresetMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showPresetMenu]);

  const selectedProfile =
    config.profiles.find((p) => p.id === selectedId) ??
    config.profiles.find((p) => p.id === config.activeProfileId) ??
    config.profiles[0];

  useEffect(() => {
    if (!config.profiles.some((p) => p.id === selectedId)) {
      setSelectedId(config.activeProfileId);
    }
  }, [config.profiles, config.activeProfileId, selectedId]);

  useEffect(() => {
    if (!selectedProfile) return;
    setHeadersDraft(
      selectedProfile.customHeaders && Object.keys(selectedProfile.customHeaders).length > 0
        ? JSON.stringify(selectedProfile.customHeaders, null, 2)
        : '',
    );
    setHeadersError(null);
    setTestResult(null);
    setModelFetchError(null);
    setModelFetchLatency(null);
    setModelFilter('');
    setShowAllModels(false);
  }, [selectedProfile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedPreset = selectedProfile
    ? (API_PRESETS[selectedProfile.presetId] ?? API_PRESETS.custom)
    : API_PRESETS.custom;

  const modelCredsSig = selectedProfile
    ? [
        selectedProfile.id,
        selectedProfile.protocol,
        selectedProfile.baseUrl.trim(),
        selectedProfile.apiKey.trim(),
      ].join('|')
    : '';

  const canAutoFetchModels = Boolean(
    selectedProfile &&
      /^https?:\/\/\S+/i.test(selectedProfile.baseUrl.trim()) &&
      (!selectedPreset.requiresApiKey || selectedProfile.apiKey.trim().length >= 6),
  );

  const fetchedModels = modelCache[modelCredsSig] ?? [];

  const handleFetchModels = async (profile: ApiProfile, silent = false) => {
    const sig = [
      profile.id,
      profile.protocol,
      profile.baseUrl.trim(),
      profile.apiKey.trim(),
    ].join('|');
    if (headersDraft.trim() && !silent) {
      const parsed = parseCustomHeadersJson(headersDraft);
      if (!parsed.ok) {
        setHeadersError(parsed.error);
        onNotify('请先修正自定义请求头 JSON 格式', 'error');
        return;
      }
    }
    const reqId = ++modelReqIdRef.current;
    setFetchingModels(true);
    setModelFetchError(null);
    setModelFetchLatency(null);
    try {
      const res = await listProfileModelsRemote(profile);
      if (reqId !== modelReqIdRef.current) return;
      if (res.ok && res.models.length > 0) {
        setModelCache((prev) => ({ ...prev, [sig]: res.models }));
        setModelFetchLatency(res.latencyMs);
        setShowAllModels(false);
        if (!profile.model.trim()) {
          void updateProfileField(profile.id, 'model', res.models[0]);
        }
        if (!silent) {
          onNotify(`已自动获取 ${res.models.length} 个模型`, 'success');
        }
      } else {
        setModelFetchError(res.error || '未能获取模型列表');
        if (!silent) {
          onNotify(res.error || '获取模型列表失败', 'error');
        }
      }
    } finally {
      if (reqId === modelReqIdRef.current) {
        setFetchingModels(false);
      }
    }
  };

  useEffect(() => {
    if (!selectedProfile || !canAutoFetchModels) return;
    if (modelCache[modelCredsSig]?.length) return;
    if (autoFetchedSigsRef.current.has(modelCredsSig)) return;
    const timer = window.setTimeout(() => {
      autoFetchedSigsRef.current.add(modelCredsSig);
      void handleFetchModels(selectedProfile, true);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [modelCredsSig, canAutoFetchModels]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateProfileField = async <K extends keyof ApiProfile>(
    profileId: string,
    key: K,
    value: ApiProfile[K],
  ) => {
    const nextProfiles = config.profiles.map((p) =>
      p.id === profileId ? { ...p, [key]: value } : p,
    );
    await onSavePatch({ profiles: nextProfiles });
  };

  const handlePresetChange = async (profileId: string, presetId: ApiPresetId) => {
    const preset = API_PRESETS[presetId];
    const nextProfiles = config.profiles.map((p) =>
      p.id === profileId
        ? {
            ...p,
            presetId,
            protocol: preset.protocol,
            baseUrl: preset.baseUrl || p.baseUrl,
            model: preset.defaultModel || p.model,
            name:
              p.name === API_PRESETS[p.presetId]?.name ? preset.name : p.name,
          }
        : p,
    );
    await onSavePatch({ profiles: nextProfiles }, `已切换预设：${preset.name}`);
  };

  const handleAddProfile = async (presetId: ApiPresetId) => {
    const profile = createDefaultProfile(presetId);
    const nextProfiles = [...config.profiles, profile];
    setShowPresetMenu(false);
    setSelectedId(profile.id);
    await onSavePatch(
      { profiles: nextProfiles, activeProfileId: profile.id },
      `已添加并启用「${profile.name}」`,
    );
  };

  const handleDuplicateProfile = async (profile: ApiProfile) => {
    const copy: ApiProfile = {
      ...profile,
      id: `profile-${profile.presetId}-${Date.now().toString(36)}`,
      name: `${profile.name}（副本）`,
      ...(profile.customHeaders ? { customHeaders: { ...profile.customHeaders } } : {}),
    };
    const nextProfiles = [...config.profiles, copy];
    setSelectedId(copy.id);
    await onSavePatch({ profiles: nextProfiles }, `已复制「${profile.name}」`);
  };

  const handleDeleteProfile = async (profileId: string) => {
    if (config.profiles.length <= 1) {
      onNotify('至少需要保留一个 API 接口配置', 'error');
      return;
    }
    const nextProfiles = config.profiles.filter((p) => p.id !== profileId);
    const nextActiveId =
      config.activeProfileId === profileId
        ? nextProfiles[0].id
        : config.activeProfileId;
    setSelectedId(nextActiveId);
    await onSavePatch(
      { profiles: nextProfiles, activeProfileId: nextActiveId },
      '已删除 API 配置',
    );
  };

  const handleSetActive = async (profileId: string) => {
    await onSavePatch({ activeProfileId: profileId }, '已切换当前启用接口');
  };

  const handleHeadersBlur = async () => {
    if (!selectedProfile) return;
    const parsed = parseCustomHeadersJson(headersDraft);
    if (!parsed.ok) {
      setHeadersError(parsed.error);
      return;
    }
    setHeadersError(null);
    const nextProfiles = config.profiles.map((p) => {
      if (p.id !== selectedProfile.id) return p;
      const clone: ApiProfile = { ...p };
      if (parsed.headers) clone.customHeaders = parsed.headers;
      else delete clone.customHeaders;
      return clone;
    });
    await onSavePatch({ profiles: nextProfiles }, '已保存自定义请求头');
  };

  const handleTestConnection = async () => {
    if (!selectedProfile) return;
    if (headersDraft.trim()) {
      const parsed = parseCustomHeadersJson(headersDraft);
      if (!parsed.ok) {
        setHeadersError(parsed.error);
        onNotify('请先修正自定义请求头 JSON 格式', 'error');
        return;
      }
    }
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testProfileConnectionRemote(selectedProfile);
      setTestResult(result);
      onNotify(
        result.ok ? `连接成功（${result.latencyMs} ms）` : '连接测试失败',
        result.ok ? 'success' : 'error',
      );
    } finally {
      setTesting(false);
    }
  };

  if (!selectedProfile) return null;

  const preset = API_PRESETS[selectedProfile.presetId] ?? API_PRESETS.custom;
  const matchedSkin = getSkinForProfile(selectedProfile, config.manualSkinId);

  return (
    <div className="ac-tab-stack">
      <div className="ac-api-layout">
        {/* Profile List Column */}
        <SectionCard
          title="接口列表"
          description="支持多 Profile 快速切换与独立参数"
          icon={<Sparkles size={16} />}
          action={
            <div className="ac-add-menu-wrap" ref={addMenuRef}>
              <button
                type="button"
                className="ac-btn ac-btn-primary ac-btn-sm"
                onClick={() => setShowPresetMenu((prev) => !prev)}
              >
                <Plus size={14} />
                新增
              </button>
              {showPresetMenu ? (
                <div className="ac-preset-popover" role="menu">
                  <div className="ac-preset-popover-title">选择内置预设（12 种）</div>
                  <div className="ac-preset-popover-list">
                    {API_PRESET_LIST.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="ac-preset-item"
                        onClick={() => void handleAddProfile(item.id)}
                      >
                        <div className="ac-preset-item-top">
                          <span className="ac-preset-item-name">{item.name}</span>
                          <span className="ac-chip">{item.protocol}</span>
                        </div>
                        <span className="ac-preset-item-desc">{item.defaultModel || '自定义模型'}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          }
          className="ac-profile-list-card"
        >
          <div className="ac-profile-list">
            {config.profiles.map((profile) => {
              const isActive = profile.id === config.activeProfileId;
              const isSelected = profile.id === selectedProfile.id;
              const pSkin = getSkinForProfile(profile, config.manualSkinId);
              return (
                <div
                  key={profile.id}
                  className={`ac-profile-item${isSelected ? ' is-selected' : ''}`}
                  onClick={() => setSelectedId(profile.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(profile.id);
                    }
                  }}
                >
                  <div className="ac-profile-item-head">
                    <span
                      className="ac-skin-pill-dot"
                      style={{ background: pSkin.palette.gradient }}
                    />
                    <span className="ac-profile-item-name">{profile.name}</span>
                    {isActive ? <span className="ac-chip">启用中</span> : null}
                  </div>
                  <div className="ac-profile-item-meta">
                    <span className="ac-profile-item-model">
                      {profile.model || '未填写模型'}
                    </span>
                    <span className="ac-profile-item-skin">{pSkin.shortName}</span>
                  </div>
                  <div
                    className="ac-profile-item-actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {!isActive ? (
                      <button
                        type="button"
                        className="ac-btn ac-btn-secondary ac-btn-sm"
                        onClick={() => void handleSetActive(profile.id)}
                      >
                        设为启用
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="ac-icon-btn"
                      title="复制此配置"
                      aria-label={`复制 ${profile.name}`}
                      onClick={() => void handleDuplicateProfile(profile)}
                    >
                      <Copy size={14} />
                    </button>
                    <button
                      type="button"
                      className="ac-icon-btn"
                      title="删除此配置"
                      aria-label={`删除 ${profile.name}`}
                      disabled={config.profiles.length <= 1}
                      onClick={() => void handleDeleteProfile(profile.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>

        {/* Profile Editor Column */}
        <SectionCard
          title={selectedProfile.name || '接口配置详情'}
          description={preset.description}
          icon={<Radio size={16} />}
          action={
            <div className="ac-editor-head-actions">
              <SkinPill skin={matchedSkin} suffix="关联皮肤" />
              {selectedProfile.id !== config.activeProfileId ? (
                <button
                  type="button"
                  className="ac-btn ac-btn-secondary ac-btn-sm"
                  onClick={() => void handleSetActive(selectedProfile.id)}
                >
                  设为当前启用
                </button>
              ) : null}
            </div>
          }
        >
          <div className="ac-form-grid">
            <div className="ac-field">
              <label htmlFor="profile-name" className="ac-label">
                配置名称
              </label>
              <input
                id="profile-name"
                className="ac-input"
                type="text"
                value={selectedProfile.name}
                placeholder="例如：DeepSeek 常用"
                onChange={(e) =>
                  void updateProfileField(selectedProfile.id, 'name', e.target.value)
                }
              />
            </div>

            <div className="ac-field">
              <label htmlFor="profile-preset" className="ac-label">
                服务商预设
              </label>
              <select
                id="profile-preset"
                className="ac-select"
                value={selectedProfile.presetId}
                onChange={(e) =>
                  void handlePresetChange(
                    selectedProfile.id,
                    e.target.value as ApiPresetId,
                  )
                }
              >
                {API_PRESET_LIST.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="ac-field">
              <label htmlFor="profile-protocol" className="ac-label">
                接口协议
              </label>
              <select
                id="profile-protocol"
                className="ac-select"
                value={selectedProfile.protocol}
                onChange={(e) =>
                  void updateProfileField(
                    selectedProfile.id,
                    'protocol',
                    e.target.value as ApiProtocol,
                  )
                }
              >
                <option value="openai">OpenAI 兼容（chat/completions）</option>
                <option value="gemini">Gemini 原生（generateContent）</option>
                <option value="claude">Claude 原生（messages）</option>
              </select>
            </div>

            <div className="ac-field ac-field-span-2">
              <label htmlFor="profile-baseurl" className="ac-label">
                Base URL 接口地址
              </label>
              <input
                id="profile-baseurl"
                className="ac-input"
                type="url"
                value={selectedProfile.baseUrl}
                placeholder="https://api.openai.com/v1"
                onChange={(e) =>
                  void updateProfileField(selectedProfile.id, 'baseUrl', e.target.value)
                }
              />
              <span className="ac-hint">
                {selectedProfile.presetId === 'ollama'
                  ? '本地 Ollama 默认 http://localhost:11434/v1，如需跨域请设置 OLLAMA_ORIGINS=*'
                  : '支持填写至 /v1 或完整端点，引擎会自动规范化路径'}
              </span>
            </div>

            <div className="ac-field ac-field-span-2">
              <label htmlFor="profile-apikey" className="ac-label">
                API Key
                {!preset.requiresApiKey ? (
                  <span className="ac-chip" style={{ marginLeft: 6 }}>
                    可选
                  </span>
                ) : null}
              </label>
              <div className="ac-input-with-btn">
                <input
                  id="profile-apikey"
                  className="ac-input"
                  type={showApiKey ? 'text' : 'password'}
                  value={selectedProfile.apiKey}
                  placeholder={preset.apiKeyPlaceholder}
                  autoComplete="off"
                  onChange={(e) =>
                    void updateProfileField(selectedProfile.id, 'apiKey', e.target.value)
                  }
                />
                <button
                  type="button"
                  className="ac-icon-btn ac-input-addon-btn"
                  aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
                  onClick={() => setShowApiKey((v) => !v)}
                >
                  {showApiKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <span className="ac-hint">
                {selectedProfile.presetId === 'ollama'
                  ? 'Ollama 本地模型无需 API Key，留空即可。'
                  : '密钥仅保存在本地浏览器 chrome.storage.local 中，不会上传第三方。'}
              </span>
            </div>

            <div className="ac-field ac-field-span-2">
              <div className="ac-label-row">
                <label htmlFor="profile-model" className="ac-label">
                  模型名称 Model
                </label>
                {fetchedModels.length > 0 ? (
                  <span className="ac-value-badge">
                    已获取 {fetchedModels.length} 个
                    {modelFetchLatency !== null ? ` · ${modelFetchLatency} ms` : ''}
                  </span>
                ) : null}
              </div>
              <div className="ac-model-input-row">
                <input
                  id="profile-model"
                  className="ac-input"
                  type="text"
                  list="aichan-model-datalist"
                  value={selectedProfile.model}
                  placeholder={preset.defaultModel || '例如：deepseek-chat'}
                  onChange={(e) =>
                    void updateProfileField(selectedProfile.id, 'model', e.target.value)
                  }
                />
                <button
                  type="button"
                  className="ac-btn ac-btn-secondary ac-model-fetch-btn"
                  disabled={fetchingModels}
                  onClick={() => {
                    autoFetchedSigsRef.current.add(modelCredsSig);
                    void handleFetchModels(selectedProfile, false);
                  }}
                >
                  {fetchingModels ? (
                    <>
                      <Loader2 size={14} className="ac-spin" />
                      获取中…
                    </>
                  ) : (
                    <>
                      <RefreshCw size={14} />
                      {fetchedModels.length > 0 ? '刷新模型' : '获取模型'}
                    </>
                  )}
                </button>
              </div>
              <datalist id="aichan-model-datalist">
                {Array.from(
                  new Set([...fetchedModels, ...preset.suggestedModels]),
                ).map((modelName) => (
                  <option key={modelName} value={modelName} />
                ))}
              </datalist>

              {modelFetchError ? (
                <span className="ac-error-text">
                  自动获取失败：{modelFetchError}（仍可手动输入或点选下方推荐）
                </span>
              ) : null}

              {fetchedModels.length > 0 ? (() => {
                const kw = modelFilter.trim().toLowerCase();
                const filtered = kw
                  ? fetchedModels.filter((m) => m.toLowerCase().includes(kw))
                  : fetchedModels;
                const limit = showAllModels ? filtered.length : 24;
                const visible = filtered.slice(0, limit);
                return (
                  <div className="ac-model-picker-panel">
                    {fetchedModels.length > 8 ? (
                      <div className="ac-model-search-row">
                        <div className="ac-model-search-wrap">
                          <Search size={13} className="ac-model-search-icon" />
                          <input
                            type="text"
                            className="ac-input ac-model-search-input"
                            placeholder="筛选模型（如 flash / chat / sonnet / qwen）"
                            value={modelFilter}
                            onChange={(e) => setModelFilter(e.target.value)}
                          />
                        </div>
                        <span className="ac-hint">
                          {filtered.length} / {fetchedModels.length}
                        </span>
                      </div>
                    ) : null}
                    <div className="ac-model-chips">
                      {visible.map((modelName) => (
                        <button
                          key={modelName}
                          type="button"
                          className={`ac-model-chip${selectedProfile.model === modelName ? ' is-active' : ''}`}
                          onClick={() =>
                            void updateProfileField(selectedProfile.id, 'model', modelName)
                          }
                        >
                          {modelName}
                        </button>
                      ))}
                      {filtered.length === 0 ? (
                        <span className="ac-hint">未找到匹配的模型</span>
                      ) : null}
                    </div>
                    {filtered.length > 24 ? (
                      <button
                        type="button"
                        className="ac-model-expand-btn"
                        onClick={() => setShowAllModels((v) => !v)}
                      >
                        {showAllModels
                          ? '收起列表'
                          : `展开全部 ${filtered.length} 个模型`}
                      </button>
                    ) : null}
                  </div>
                );
              })() : preset.suggestedModels.length > 0 ? (
                <div className="ac-model-chips">
                  {preset.suggestedModels.map((modelName) => (
                    <button
                      key={modelName}
                      type="button"
                      className={`ac-model-chip${selectedProfile.model === modelName ? ' is-active' : ''}`}
                      onClick={() =>
                        void updateProfileField(selectedProfile.id, 'model', modelName)
                      }
                    >
                      {modelName}
                    </button>
                  ))}
                </div>
              ) : null}
              <span className="ac-hint">
                填好 Base URL 与 API Key（Ollama 可留空）后会自动拉取可用模型，也可随时手动刷新或输入
              </span>
            </div>

            <div className="ac-field">
              <div className="ac-label-row">
                <label htmlFor="profile-temp" className="ac-label">
                  Temperature 温度
                </label>
                <span className="ac-value-badge">
                  {selectedProfile.temperature.toFixed(2)}
                </span>
              </div>
              <input
                id="profile-temp"
                className="ac-range"
                type="range"
                min={0}
                max={1.2}
                step={0.05}
                value={selectedProfile.temperature}
                onChange={(e) =>
                  void updateProfileField(
                    selectedProfile.id,
                    'temperature',
                    Number(e.target.value),
                  )
                }
              />
              <span className="ac-hint">翻译建议 0.1–0.3，更稳定准确</span>
            </div>

            <div className="ac-field">
              <div className="ac-label-row">
                <label htmlFor="profile-concurrency" className="ac-label">
                  最大并发数
                </label>
                <span className="ac-value-badge">{selectedProfile.maxConcurrency}</span>
              </div>
              <input
                id="profile-concurrency"
                className="ac-input"
                type="number"
                min={1}
                max={12}
                value={selectedProfile.maxConcurrency}
                onChange={(e) =>
                  void updateProfileField(
                    selectedProfile.id,
                    'maxConcurrency',
                    Math.min(12, Math.max(1, Number(e.target.value) || 1)),
                  )
                }
              />
            </div>

            <div className="ac-field">
              <label htmlFor="profile-batchsize" className="ac-label">
                单批段数（1–40）
              </label>
              <input
                id="profile-batchsize"
                className="ac-input"
                type="number"
                min={1}
                max={40}
                value={selectedProfile.batchSize}
                onChange={(e) =>
                  void updateProfileField(
                    selectedProfile.id,
                    'batchSize',
                    Math.min(40, Math.max(1, Number(e.target.value) || 1)),
                  )
                }
              />
            </div>

            <div className="ac-field">
              <label htmlFor="profile-maxchars" className="ac-label">
                单批字符上限（500–8000）
              </label>
              <input
                id="profile-maxchars"
                className="ac-input"
                type="number"
                min={500}
                max={8000}
                step={100}
                value={selectedProfile.maxBatchChars}
                onChange={(e) =>
                  void updateProfileField(
                    selectedProfile.id,
                    'maxBatchChars',
                    Math.min(8000, Math.max(500, Number(e.target.value) || 500)),
                  )
                }
              />
            </div>

            <div className="ac-field ac-field-span-2">
              <label htmlFor="profile-headers" className="ac-label">
                自定义请求头（可选 JSON）
              </label>
              <textarea
                id="profile-headers"
                className="ac-textarea ac-code-textarea"
                placeholder='{"HTTP-Referer": "https://example.com", "X-Title": "AiChan Translate"}'
                value={headersDraft}
                onChange={(e) => {
                  setHeadersDraft(e.target.value);
                  if (headersError) {
                    const check = parseCustomHeadersJson(e.target.value);
                    setHeadersError(check.ok ? null : check.error);
                  }
                }}
                onBlur={() => void handleHeadersBlur()}
              />
              {headersError ? (
                <span className="ac-error-text">{headersError}</span>
              ) : (
                <span className="ac-hint">
                  失焦自动校验并保存；OpenRouter / 自建反代常用
                </span>
              )}
            </div>
          </div>

          {/* Connection Test Bar */}
          <div className="ac-test-bar">
            <button
              type="button"
              className="ac-btn ac-btn-primary"
              disabled={testing}
              onClick={() => void handleTestConnection()}
            >
              {testing ? (
                <>
                  <Loader2 size={15} className="ac-spin" />
                  测试连接中…
                </>
              ) : (
                <>
                  <Radio size={15} />
                  测试连接
                </>
              )}
            </button>
            <span className="ac-hint">
              将发送一句轻量样例文本检验密钥、模型与网络连通性
            </span>
          </div>

          {testResult ? (
            <div
              className={`ac-test-result${testResult.ok ? ' is-ok' : ' is-err'}`}
              role="status"
            >
              <div className="ac-test-result-head">
                {testResult.ok ? (
                  <CheckCircle2 size={16} />
                ) : (
                  <XCircle size={16} />
                )}
                <strong>{testResult.message}</strong>
                {testResult.latencyMs > 0 ? (
                  <span className="ac-latency-badge">{testResult.latencyMs} ms</span>
                ) : null}
              </div>
              {testResult.sampleOutput ? (
                <div className="ac-test-sample">
                  <span className="ac-hint">样例译文：</span>
                  <span>{testResult.sampleOutput}</span>
                </div>
              ) : null}
              {testResult.error ? (
                <pre className="ac-test-error">{testResult.error}</pre>
              ) : null}
            </div>
          ) : null}
        </SectionCard>
      </div>
    </div>
  );
}
