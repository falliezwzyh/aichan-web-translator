import { Check, Languages, MousePointerClick, Palette, Sparkles } from 'lucide-react';
import {
  AvatarMoodBadge,
  SectionCard,
  SkinPill,
  SkinSwatchBar,
  ToggleSwitch,
} from '@/components/Primitives';
import {
  MOOD_ORDER,
  TRANSLATION_STYLE_OPTIONS,
  getActiveProfile,
  getSkinForConfig,
  getSkinMoodLabel,
  resolveAssetUrl,
} from '@/components/theme';
import { SKIN_LIST, resolveActiveSkin } from '@/shared/skins';
import type { ExtensionConfig, HoverKey, SkinId, TranslationStyle } from '@/shared/types';

export interface SkinsTabProps {
  config: ExtensionConfig;
  onSavePatch: (patch: Partial<ExtensionConfig>, toastMsg?: string) => Promise<void>;
}

const MAPPING_SUMMARY: { label: string; skinId: SkinId }[] = [
  { label: 'Gemini API', skinId: 'gemini' },
  { label: 'DeepSeek', skinId: 'deepseek' },
  { label: 'Claude', skinId: 'claude' },
  { label: 'OpenAI GPT', skinId: 'gpt' },
  { label: '通义 Qwen', skinId: 'qwen' },
  { label: 'Kimi Moonshot', skinId: 'kimi' },
  { label: 'Grok xAI', skinId: 'grok' },
  { label: 'Llama / Muse', skinId: 'muse' },
];

