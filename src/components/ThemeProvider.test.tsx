import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Options } from '@/options/Options';
import { parseImportedConfig } from '@/options/configBackup';
import { Popup } from '@/popup/Popup';
import { DEFAULT_CONFIG } from '@/shared/constants';
import { SKINS } from '@/shared/skins';
import { SPECIAL_SITE_RULES } from '@/shared/specialRules';
import { ThemeProvider } from './ThemeProvider';

// Silence React 19 act environment warnings
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  vi.stubGlobal('chrome', undefined);
  window.localStorage.clear();
  window.location.hash = '';
});

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-skin');
  document.documentElement.removeAttribute('data-dark');
  vi.unstubAllGlobals();
});

describe('ThemeProvider & UI standalone rendering', () => {
  it('applies skin data attributes and CSS variables on root and documentElement', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <ThemeProvider skin={SKINS.grok}>
          <span>Grok Dark</span>
        </ThemeProvider>,
      );
    });

    const themeEl = container.querySelector('.ac-theme-root') as HTMLElement;
    expect(themeEl.dataset.skin).toBe('grok');
    expect(themeEl.dataset.dark).toBe('true');
    expect(document.documentElement.getAttribute('data-skin')).toBe('grok');
    expect(document.documentElement.style.getPropertyValue('--ac-primary')).toBe(
      SKINS.grok.palette.primary,
    );

    await act(async () => {
      root.unmount();
    });
  });

  it('renders Popup cleanly in standalone non-extension preview mode', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<Popup />);
    });

    expect(container.textContent).toContain('翻译本页');
    expect(container.textContent).toContain('双语对照');
    expect(container.textContent).toContain('仅译文');
    expect(container.textContent).toContain('原文');
    expect(container.textContent).toContain('Alt+T');

    await act(async () => {
      root.unmount();
    });
  });

  it('renders Options cleanly across default API and Skins tabs', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<Options />);
    });

    expect(container.textContent).toContain('API 接口配置');
    expect(container.textContent).toContain('测试连接');

    const skinsBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('皮肤与外观'),
    );
    expect(skinsBtn).toBeTruthy();

    await act(async () => {
      skinsBtn?.click();
    });

    expect(container.textContent).toContain('跟随当前 API 自动变身');
    expect(container.textContent).toContain('9 套主题皮肤');
    expect(container.textContent).toContain('Grok');
    expect(container.textContent).toContain('极简');

    await act(async () => {
      root.unmount();
    });
  });

  it('guards Popup PAGE_STATUS_UPDATE via sender.tab.id, disables CTA while translating, and deduplicates lang label', async () => {
    let runtimeListener:
      | ((msg: unknown, sender?: chrome.runtime.MessageSender) => void)
      | undefined;

    vi.stubGlobal('chrome', {
      tabs: {
        query: vi.fn(async () => [{ id: 10, url: 'https://example.com' }]),
      },
      runtime: {
        onMessage: {
          addListener: vi.fn((fn) => {
            runtimeListener = fn;
          }),
          removeListener: vi.fn(),
        },
        sendMessage: vi.fn((_msg, cb) => cb?.({ ok: false })),
      },
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<Popup />);
    });

    // Deduplicated Chinese language label
    expect(container.textContent).toContain('简体中文');
    expect(container.textContent).not.toContain('简体中文（简体中文）');

    // Update from another tab (sender.tab.id !== 10, payload.tabId omitted) must be ignored
    await act(async () => {
      runtimeListener?.(
        {
          type: 'PAGE_STATUS_UPDATE',
          payload: {
            url: 'https://other.example.com',
            state: 'translating',
            mode: 'bilingual',
            targetLang: 'zh-CN',
            translatedCount: 1,
            totalCount: 5,
            pendingCount: 4,
            errorCount: 0,
            mood: 'translating',
          },
        },
        { tab: { id: 99 } } as chrome.runtime.MessageSender,
      );
    });

    const ctaBefore = container.querySelector('.ac-popup-primary-btn') as HTMLButtonElement;
    expect(ctaBefore.disabled).toBe(false);

    // Update from active tab (sender.tab.id === 10) must apply and disable CTA
    await act(async () => {
      runtimeListener?.(
        {
          type: 'PAGE_STATUS_UPDATE',
          payload: {
            url: 'https://example.com',
            state: 'translating',
            mode: 'bilingual',
            targetLang: 'zh-CN',
            translatedCount: 2,
            totalCount: 5,
            pendingCount: 3,
            errorCount: 0,
            mood: 'translating',
          },
        },
        { tab: { id: 10 } } as chrome.runtime.MessageSender,
      );
    });

    const ctaAfter = container.querySelector('.ac-popup-primary-btn') as HTMLButtonElement;
    expect(ctaAfter.disabled).toBe(true);
    expect(container.textContent).toContain('已译 2/5');

    await act(async () => {
      root.unmount();
    });
  });

  it('renders v1.1 special rules and input translate sections in Options TranslationTab', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<Options />);
    });

    const translationBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('翻译与规则'),
    );
    expect(translationBtn).toBeTruthy();

    await act(async () => {
      translationBtn?.click();
    });

    expect(container.textContent).toContain(`内置 ${SPECIAL_SITE_RULES.length} 站`);
    expect(container.textContent).toContain('启用内置站点专属规则');
    for (const rule of SPECIAL_SITE_RULES) {
      expect(container.textContent).toContain(rule.name);
    }

    expect(container.textContent).toContain('输入框三连空格就地翻译');
    expect(container.textContent).toContain('启用输入框连按 3 次空格翻译');

    const inputLangSelect = container.querySelector(
      '#input-translate-target-lang',
    ) as HTMLSelectElement;
    expect(inputLangSelect).toBeTruthy();
    expect(inputLangSelect.disabled).toBe(false);
    expect(inputLangSelect.options[0].value).toBe('auto');
    expect(inputLangSelect.options[0].text).toContain('智能双向（简中→EN / 外语→简中）');
    expect(container.textContent).not.toContain('简体中文（简体中文）');

    // Toggle input translate off -> select becomes disabled
    const inputToggle = container.querySelector('#enable-input-translate') as HTMLButtonElement;
    await act(async () => {
      inputToggle.click();
    });
    expect(inputLangSelect.disabled).toBe(true);

    // Toggle special rules off -> chip strip gets dimmed class
    const specialToggle = container.querySelector('#enable-special-rules') as HTMLButtonElement;
    await act(async () => {
      specialToggle.click();
    });
    const strip = container.querySelector('.ac-special-sites-strip');
    expect(strip?.classList.contains('is-disabled')).toBe(true);

    await act(async () => {
      root.unmount();
    });
  });

  it('parses and validates v1.1 fields in parseImportedConfig', () => {
    const valid = parseImportedConfig(
      JSON.stringify({
        format: 'aichan-translate-config',
        version: 1,
        config: {
          enableSpecialRules: false,
          enableInputTranslate: false,
          inputTranslateTargetLang: 'ja',
        },
      }),
      DEFAULT_CONFIG,
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.config.enableSpecialRules).toBe(false);
      expect(valid.config.enableInputTranslate).toBe(false);
      expect(valid.config.inputTranslateTargetLang).toBe('ja');
    }

    const fallback = parseImportedConfig(
      JSON.stringify({
        format: 'aichan-translate-config',
        version: 1,
        config: {
          enableSpecialRules: 'yes',
          enableInputTranslate: 1,
          inputTranslateTargetLang: 'invalid-lang',
        },
      }),
      DEFAULT_CONFIG,
    );
    expect(fallback.ok).toBe(true);
    if (fallback.ok) {
      expect(fallback.config.enableSpecialRules).toBe(DEFAULT_CONFIG.enableSpecialRules);
      expect(fallback.config.enableInputTranslate).toBe(DEFAULT_CONFIG.enableInputTranslate);
      expect(fallback.config.inputTranslateTargetLang).toBe(
        DEFAULT_CONFIG.inputTranslateTargetLang,
      );
    }

    const autoLang = parseImportedConfig(
      JSON.stringify({
        format: 'aichan-translate-config',
        version: 1,
        config: {
          inputTranslateTargetLang: 'auto',
        },
      }),
      { ...DEFAULT_CONFIG, inputTranslateTargetLang: 'en' },
    );
    expect(autoLang.ok).toBe(true);
    if (autoLang.ok) {
      expect(autoLang.config.inputTranslateTargetLang).toBe('auto');
    }
  });
});
