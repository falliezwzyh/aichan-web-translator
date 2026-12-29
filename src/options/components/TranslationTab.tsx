import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  BookMarked,
  Download,
  ExternalLink,
  Globe,
  Keyboard,
  Layers,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  TextCursorInput,
  Trash2,
  Upload,
} from 'lucide-react';
import { SectionCard, ToggleSwitch } from '@/components/Primitives';
import { openShortcutsPage } from '@/components/storageClient';
import {
  DEFAULT_IGNORE_SELECTORS,
  DEFAULT_SYSTEM_PROMPT,
  LANGUAGE_MAP,
  LANGUAGES,
} from '@/shared/constants';
import { SPECIAL_SITE_RULES } from '@/shared/specialRules';
import type {
  ExtensionConfig,
  GlossaryEntry,
  LanguageCode,
  SiteRuleAction,
} from '@/shared/types';
import { downloadTextFile, parseGlossaryJson } from '../configBackup';

export interface TranslationTabProps {
  config: ExtensionConfig;
  onSavePatch: (patch: Partial<ExtensionConfig>, toastMsg?: string) => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

export function TranslationTab({
  config,
  onSavePatch,
  onNotify,
}: TranslationTabProps) {
  const [termSource, setTermSource] = useState('');
  const [termTarget, setTermTarget] = useState('');
  const [termNote, setTermNote] = useState('');
  const [termSearch, setTermSearch] = useState('');
  const [rulePattern, setRulePattern] = useState('');
  const [ruleAction, setRuleAction] = useState<SiteRuleAction>('auto');
  const [selectorsDraft, setSelectorsDraft] = useState(() =>
    config.ignoreSelectors.join('\n'),
  );
  const glossaryFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSelectorsDraft(config.ignoreSelectors.join('\n'));
  }, [config.ignoreSelectors]);

  const filteredGlossary = useMemo(() => {
    const q = termSearch.trim().toLowerCase();
    if (!q) return config.glossary;
    return config.glossary.filter(
      (g) =>
        g.source.toLowerCase().includes(q) ||
        g.target.toLowerCase().includes(q) ||
        (g.note ?? '').toLowerCase().includes(q),
    );
  }, [config.glossary, termSearch]);

  const handleAddTerm = async () => {
    const source = termSource.trim();
    const target = termTarget.trim();
    if (!source || !target) {
      onNotify('请填写原文术语与目标译法', 'error');
      return;
    }
    const entry: GlossaryEntry = {
      id: `term-${Date.now().toString(36)}`,
      source,
      target,
      enabled: true,
      ...(termNote.trim() ? { note: termNote.trim() } : {}),
    };
    setTermSource('');
    setTermTarget('');
    setTermNote('');
    await onSavePatch(
      { glossary: [entry, ...config.glossary] },
      `已添加术语「${source} → ${target}」`,
    );
  };

  const handleToggleTerm = async (id: string, enabled: boolean) => {
    await onSavePatch({
      glossary: config.glossary.map((g) => (g.id === id ? { ...g, enabled } : g)),
    });
  };

  const handleDeleteTerm = async (id: string) => {
    await onSavePatch(
      { glossary: config.glossary.filter((g) => g.id !== id) },
      '已删除术语',
    );
  };

  const handleExportGlossary = () => {
    downloadTextFile(
      'aichan-glossary.json',
      JSON.stringify(config.glossary, null, 2),
    );
    onNotify(`已导出 ${config.glossary.length} 条术语`, 'success');
  };

  const handleImportGlossary = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const parsed = parseGlossaryJson(text);
    if (!parsed.ok) {
      onNotify(parsed.error, 'error');
      return;
    }
    const existingKeys = new Set(config.glossary.map((g) => g.source.toLowerCase()));
    const fresh = parsed.entries.filter(
      (g) => !existingKeys.has(g.source.toLowerCase()),
    );
    await onSavePatch(
      { glossary: [...fresh, ...config.glossary] },
      `已导入 ${fresh.length} 条新术语（忽略 ${parsed.entries.length - fresh.length} 条重复）`,
    );
  };

  const handleAddRule = async () => {
    const pattern = rulePattern.trim();
    if (!pattern) {
      onNotify('请输入域名或通配规则（如 *.github.com）', 'error');
      return;
    }
    const filtered = config.siteRules.filter(
      (r) => r.pattern.toLowerCase() !== pattern.toLowerCase(),
    );
    setRulePattern('');
    await onSavePatch(
      { siteRules: [{ pattern, action: ruleAction }, ...filtered] },
      `已保存站点规则：${pattern}`,
    );
  };

  const handleDeleteRule = async (pattern: string) => {
    await onSavePatch(
      { siteRules: config.siteRules.filter((r) => r.pattern !== pattern) },
      `已移除规则：${pattern}`,
    );
  };

  const handleSaveSelectors = async () => {
    const list = selectorsDraft
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    await onSavePatch({ ignoreSelectors: list }, `已保存 ${list.length} 条忽略选择器`);
  };

  const handleResetSelectors = async () => {
    const defaults = [...DEFAULT_IGNORE_SELECTORS];
    setSelectorsDraft(defaults.join('\n'));
    await onSavePatch({ ignoreSelectors: defaults }, '已恢复默认忽略选择器');
  };

  const defaultLangShort =
    LANGUAGE_MAP[config.defaultTargetLang]?.shortLabel ?? config.defaultTargetLang;
  const reverseLangShort =
    LANGUAGE_MAP[config.reverseTargetLang]?.shortLabel ?? config.reverseTargetLang;

  return (
    <div className="ac-tab-stack">
      {/* Smart Bidirectional Language Defaults */}
      <SectionCard
        title="智能双向语言设置"
        description="打开外语网页时自动译为默认目标语言；若网页本身已是默认目标语言，则自动反向译为反向目标语言。"
        icon={<Globe size={16} />}
      >
        <div className="ac-form-grid">
          <div className="ac-field">
            <label htmlFor="default-target-lang" className="ac-label">
              默认目标语言（外语网页 →）
            </label>
            <select
              id="default-target-lang"
              className="ac-select"
              value={config.defaultTargetLang}
              onChange={(e) =>
                void onSavePatch({ defaultTargetLang: e.target.value as LanguageCode })
              }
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

          <div className="ac-field">
            <label htmlFor="reverse-target-lang" className="ac-label">
              反向目标语言（中文网页 →）
            </label>
            <select
              id="reverse-target-lang"
              className="ac-select"
              value={config.reverseTargetLang}
              onChange={(e) =>
                void onSavePatch({ reverseTargetLang: e.target.value as LanguageCode })
              }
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
        </div>
      </SectionCard>

      {/* Input Box Triple-Space In-Place Translation */}
      <SectionCard
        title="输入框三连空格就地翻译"
        description="在任意网页输入框中连续按 3 次空格即可就地替换译文，无需切出当前页面。"
        icon={<TextCursorInput size={16} />}
      >
        <div className="ac-setting-rows">
          <div className="ac-setting-row">
            <div>
              <div className="ac-setting-title">启用输入框连按 3 次空格翻译</div>
              <div className="ac-setting-desc">
                支持 <code className="ac-inline-code">&lt;input&gt;</code>、
                <code className="ac-inline-code">&lt;textarea&gt;</code> 与{' '}
                <code className="ac-inline-code">contenteditable</code>；翻译中可按{' '}
                <kbd className="ac-kbd">Esc</kbd> 取消，完成后支持一键撤销。
              </div>
            </div>
            <ToggleSwitch
              id="enable-input-translate"
              checked={config.enableInputTranslate}
              ariaLabel="启用输入框连按 3 次空格翻译"
              onChange={(checked) => void onSavePatch({ enableInputTranslate: checked })}
            />
          </div>

          <div
            className={`ac-input-translate-lang-row${
              config.enableInputTranslate ? '' : ' is-disabled'
            }`}
          >
            <div className="ac-field">
              <label htmlFor="input-translate-target-lang" className="ac-label">
                输入框翻译目标语言
              </label>
              <select
                id="input-translate-target-lang"
                className="ac-select"
                disabled={!config.enableInputTranslate}
                value={config.inputTranslateTargetLang}
                onChange={(e) =>
                  void onSavePatch({
                    inputTranslateTargetLang: e.target.value as LanguageCode | 'auto',
                  })
                }
              >
                <option value="auto">
                  {`智能双向（${defaultLangShort}→${reverseLangShort} / 外语→${defaultLangShort}）`}
                </option>
                {LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name === lang.nativeName
                      ? lang.name
                      : `${lang.name}（${lang.nativeName}）`}
                  </option>
                ))}
              </select>
              <span className="ac-hint">
                选择「智能双向」时将自动跟随上方默认/反向目标语言设置。
              </span>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* Custom System Prompt */}
      <SectionCard
        title="自定义翻译提示词（System Prompt）"
        description="留空时使用内置专业提示词。如需定制语气或领域风格，请保留占位符与 XML 标签约束。"
        icon={<Sparkles size={16} />}
        action={
          <button
            type="button"
            className="ac-btn ac-btn-secondary ac-btn-sm"
            onClick={() =>
              void onSavePatch({ customPrompt: '' }, '已恢复默认系统提示词')
            }
          >
            <RotateCcw size={13} />
            恢复默认
          </button>
        }
      >
        <div className="ac-field">
          <textarea
            className="ac-textarea"
            style={{ minHeight: 132 }}
            placeholder={DEFAULT_SYSTEM_PROMPT}
            value={config.customPrompt}
            onChange={(e) => void onSavePatch({ customPrompt: e.target.value })}
          />
          <span className="ac-hint">
            引擎会自动附加 <code className="ac-inline-code">&lt;t id="N"&gt;</code>{' '}
            批次结构与术语表，请勿指示模型输出 Markdown 代码块或寒暄解释；保留{' '}
            <code className="ac-inline-code">{'{{0}}'}</code> 等内联占位符。
          </span>
        </div>
      </SectionCard>

      {/* Glossary Manager */}
      <SectionCard
        title="术语表 Glossary"
        description="仅向模型注入当前批次命中的启用词条，既提升专有名词一致性又节省 Token。"
        icon={<BookMarked size={16} />}
        action={
          <div className="ac-inline-actions">
            <input
              ref={glossaryFileRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={(e) => void handleImportGlossary(e)}
            />
            <button
              type="button"
              className="ac-btn ac-btn-secondary ac-btn-sm"
              onClick={() => glossaryFileRef.current?.click()}
            >
              <Upload size={13} />
              导入 JSON
            </button>
            <button
              type="button"
              className="ac-btn ac-btn-secondary ac-btn-sm"
              onClick={handleExportGlossary}
            >
              <Download size={13} />
              导出 JSON
            </button>
          </div>
        }
      >
        <div className="ac-glossary-add-row">
          <input
            className="ac-input"
            type="text"
            placeholder="原文术语（如 Transformer）"
            value={termSource}
            onChange={(e) => setTermSource(e.target.value)}
          />
          <input
            className="ac-input"
            type="text"
            placeholder="目标译法（如 Transformer 架构）"
            value={termTarget}
            onChange={(e) => setTermTarget(e.target.value)}
          />
          <input
            className="ac-input"
            type="text"
            placeholder="备注（可选）"
            value={termNote}
            onChange={(e) => setTermNote(e.target.value)}
          />
          <button
            type="button"
            className="ac-btn ac-btn-primary"
            onClick={() => void handleAddTerm()}
          >
            <Plus size={14} />
            添加
          </button>
        </div>

        <div className="ac-search-bar">
          <Search size={14} />
          <input
            type="text"
            placeholder={`搜索术语（共 ${config.glossary.length} 条）`}
            value={termSearch}
            onChange={(e) => setTermSearch(e.target.value)}
          />
        </div>

        {filteredGlossary.length === 0 ? (
          <div className="ac-empty-box">
            {config.glossary.length === 0
              ? '暂无术语词条，上方添加或导入 JSON 即可生效。'
              : '未匹配到符合关键词的术语。'}
          </div>
        ) : (
          <div className="ac-table-list">
            {filteredGlossary.map((entry) => (
              <div key={entry.id} className="ac-glossary-row">
                <ToggleSwitch
                  checked={entry.enabled}
                  ariaLabel={`启用术语 ${entry.source}`}
                  onChange={(checked) => void handleToggleTerm(entry.id, checked)}
                />
                <div className="ac-glossary-pair">
                  <strong>{entry.source}</strong>
                  <span className="ac-hint">→</span>
                  <span>{entry.target}</span>
                  {entry.note ? <span className="ac-chip">{entry.note}</span> : null}
                </div>
                <button
                  type="button"
                  className="ac-icon-btn"
                  aria-label={`删除术语 ${entry.source}`}
                  onClick={() => void handleDeleteTerm(entry.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {/* Built-in Special Site Rules */}
      <SectionCard
        title={`站点专属适配规则（内置 ${SPECIAL_SITE_RULES.length} 站）`}
        description="针对高频技术与内容站点启用精准正文选择器、噪声过滤与逐块语言识别。"
        icon={<Layers size={16} />}
      >
        <div className="ac-setting-rows">
          <div className="ac-setting-row">
            <div>
              <div className="ac-setting-title">启用内置站点专属规则</div>
              <div className="ac-setting-desc">
                为 GitHub、X / Twitter、Reddit、Artificial Analysis 等站点提供精准选择器、
                UI/作者名/代码块噪声过滤与逐块语言检测。
              </div>
            </div>
            <ToggleSwitch
              id="enable-special-rules"
              checked={config.enableSpecialRules}
              ariaLabel="启用内置站点专属规则"
              onChange={(checked) => void onSavePatch({ enableSpecialRules: checked })}
            />
          </div>
        </div>

        <div
          className={`ac-special-sites-strip${
            config.enableSpecialRules ? '' : ' is-disabled'
          }`}
          aria-label="已内置适配的站点列表"
        >
          {SPECIAL_SITE_RULES.map((rule) => (
            <span
              key={rule.id}
              className="ac-special-site-chip"
              title={rule.description ?? rule.name}
            >
              <span className="ac-special-site-dot" aria-hidden="true" />
              <span>{rule.name}</span>
            </span>
          ))}
        </div>
      </SectionCard>

      {/* Site Rules */}
      <SectionCard
        title="站点规则"
        description="按从上到下的顺序匹配域名或通配模式（如 *.github.com、x.com）。"
        icon={<ShieldCheck size={16} />}
      >
        <div className="ac-rule-add-row">
          <input
            className="ac-input"
            type="text"
            placeholder="输入域名或通配符，例如 *.github.com"
            value={rulePattern}
            onChange={(e) => setRulePattern(e.target.value)}
          />
          <select
            className="ac-select"
            style={{ width: 140 }}
            aria-label="站点规则动作"
            value={ruleAction}
            onChange={(e) => setRuleAction(e.target.value as SiteRuleAction)}
          >
            <option value="auto">自动翻译</option>
            <option value="disable">禁用本站</option>
            <option value="normal">默认手动</option>
          </select>
          <button
            type="button"
            className="ac-btn ac-btn-primary"
            onClick={() => void handleAddRule()}
          >
            <Plus size={14} />
            添加
          </button>
        </div>

        {config.siteRules.length === 0 ? (
          <div className="ac-empty-box">暂无自定义站点规则，所有站点默认手动触发翻译。</div>
        ) : (
          <div className="ac-table-list">
            {config.siteRules.map((rule) => (
              <div key={rule.pattern} className="ac-rule-row">
                <code className="ac-inline-code">{rule.pattern}</code>
                <span className="ac-chip">
                  {rule.action === 'auto'
                    ? '自动翻译'
                    : rule.action === 'disable'
                      ? '禁用本站'
                      : '默认'}
                </span>
                <button
                  type="button"
                  className="ac-icon-btn"
                  aria-label={`删除规则 ${rule.pattern}`}
                  onClick={() => void handleDeleteRule(rule.pattern)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {/* Ignore Selectors */}
      <SectionCard
        title="忽略 CSS 选择器"
        description="每行一条 CSS 选择器，匹配元素及其子节点将跳过翻译（如代码块、公式、导航按钮）。"
        icon={<ShieldCheck size={16} />}
        action={
          <div className="ac-inline-actions">
            <button
              type="button"
              className="ac-btn ac-btn-secondary ac-btn-sm"
              onClick={() => void handleResetSelectors()}
            >
              <RotateCcw size={13} />
              恢复默认
            </button>
            <button
              type="button"
              className="ac-btn ac-btn-primary ac-btn-sm"
              onClick={() => void handleSaveSelectors()}
            >
              保存选择器
            </button>
          </div>
        }
      >
        <textarea
          className="ac-textarea ac-code-textarea"
          style={{ minHeight: 160 }}
          value={selectorsDraft}
          onChange={(e) => setSelectorsDraft(e.target.value)}
        />
      </SectionCard>

      {/* Shortcuts */}
      <SectionCard
        title="全局快捷键"
        description="可在浏览器扩展快捷键设置页面自由改绑按键组合。"
        icon={<Keyboard size={16} />}
        action={
          <button
            type="button"
            className="ac-btn ac-btn-secondary ac-btn-sm"
            onClick={() => {
              const ok = openShortcutsPage();
              if (!ok) {
                onNotify('请在 Chrome 地址栏访问 chrome://extensions/shortcuts', 'info');
              }
            }}
          >
            <ExternalLink size={13} />
            自定义快捷键
          </button>
        }
      >
        <div className="ac-shortcut-grid">
          <div className="ac-shortcut-card">
            <kbd className="ac-kbd">Alt+T</kbd>
            <div>
              <strong>翻译 / 恢复原文</strong>
              <p className="ac-hint">一键切换当前网页双语翻译状态</p>
            </div>
          </div>
          <div className="ac-shortcut-card">
            <kbd className="ac-kbd">Alt+R</kbd>
            <div>
              <strong>循环切换显示模式</strong>
              <p className="ac-hint">双语对照 → 仅译文 → 原文</p>
            </div>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}