export function SkinsTab({ config, onSavePatch }: SkinsTabProps) {
  const activeProfile = getActiveProfile(config);
  const currentSkin = getSkinForConfig(config);
  const autoResolvedSkin = resolveActiveSkin(
    { manualSkinId: config.manualSkinId, followApiSkin: true },
    activeProfile ?? null,
  );

  const handleSelectSkin = async (skinId: SkinId) => {
    await onSavePatch(
      { manualSkinId: skinId, followApiSkin: false },
      `已切换为手动皮肤：${SKIN_LIST.find((s) => s.id === skinId)?.shortName ?? skinId}`,
    );
  };

  return (
    <div className="ac-tab-stack">
      {/* Follow API Skin Banner */}
      <SectionCard
        title="跟随当前 API 自动变身"
        description="开启后，切换模型或 API 接口时，弹窗、悬浮球与划词卡片会自动化身对应 AI 娘。"
        icon={<Sparkles size={16} />}
        action={
          <ToggleSwitch
            checked={config.followApiSkin}
            ariaLabel="跟随当前 API 自动变身"
            onChange={(checked) =>
              void onSavePatch(
                { followApiSkin: checked },
                checked ? '已开启跟随 API 自动变身' : '已切换为手动固定皮肤',
              )
            }
          />
        }
      >
        <div className="ac-follow-status-row">
          <div className="ac-follow-current-note">
            <span>当前启用接口：</span>
            <strong>{activeProfile?.name ?? '未选择'}</strong>
            <span>（{activeProfile?.model || '未填模型'}）</span>
            <span aria-hidden="true">→</span>
            <SkinPill
              skin={autoResolvedSkin}
              suffix={config.followApiSkin ? '生效中' : '自动目标'}
            />
          </div>
        </div>
        <div className="ac-mapping-chips">
          {MAPPING_SUMMARY.map((item) => {
            const target = SKIN_LIST.find((s) => s.id === item.skinId);
            if (!target) return null;
            return (
              <span key={item.label} className="ac-mapping-chip">
                <span
                  className="ac-skin-pill-dot"
                  style={{ background: target.palette.gradient }}
                />
                <span>{item.label}</span>
                <span className="ac-hint">→ {target.shortName}</span>
              </span>
            );
          })}
        </div>
      </SectionCard>

      {/* 9-Skin Visual Card Grid */}
      <SectionCard
        title="9 套主题皮肤"
        description="点击任意卡片即可立即预览并应用（同时切换为手动锁定模式，随时可重新开启跟随 API）。"
        icon={<Palette size={16} />}
        action={<SkinPill skin={currentSkin} suffix="当前预览" />}
      >
        <div className="ac-skin-grid">
          {SKIN_LIST.map((skin) => {
            const isActiveSkin = currentSkin.id === skin.id;
            const isManualSelected = config.manualSkinId === skin.id;
            const heroUrl = resolveAssetUrl(skin.assets.hero ?? skin.assets.avatar);
            return (
              <button
                key={skin.id}
                type="button"
                className={`ac-skin-card${isActiveSkin ? ' is-active' : ''}`}
                style={{
                  borderColor: isActiveSkin ? skin.palette.primary : undefined,
                  background: skin.isDark ? skin.palette.surface : undefined,
                  color: skin.isDark ? skin.palette.text : undefined,
                }}
                onClick={() => void handleSelectSkin(skin.id)}
              >
                <div
                  className="ac-skin-card-stage"
                  style={{ background: skin.palette.gradient }}
                >
                  {heroUrl ? (
                    <img
                      src={heroUrl}
                      alt={skin.name}
                      className="ac-skin-card-hero"
                      loading="lazy"
                    />
                  ) : (
                    <div className="ac-skin-card-minimal">
                      <Languages size={34} />
                      <span>自适应明暗</span>
                    </div>
                  )}

                  <div className="ac-skin-card-badges">
                    {skin.isDark ? (
                      <span className="ac-skin-stage-tag">暗夜</span>
                    ) : null}
                    {isActiveSkin ? (
                      <span
                        className="ac-skin-stage-tag is-selected"
                        style={{
                          background: skin.palette.primary,
                          color: skin.palette.primaryText,
                        }}
                      >
                        <Check size={11} />
                        {config.followApiSkin ? '当前生效' : '已选用'}
                      </span>
                    ) : isManualSelected ? (
                      <span className="ac-skin-stage-tag">手动默认</span>
                    ) : null}
                  </div>
                </div>

                <div className="ac-skin-card-body">
                  <div className="ac-skin-card-title-row">
                    <span className="ac-skin-card-name">{skin.shortName}</span>
                    <SkinSwatchBar skin={skin} />
                  </div>
                  <p
                    className="ac-skin-card-tagline"
                    style={{ color: skin.isDark ? skin.palette.textMuted : undefined }}
                  >
                    {skin.tagline}
                  </p>

                  {skin.id !== 'minimal' ? (
                    <div
                      className="ac-mood-strip"
                      aria-label={`${skin.shortName} 表情预览`}
                      style={{
                        borderTopColor: skin.isDark ? skin.palette.border : undefined,
                      }}
                    >
                      {MOOD_ORDER.map((mood) => (
                        <div
                          key={mood}
                          className="ac-mood-mini"
                          style={{
                            color: skin.isDark ? skin.palette.textMuted : undefined,
                          }}
                        >
                          <AvatarMoodBadge
                            skin={skin}
                            mood={mood}
                            size={30}
                            round
                            showMoodDot={false}
                          />
                          <span>{getSkinMoodLabel(mood)}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="ac-mood-strip is-minimal">
                      <span>无角色立绘 · 随系统 prefers-color-scheme 自动切换明暗</span>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </SectionCard>

      {/* Live Translation Style Preview */}
      <SectionCard
        title="译文样式实时预览"
        description="调整双语译文的视觉风格、字号比例与透明度，右侧样例会即时响应。"
        icon={<Languages size={16} />}
      >
        <div className="ac-style-editor-grid">
          <div className="ac-style-controls">
            <div className="ac-field">
              <span className="ac-label">双语显示风格</span>
              <div className="ac-style-option-list">
                {TRANSLATION_STYLE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`ac-style-option-btn${config.translationStyle === opt.value ? ' is-active' : ''}`}
                    onClick={() =>
                      void onSavePatch({ translationStyle: opt.value as TranslationStyle })
                    }
                  >
                    <strong>{opt.label}</strong>
                    <span>{opt.description}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="ac-field">
              <div className="ac-label-row">
                <label htmlFor="style-fontscale" className="ac-label">
                  译文字号比例
                </label>
                <span className="ac-value-badge">
                  {Math.round(config.fontScale * 100)}%
                </span>
              </div>
              <input
                id="style-fontscale"
                className="ac-range"
                type="range"
                min={0.75}
                max={1.35}
                step={0.05}
                value={config.fontScale}
                onChange={(e) =>
                  void onSavePatch({ fontScale: Number(e.target.value) })
                }
              />
            </div>

            <div className="ac-field">
              <div className="ac-label-row">
                <label htmlFor="style-opacity" className="ac-label">
                  译文透明度
                </label>
                <span className="ac-value-badge">
                  {Math.round(config.opacity * 100)}%
                </span>
              </div>
              <input
                id="style-opacity"
                className="ac-range"
                type="range"
                min={0.45}
                max={1}
                step={0.05}
                value={config.opacity}
                onChange={(e) =>
                  void onSavePatch({ opacity: Number(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="ac-preview-paper">
            <div className="ac-preview-paper-label">网页双语渲染效果模拟</div>
            <p className="ac-preview-source">
              Good translations preserve not only the literal meaning of a sentence,
              but also the rhythm, voice, and nuance intended by its author.
            </p>
            <p
              className={`ac-preview-trans is-style-${config.translationStyle}`}
              style={{
                fontSize: `${(14.5 * config.fontScale).toFixed(1)}px`,
                opacity: config.opacity,
              }}
            >
              优秀的译文不仅保留句子的字面含义，更传递出作者原有的节奏、语气与细腻情感。
            </p>
            <p className="ac-preview-source" style={{ marginTop: 14 }}>
              Hover over the blurred block when using “模糊揭晓” to reveal the translation
              for effortless language immersion.
            </p>
            <p
              className={`ac-preview-trans is-style-${config.translationStyle}`}
              style={{
                fontSize: `${(14.5 * config.fontScale).toFixed(1)}px`,
                opacity: config.opacity,
              }}
            >
              使用「模糊揭晓」样式时，将鼠标悬停在译文区域即可显现，轻松沉浸练习外语阅读。
            </p>
          </div>
        </div>
      </SectionCard>

      {/* Interaction Settings */}
      <SectionCard
        title="页面交互设置"
        description="定制悬浮球、悬停速译与划词查译触发方式。"
        icon={<MousePointerClick size={16} />}
      >
        <div className="ac-setting-rows">
          <div className="ac-setting-row">
            <div>
              <div className="ac-setting-title">显示页边悬浮球</div>
              <div className="ac-setting-desc">
                在网页侧边展示可拖拽 AI 娘表情球，实时反映翻译进度并可快速切换模式。
              </div>
            </div>
            <ToggleSwitch
              checked={config.showFloatingBall}
              ariaLabel="显示页边悬浮球"
              onChange={(checked) => void onSavePatch({ showFloatingBall: checked })}
            />
          </div>

          <div className="ac-setting-row">
            <div>
              <div className="ac-setting-title">划词翻译气泡</div>
              <div className="ac-setting-desc">
                选中单词或句子后在选区旁弹出小图标，点击查看释义、例句并支持替换输入框文本。
              </div>
            </div>
            <ToggleSwitch
              checked={config.enableSelectionPopup}
              ariaLabel="启用划词翻译气泡"
              onChange={(checked) =>
                void onSavePatch({ enableSelectionPopup: checked })
              }
            />
          </div>

          <div className="ac-setting-row">
            <div>
              <div className="ac-setting-title">悬停单段速译修饰键</div>
              <div className="ac-setting-desc">
                按住指定按键并将鼠标悬停于段落上，即可单独翻译或收起该段落。
              </div>
            </div>
            <select
              className="ac-select"
              style={{ width: 160 }}
              aria-label="悬停单段速译修饰键"
              value={config.hoverKey}
              onChange={(e) =>
                void onSavePatch({ hoverKey: e.target.value as HoverKey })
              }
            >
              <option value="alt">Alt / Option 键</option>
              <option value="shift">Shift 键</option>
              <option value="ctrl">Ctrl / Control 键</option>
              <option value="none">禁用悬停翻译</option>
            </select>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}
