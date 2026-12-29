import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildFragmentFromTranslated,
  serializeInlineContent,
  stripInlinePlaceholders,
} from './inlineTags';

describe('content/inlineTags', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('uses plain-text fast path with hasTags: false when no inline tags exist', () => {
    const p = document.createElement('p');
    p.innerHTML = 'Plain paragraph with <span>unattributed span</span> and line<br>break.';

    const res = serializeInlineContent(p);
    expect(res.hasTags).toBe(false);
    expect(res.map.paired.size).toBe(0);
    expect(res.map.atomic.size).toBe(0);
    expect(res.text).toBe('Plain paragraph with unattributed span and line\nbreak.');
  });

  it('serializes and restores paired formatting tags and atomic code/kbd spans', () => {
    const p = document.createElement('p');
    p.innerHTML =
      'Click <a href="https://example.com/docs" target="_blank">the <strong>docs</strong></a>, run <code>npm test</code>, or press <kbd>Ctrl+C</kbd>.';

    const serialized = serializeInlineContent(p);
    expect(serialized.hasTags).toBe(true);
    expect(serialized.text).toBe(
      'Click {{0}}the {{1}}docs{{/1}}{{/0}}, run {{c0}}, or press {{c1}}.',
    );
    expect(serialized.map.paired.size).toBe(2);
    expect(serialized.map.atomic.size).toBe(2);

    // Simulate translated sentence with natural Chinese reordering (keeping valid nesting).
    const translated =
      '按 {{c1}} 或运行 {{c0}}，然后点击{{0}}{{1}}文档{{/1}}{{/0}}。';
    const frag = buildFragmentFromTranslated(translated, serialized.map);
    const out = document.createElement('p');
    out.appendChild(frag);

    const link = out.querySelector('a');
    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('https://example.com/docs');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toContain('noopener');
    expect(link?.getAttribute('rel')).toContain('noreferrer');
    expect(link?.querySelector('strong')?.textContent).toBe('文档');
    expect(out.querySelector('code')?.textContent).toBe('npm test');
    expect(out.querySelector('kbd')?.textContent).toBe('Ctrl+C');
    expect(out.textContent).toBe('按 Ctrl+C 或运行 npm test，然后点击文档。');
  });

  it('preserves attributed SPAN while unwrapping bare SPAN', () => {
    const p = document.createElement('p');
    p.innerHTML = 'Hello <span>bare</span> and <span class="badge">attributed</span> world.';

    const res = serializeInlineContent(p);
    expect(res.hasTags).toBe(true);
    expect(res.text).toBe('Hello bare and {{0}}attributed{{/0}} world.');

    const frag = buildFragmentFromTranslated('你好 bare 与 {{0}}已标记{{/0}} 世界。', res.map);
    const out = document.createElement('p');
    out.appendChild(frag);
    const badge = out.querySelector('span.badge');
    expect(badge?.textContent).toBe('已标记');
  });

  it('strips javascript:/data:/vbscript: hrefs, event handlers, and unsafe style declarations', () => {
    const p = document.createElement('p');
    p.innerHTML =
      '<a href="javascript:alert(1)" onclick="window.__xss=true">bad js</a> ' +
      '<a href="data:text/html,<script>alert(1)</script>">bad data</a> ' +
      '<a href="vbscript:msgbox(1)">bad vbs</a> ' +
      '<a href="mailto:hi@example.com" onmouseover="alert(2)">mail</a> ' +
      '<a href="/relative/path">rel</a> ' +
      '<a href="#section">hash</a> ' +
      '<code onclick="alert(3)"><span onmouseover="alert(4)">x</span></code>';

    const res = serializeInlineContent(p);
    const links = Array.from(res.map.paired.values());

    expect(links[0].getAttribute('href')).toBeNull();
    expect(links[0].getAttribute('onclick')).toBeNull();
    expect(links[1].getAttribute('href')).toBeNull();
    expect(links[2].getAttribute('href')).toBeNull();
    expect(links[3].getAttribute('href')).toBe('mailto:hi@example.com');
    expect(links[3].getAttribute('onmouseover')).toBeNull();
    expect(links[4].getAttribute('href')).toBe('/relative/path');
    expect(links[5].getAttribute('href')).toBe('#section');

    const code = res.map.atomic.get(0);
    expect(code?.getAttribute('onclick')).toBeNull();
    expect(code?.querySelector('span')?.getAttribute('onmouseover')).toBeNull();
  });

  it('falls back gracefully to clean plain text when LLM drops, duplicates, or mis-nests placeholders', () => {
    const p = document.createElement('p');
    p.innerHTML = 'Read <a href="https://example.com">the <em>guide</em></a> using <code>cli</code>.';
    const res = serializeInlineContent(p);

    const brokenOutputs = [
      // Missing closing tag
      '阅读 {{0}}这本 {{1}}指南{{/1}}，使用 {{c0}}。',
      // Crossed / mis-nested tags
      '阅读 {{0}}这本 {{1}}指南{{/0}}{{/1}}，使用 {{c0}}。',
      // Dropped atomic span
      '阅读 {{0}}这本 {{1}}指南{{/1}}{{/0}}。',
      // Duplicated atomic span
      '阅读 {{0}}这本 {{1}}指南{{/1}}{{/0}}，使用 {{c0}} 和 {{c0}}。',
      // Unknown index
      '阅读 {{0}}这本 {{1}}指南{{/1}}{{/0}} {{9}}多余{{/9}}，使用 {{c0}}。',
      // Plain text with all tags stripped by LLM
      '阅读这本指南，使用 cli。',
    ];

    for (const bad of brokenOutputs) {
      const frag = buildFragmentFromTranslated(bad, res.map);
      const out = document.createElement('div');
      out.appendChild(frag);
      expect(out.querySelector('a')).toBeNull();
      expect(out.textContent).not.toMatch(/\{\{\/?c?\d+\}\}/);
      expect(out.textContent).toBe(stripInlinePlaceholders(bad));
    }
  });

  it('ignores own extension markers, script/style/svg, and prevents XSS text injection', () => {
    const p = document.createElement('p');
    p.innerHTML =
      'Hello <strong>world</strong>' +
      '<span data-aichan-trans="true">旧译文</span>' +
      '<script>alert(1)</script>' +
      '<svg><text>svg</text></svg>';

    const res = serializeInlineContent(p);
    expect(res.text).toBe('Hello {{0}}world{{/0}}');

    const malicious = '你好 {{0}}<img src=x onerror="window.__xss=true">{{/0}}';
    const frag = buildFragmentFromTranslated(malicious, res.map);
    const out = document.createElement('p');
    out.appendChild(frag);

    expect(out.querySelector('img')).toBeNull();
    expect(out.querySelector('strong')?.textContent).toBe('<img src=x onerror="window.__xss=true">');
    expect((window as unknown as { __xss?: boolean }).__xss).toBeUndefined();
  });

  it('stripInlinePlaceholders removes open, close, and atomic placeholders', () => {
    expect(stripInlinePlaceholders('A {{0}}B {{c0}} C{{/0}} {{12}}D{{/12}}')).toBe('A B  C D');
  });
});
