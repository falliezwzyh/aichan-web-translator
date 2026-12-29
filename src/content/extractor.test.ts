import { beforeEach, describe, expect, it } from 'vitest';
import { matchSpecialRule } from '@/shared/specialRules';
import {
  createBatchChunks,
  extractReadableBlocks,
  extractSingleBlock,
  isTranslatableText,
} from './extractor';

describe('content/extractor', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('filters out non-translatable strings cleanly', () => {
    expect(isTranslatableText('')).toBe(false);
    expect(isTranslatableText('   \n\t  ')).toBe(false);
    expect(isTranslatableText('... --- !!! ???')).toBe(false);
    expect(isTranslatableText('123456.789')).toBe(false);
    expect(isTranslatableText('https://example.com/path?a=1')).toBe(false);
    expect(isTranslatableText('www.example.com')).toBe(false);
    expect(isTranslatableText('hello@example.com')).toBe(false);
    expect(isTranslatableText('×')).toBe(false);
    expect(isTranslatableText('A')).toBe(false);

    expect(isTranslatableText('Hello world')).toBe(true);
    expect(isTranslatableText('AI')).toBe(true);
    expect(isTranslatableText('序')).toBe(true);
    expect(isTranslatableText('Visit https://example.com for details')).toBe(true);
  });

  it('extracts readable blocks and skips code/forms/editable/notranslate/ignoreSelectors', () => {
    document.body.innerHTML = `
      <main>
        <h1>Welcome to AI Translate</h1>
        <p>First readable paragraph with <a href="https://example.com">inline link</a> and <span>nested span</span>.</p>
        <ul>
          <li>First list item</li>
          <li>Second list item</li>
        </ul>
        <blockquote><p>Quoted paragraph inside blockquote</p></blockquote>
        <table>
          <caption>Sample caption</caption>
          <tr><th>Header cell</th><td>Data cell</td></tr>
        </table>
        <dl><dt>Term name</dt><dd>Term definition here</dd></dl>
        <figure><figcaption>Figure caption text</figcaption></figure>
        <details><summary>Summary heading</summary></details>
        <div id="leaf-div">Direct text inside a leaf div</div>
        <article id="leaf-article">Direct text inside article</article>
        <section id="leaf-section">Direct text inside section</section>
        <div id="wrapper-div"><p>Wrapped paragraph</p></div>

        <script>console.log("skip me");</script>
        <style>.skip { color: red; }</style>
        <noscript><p>Noscript skip</p></noscript>
        <svg><text>SVG text</text></svg>
        <pre><code>const skip = true;</code></pre>
        <p><kbd>Ctrl</kbd> <samp>out</samp> <var>x</var></p>
        <textarea>Textarea content</textarea>
        <input type="text" value="Input value" />
        <select><option>Option text</option></select>
        <button>Button text</button>
        <div contenteditable="true"><p>Editable paragraph</p></div>
        <p translate="no">Do not translate attribute</p>
        <p class="notranslate">Do not translate class</p>
        <p data-aichan-ignore="true">Internal ignore flag</p>
        <div data-aichan-host="true"><p>Inside shadow host</p></div>
        <p class="custom-skip">Matched by user ignoreSelector</p>
        <p>https://only-url.example.com</p>
        <p>user@example.com</p>
        <p>12345</p>
        <p>***</p>
      </main>
    `;

    const blocks = extractReadableBlocks(document.body, {
      ignoreSelectors: ['.custom-skip', 'invalid[[[selector'],
    });
    const texts = blocks.map((b) => b.text);

    expect(texts).toContain('Welcome to AI Translate');
    expect(texts).toContain('First readable paragraph with {{0}}inline link{{/0}} and nested span.');
    expect(blocks.find((b) => b.text.includes('{{0}}inline link{{/0}}'))?.inlineMap?.paired.size).toBe(1);
    expect(texts).toContain('First list item');
    expect(texts).toContain('Second list item');
    expect(texts).toContain('Quoted paragraph inside blockquote');
    expect(texts).toContain('Sample caption');
    expect(texts).toContain('Header cell');
    expect(texts).toContain('Data cell');
    expect(texts).toContain('Term name');
    expect(texts).toContain('Term definition here');
    expect(texts).toContain('Figure caption text');
    expect(texts).toContain('Summary heading');
    expect(texts).toContain('Direct text inside a leaf div');
    expect(texts).toContain('Direct text inside article');
    expect(texts).toContain('Direct text inside section');
    expect(texts).toContain('Wrapped paragraph');

    // No duplicates from wrapper div or blockquote.
    expect(blocks.some((b) => b.element.id === 'wrapper-div')).toBe(false);
    expect(blocks.some((b) => b.element.tagName === 'BLOCKQUOTE')).toBe(false);
    expect(texts.filter((t) => t === 'Quoted paragraph inside blockquote')).toHaveLength(1);
    expect(texts.filter((t) => t === 'Wrapped paragraph')).toHaveLength(1);

    // None of the skipped nodes should appear.
    const joined = texts.join('\n');
    expect(joined).not.toContain('skip me');
    expect(joined).not.toContain('Noscript skip');
    expect(joined).not.toContain('SVG text');
    expect(joined).not.toContain('const skip');
    expect(joined).not.toContain('Textarea content');
    expect(joined).not.toContain('Option text');
    expect(joined).not.toContain('Button text');
    expect(joined).not.toContain('Editable paragraph');
    expect(joined).not.toContain('Do not translate attribute');
    expect(joined).not.toContain('Do not translate class');
    expect(joined).not.toContain('Internal ignore flag');
    expect(joined).not.toContain('Inside shadow host');
    expect(joined).not.toContain('Matched by user ignoreSelector');
    expect(joined).not.toContain('https://only-url.example.com');
    expect(joined).not.toContain('user@example.com');
  });

  it('finds nearest readable block for hover extraction', () => {
    document.body.innerHTML = `
      <p id="p1">Read <strong id="inner">this sentence</strong> carefully.</p>
      <pre><code id="code1">let a = 1;</code></pre>
    `;
    const inner = document.getElementById('inner')!;
    const block = extractSingleBlock(inner);
    expect(block?.element.id).toBe('p1');
    expect(block?.text).toBe('Read {{0}}this sentence{{/0}} carefully.');
    expect(block?.inlineMap?.paired.size).toBe(1);

    const code = document.getElementById('code1')!;
    expect(extractSingleBlock(code)).toBeNull();
  });

  it('packs batch chunks under both count and char budgets', () => {
    const items = [
      { id: '1', text: 'aaaa' }, // 4
      { id: '2', text: 'bbbb' }, // 4
      { id: '3', text: 'cccc' }, // 4
      { id: '4', text: 'dddddddddddd' }, // 12 (exceeds maxChars=10 alone)
      { id: '5', text: 'ee' }, // 2
    ];

    const byCount = createBatchChunks(items, 2, 100);
    expect(byCount.map((c) => c.map((x) => x.id))).toEqual([
      ['1', '2'],
      ['3', '4'],
      ['5'],
    ]);

    const byChars = createBatchChunks(items, 10, 10);
    expect(byChars.map((c) => c.map((x) => x.id))).toEqual([
      ['1', '2'], // 8 chars
      ['3'], // adding 12 would exceed 10
      ['4'], // oversized single item stays alone
      ['5'],
    ]);
  });

  it('extracts standalone UI links, buttons, and metric spans in replace mode without jamming nav or protected terms', () => {
    document.body.innerHTML = `
      <nav>
        <div>
          <a href="/models">Models</a>
          <a href="/coding">Coding</a>
          <a href="/about">About</a>
        </div>
        <button>Log in</button>
        <button>Try it out</button>
        <a href="/brand">Artificial Analysis</a>
        <span>Gemini Helium</span>
        <span>AI</span>
      </nav>
      <div class="metric-row">
        <span>Time to first answer token</span>
        <span>31.59s</span>
        <span>Output speed</span>
        <span>217 tok/s</span>
      </div>
    `;

    const blocks = extractReadableBlocks(document.body, {
      includeUiElements: true,
    });
    const texts = blocks.map((b) => b.text);

    expect(texts).toContain('Models');
    expect(texts).toContain('Coding');
    expect(texts).toContain('About');
    expect(texts).toContain('Log in');
    expect(texts).toContain('Try it out');
    expect(texts).toContain('Time to first answer token');
    expect(texts).toContain('Output speed');

    // Separate nav items must not be jammed into one container block.
    expect(texts.some((t) => t.includes('Models') && t.includes('Coding'))).toBe(false);

    // Protected brands/models/acronyms and numeric units stay untouched.
    expect(texts).not.toContain('Artificial Analysis');
    expect(texts).not.toContain('Gemini Helium');
    expect(texts).not.toContain('AI');
    expect(texts).not.toContain('31.59s');
    expect(texts).not.toContain('217 tok/s');
  });

  it('applies specialRule scoping, noTranslateSelectors, and per-block language detection', () => {
    document.body.innerHTML = `
      <header><p>Outside chrome text to skip</p></header>
      <div class="markdown-body">
        <p>This English README paragraph should be extracted.</p>
        <p>这段已经是中文的说明应该按块跳过。</p>
        <div class="blob-code"><p>Should skip blob code</p></div>
      </div>
      <div class="react-directory-row-name-cell"><p>package.json</p></div>
    `;

    const githubRule = matchSpecialRule('https://github.com/openai/openai-node');
    expect(githubRule?.id).toBe('github');

    const blocks = extractReadableBlocks(document.body, {
      targetLang: 'zh-CN',
      specialRule: githubRule,
    });
    const texts = blocks.map((b) => b.text);

    expect(texts).toEqual(['This English README paragraph should be extracted.']);
  });

  it('falls back to normal extraction when specialRule matches zero nodes', () => {
    document.body.innerHTML = `
      <div class="unexpected-spa-shell">
        <p>Fallback paragraph stays translatable on unusual subpages.</p>
      </div>
    `;

    const githubRule = matchSpecialRule('https://github.com/settings/profile');
    const blocks = extractReadableBlocks(document.body, {
      targetLang: 'zh-CN',
      specialRule: githubRule,
    });

    expect(blocks.map((b) => b.text)).toEqual([
      'Fallback paragraph stays translatable on unusual subpages.',
    ]);
  });

  it('respects specialRule includeUiElements and containerSelectors (Artificial Analysis)', () => {
    document.body.innerHTML = `
      <header><nav><a href="/home">Nav Home</a></nav></header>
      <main>
        <span>Output speed</span>
        <span>217 tok/s</span>
      </main>
    `;

    const aaRule = matchSpecialRule('https://artificialanalysis.ai/models');
    expect(aaRule?.id).toBe('artificial-analysis');

    const blocks = extractReadableBlocks(document.body, {
      targetLang: 'zh-CN',
      specialRule: aaRule,
    });
    const texts = blocks.map((b) => b.text);

    expect(texts).toContain('Output speed');
    expect(texts).not.toContain('Nav Home');
    expect(texts).not.toContain('217 tok/s');
  });
});
