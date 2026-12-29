import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SKINS } from '@/shared/skins';
import type { TranslationStyle } from '@/shared/types';
import { serializeInlineContent } from './inlineTags';
import { TranslationRenderer } from './renderer';

describe('content/renderer', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('renders bilingual node, updates all 5 styles live, and restores cleanly', () => {
    const p = document.createElement('p');
    p.textContent = 'Hello world.';
    document.body.appendChild(p);

    const renderer = new TranslationRenderer({
      skin: SKINS.gemini,
      mode: 'bilingual',
      style: 'soft',
      fontScale: 0.95,
      opacity: 0.88,
    });

    renderer.applyTranslation(p, '你好，世界。', 'zh-CN');

    const transNode = p.querySelector('[data-aichan-trans="true"]');
    expect(transNode).not.toBeNull();
    expect(transNode?.textContent).toBe('你好，世界。');
    expect(transNode?.getAttribute('data-aichan-style-mode')).toBe('soft');
    expect(p.firstChild?.textContent).toBe('Hello world.');

    const styles: TranslationStyle[] = ['soft', 'border', 'dashed', 'blur', 'plain'];
    for (const st of styles) {
      renderer.updateVisualSettings({ style: st });
      expect(transNode?.getAttribute('data-aichan-style-mode')).toBe(st);
    }

    // Switch to original hides bilingual node but keeps in-memory translation.
    renderer.updateVisualSettings({ mode: 'original' });
    expect(p.querySelector('[data-aichan-trans="true"]')).toBeNull();
    expect(renderer.hasTranslation(p, 'zh-CN')).toBe(true);

    // Switch back to bilingual re-displays instantly with latest style.
    renderer.updateVisualSettings({ mode: 'bilingual' });
    const restoredTrans = p.querySelector('[data-aichan-trans="true"]');
    expect(restoredTrans?.textContent).toBe('你好，世界。');
    expect(restoredTrans?.getAttribute('data-aichan-style-mode')).toBe('plain');
  });

  it('performs lossless DOM restoration (links and event listeners intact) after replace mode', () => {
    const p = document.createElement('p');
    const prefix = document.createTextNode('Read ');
    const link = document.createElement('a');
    link.href = 'https://example.com/docs';
    link.textContent = 'the docs';
    const onClick = vi.fn();
    link.addEventListener('click', onClick);
    const strong = document.createElement('strong');
    strong.textContent = ' carefully';
    p.append(prefix, link, strong);
    document.body.appendChild(p);

    const renderer = new TranslationRenderer({
      skin: SKINS.deepseek,
      mode: 'replace',
      style: 'border',
      fontScale: 1,
      opacity: 0.9,
    });

    renderer.applyTranslation(p, '请仔细阅读文档。', 'zh-CN');
    expect(p.textContent).toBe('请仔细阅读文档。');
    expect(p.querySelector('a')).toBeNull();

    // Restore to original
    renderer.updateVisualSettings({ mode: 'original' });
    const restoredLink = p.querySelector('a');
    expect(restoredLink).toBe(link);
    expect(restoredLink?.getAttribute('href')).toBe('https://example.com/docs');
    expect(p.querySelector('strong')?.textContent).toBe(' carefully');

    restoredLink?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onClick).toHaveBeenCalledTimes(1);

    // Switch directly from original -> bilingual -> replace -> bilingual
    renderer.updateVisualSettings({ mode: 'bilingual' });
    expect(p.querySelector('a')).toBe(link);
    expect(p.querySelector('[data-aichan-trans="true"]')?.textContent).toBe('请仔细阅读文档。');

    renderer.updateVisualSettings({ mode: 'replace' });
    expect(p.textContent).toBe('请仔细阅读文档。');
    expect(p.querySelector('a')).toBeNull();

    renderer.updateVisualSettings({ mode: 'bilingual' });
    expect(p.querySelector('a')).toBe(link);
    expect(p.querySelector('[data-aichan-trans="true"]')?.textContent).toBe('请仔细阅读文档。');
  });

  it('prevents XSS when API returns malicious HTML in both bilingual and replace modes', () => {
    const payload = '<img src=x onerror="window.__xss=true"><script>window.__xss=true</script>';
    const p = document.createElement('p');
    p.textContent = 'Safe paragraph';
    document.body.appendChild(p);

    const renderer = new TranslationRenderer({
      skin: SKINS.grok,
      mode: 'bilingual',
      style: 'soft',
      fontScale: 0.95,
      opacity: 0.9,
    });

    renderer.applyTranslation(p, payload, 'zh-CN');
    expect(p.querySelector('img')).toBeNull();
    expect(p.querySelector('script')).toBeNull();
    expect(p.querySelector('[data-aichan-trans="true"]')?.textContent).toBe(payload);

    renderer.updateVisualSettings({ mode: 'replace' });
    expect(p.querySelector('img')).toBeNull();
    expect(p.querySelector('script')).toBeNull();
    expect(p.textContent).toBe(payload);
    expect((window as unknown as { __xss?: boolean }).__xss).toBeUndefined();
  });

  it('renders loading indicator and clickable error retry chip', () => {
    const p = document.createElement('p');
    p.textContent = 'Retry me';
    document.body.appendChild(p);

    const onRetry = vi.fn();
    const renderer = new TranslationRenderer({
      skin: SKINS.claude,
      mode: 'bilingual',
      style: 'soft',
      fontScale: 0.95,
      opacity: 0.88,
      onRetryBlock: onRetry,
    });

    renderer.showLoading(p);
    expect(p.querySelector('[data-aichan-loading="true"]')).not.toBeNull();

    renderer.showError(p, 'API 429 rate limit');
    expect(p.querySelector('[data-aichan-loading="true"]')).toBeNull();
    const errNode = p.querySelector('[data-aichan-error="true"]');
    expect(errNode?.textContent).toContain('API 429 rate limit');

    const retryBtn = errNode?.querySelector<HTMLButtonElement>('.aichan-retry-btn');
    retryBtn?.click();
    expect(onRetry).toHaveBeenCalledWith(p);

    renderer.updateVisualSettings({ skin: SKINS.minimal, fontScale: 1.1, opacity: 0.75 });
    expect(document.documentElement.style.getPropertyValue('--aichan-font-scale')).toBe('1.1');
    expect(document.documentElement.style.getPropertyValue('--aichan-opacity')).toBe('0.75');
    expect(document.head.querySelector('style[data-aichan-style="true"]')).not.toBeNull();
  });

  it('preserves clickable links and atomic code spans in BOTH bilingual and replace modes and restores original live DOM losslessly', () => {
    const p = document.createElement('p');
    const prefix = document.createTextNode('See ');
    const origLink = document.createElement('a');
    origLink.href = 'https://example.com/guide';
    origLink.textContent = 'the guide';
    const onOrigClick = vi.fn();
    origLink.addEventListener('click', onOrigClick);
    const mid = document.createTextNode(' and run ');
    const origCode = document.createElement('code');
    origCode.textContent = 'npm run test';
    p.append(prefix, origLink, mid, origCode);
    document.body.appendChild(p);

    const serialized = serializeInlineContent(p);
    expect(serialized.hasTags).toBe(true);

    const renderer = new TranslationRenderer({
      skin: SKINS.gemini,
      mode: 'bilingual',
      style: 'soft',
      fontScale: 0.95,
      opacity: 0.9,
    });

    renderer.applyTranslation(p, '请查看{{0}}指南{{/0}}并运行 {{c0}}。', 'zh-CN', {
      inlineMap: serialized.map,
    });

    // Bilingual mode: both original and translated nodes keep working links & code.
    const transNode = p.querySelector('[data-aichan-trans="true"]');
    expect(transNode?.querySelector('a')?.getAttribute('href')).toBe('https://example.com/guide');
    expect(transNode?.querySelector('a')?.textContent).toBe('指南');
    expect(transNode?.querySelector('code')?.textContent).toBe('npm run test');

    // Switch to replace mode: translated links and code remain clickable/verbatim.
    renderer.updateVisualSettings({ mode: 'replace' });
    expect(p.querySelector('[data-aichan-trans="true"]')).toBeNull();
    expect(p.querySelector('a')?.getAttribute('href')).toBe('https://example.com/guide');
    expect(p.querySelector('a')?.textContent).toBe('指南');
    expect(p.querySelector('code')?.textContent).toBe('npm run test');
    expect(p.textContent).toBe('请查看指南并运行 npm run test。');

    // Restore original mode: exact live nodes + listeners restored with zero leftover replacement nodes.
    renderer.updateVisualSettings({ mode: 'original' });
    expect(p.querySelector('a')).toBe(origLink);
    expect(p.querySelector('code')).toBe(origCode);
    expect(p.textContent).toBe('See the guide and run npm run test');
    origLink.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onOrigClick).toHaveBeenCalledTimes(1);
  });

  it('prevents XSS when inlineMap exists and translated text contains raw HTML or broken tags', () => {
    const p = document.createElement('p');
    p.innerHTML = 'Read <a href="javascript:alert(1)" onclick="window.__xss=true">link</a>.';
    document.body.appendChild(p);

    const serialized = serializeInlineContent(p);
    const renderer = new TranslationRenderer({
      skin: SKINS.grok,
      mode: 'replace',
      style: 'soft',
      fontScale: 1,
      opacity: 1,
    });

    const payload = '阅读 {{0}}<img src=x onerror="window.__xss=true">{{/0}}。';
    renderer.applyTranslation(p, payload, 'zh-CN', { inlineMap: serialized.map });

    expect(p.querySelector('img')).toBeNull();
    expect(p.querySelector('a')?.getAttribute('href')).toBeNull();
    expect(p.querySelector('a')?.getAttribute('onclick')).toBeNull();
    expect(p.querySelector('a')?.textContent).toBe('<img src=x onerror="window.__xss=true">');
    expect((window as unknown as { __xss?: boolean }).__xss).toBeUndefined();
  });
});
