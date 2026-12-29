import { describe, expect, it } from 'vitest';
import { SPECIAL_SITE_RULES, matchSpecialRule } from './specialRules';

describe('SPECIAL_SITE_RULES', () => {
  it('defines the 10 curated special site rules with unique ids', () => {
    expect(SPECIAL_SITE_RULES).toHaveLength(10);
    const ids = new Set(SPECIAL_SITE_RULES.map((r) => r.id));
    expect(ids.size).toBe(10);
  });
});

describe('matchSpecialRule', () => {
  it.each([
    ['https://github.com/openai/openai-node', 'github'],
    ['https://gist.github.com/user/123456', 'github'],
    ['https://x.com/karpathy/status/12345', 'x-twitter'],
    ['https://twitter.com/home', 'x-twitter'],
    ['https://mobile.twitter.com/i/flow', 'x-twitter'],
    ['https://tweetdeck.twitter.com/', 'x-twitter'],
    ['https://www.reddit.com/r/MachineLearning/', 'reddit'],
    ['https://reddit.com/r/LocalLLaMA/comments/abc', 'reddit'],
    ['https://old.reddit.com/r/programming', 'reddit'],
    ['https://new.reddit.com/r/typescript', 'reddit'],
    ['https://news.ycombinator.com/item?id=12345', 'hacker-news'],
    ['https://arxiv.org/abs/2401.00001', 'arxiv'],
    ['https://export.arxiv.org/html/2401.00001v1', 'arxiv'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube'],
    ['https://youtube.com/shorts/abc123', 'youtube'],
    ['https://artificialanalysis.ai/models', 'artificial-analysis'],
    ['https://www.artificialanalysis.ai/leaderboards/models', 'artificial-analysis'],
    ['https://stackoverflow.com/questions/12345/how-to', 'stackoverflow'],
    ['https://unix.stackexchange.com/questions/12345', 'stackoverflow'],
    ['https://medium.com/@author/post-123', 'medium-substack'],
    ['https://towardsdatascience.medium.com/article', 'medium-substack'],
    ['https://newsletter.substack.com/p/hello-world', 'medium-substack'],
    ['https://en.wikipedia.org/wiki/Transformer_(deep_learning_architecture)', 'wikipedia'],
    ['https://ja.wikipedia.org/wiki/AI', 'wikipedia'],
  ])('matches %s to rule %s', (url, expectedId) => {
    const matched = matchSpecialRule(url);
    expect(matched?.id).toBe(expectedId);
  });

  it('matches case-insensitively and ignores trailing dot on hostname', () => {
    expect(matchSpecialRule('https://GITHUB.COM./org/repo')?.id).toBe('github');
    expect(matchSpecialRule('https://EN.WIKIPEDIA.ORG/wiki/Test')?.id).toBe('wikipedia');
  });

  it.each([
    'https://example.com/',
    'https://notgithub.com/user/repo',
    'https://evil-stackexchange.com/questions/1',
    'https://fakemedium.com/post',
    'https://mysubstack.com/p/test',
    'https://fakewikipedia.org/wiki/Main',
    'https://developer.mozilla.org/en-US/docs/Web',
    'https://docs.github.com/en',
  ])('does not match unrelated URL %s', (url) => {
    expect(matchSpecialRule(url)).toBeNull();
  });

  it.each([
    '',
    '   ',
    'not-a-url',
    'http://[::1',
    'chrome://extensions/',
    'chrome://github.com/',
    'file:///Users/test/index.html',
    'javascript:alert(1)',
    'mailto:hi@github.com',
  ])('safely returns null for invalid or non-http URL %j', (input) => {
    expect(matchSpecialRule(input)).toBeNull();
  });

  it('preserves key rule options on selected sites', () => {
    const aa = matchSpecialRule('https://artificialanalysis.ai/models');
    expect(aa?.includeUiElements).toBe(true);
    expect(aa?.containerSelectors).toEqual(['main']);
    expect(aa?.noTranslateSelectors).toEqual(['header nav']);
    expect(aa?.detectLanguagePerBlock).toBe(true);

    const gh = matchSpecialRule('https://github.com/org/repo');
    expect(gh?.detectLanguagePerBlock).toBe(true);
    expect(gh?.noTranslateSelectors).toContain('.blob-code');

    const wiki = matchSpecialRule('https://en.wikipedia.org/wiki/TypeScript');
    expect(wiki?.selectors).toEqual(['h1#firstHeading']);
    expect(wiki?.containerSelectors).toEqual(['#mw-content-text .mw-parser-output']);
    expect(wiki?.noTranslateSelectors).toContain('.mw-editsection');
  });
});
