import type { SpecialSiteRule } from './types';

export const SPECIAL_SITE_RULES: SpecialSiteRule[] = [
  {
    id: 'github',
    name: 'GitHub',
    hostnames: ['github.com', 'gist.github.com'],
    selectors: ['.markdown-body', '.markdown-title', '.comment-body'],
    noTranslateSelectors: [
      '.blob-code',
      '.js-file-line-container',
      '.file-header',
      '.branch-name',
      '.react-directory-row-name-cell',
    ],
    detectLanguagePerBlock: true,
    description: 'Translate README, issues, PRs, and gists while skipping code and file trees',
  },
  {
    id: 'x-twitter',
    name: 'X / Twitter',
    hostnames: [
      'x.com',
      'twitter.com',
      'mobile.twitter.com',
      'tweetdeck.twitter.com',
    ],
    selectors: [
      '[data-testid="tweetText"]',
      '.tweet-text',
      '[data-testid="card.layoutSmall.detail"]',
      '[data-testid="card.layoutLarge.detail"]',
    ],
    noTranslateSelectors: ['[data-testid="User-Name"]'],
    detectLanguagePerBlock: true,
    description: 'Translate tweet bodies and card summaries while skipping usernames',
  },
  {
    id: 'reddit',
    name: 'Reddit',
    hostnames: [
      'www.reddit.com',
      'reddit.com',
      'old.reddit.com',
      'new.reddit.com',
    ],
    selectors: [
      'h1',
      '[data-click-id="body"] h3',
      'shreddit-post [slot="title"]',
      'shreddit-post [slot="text-body"]',
      '[data-testid="comment"]',
      'faceplate-batch .md',
      '.usertext-body',
    ],
    noTranslateSelectors: ['[slot="authorName"]'],
    detectLanguagePerBlock: true,
    description: 'Translate Reddit post titles, bodies, and comments across old/new layouts',
  },
  {
    id: 'hacker-news',
    name: 'Hacker News',
    hostnames: ['news.ycombinator.com'],
    selectors: ['.titleline > a', '.comment', '.commtext', '.toptext'],
    noTranslateSelectors: ['.hnuser', '.age', '.sitebit'],
    description: 'Translate HN story titles and discussion threads while skipping metadata',
  },
  {
    id: 'arxiv',
    name: 'arXiv',
    hostnames: ['arxiv.org', 'export.arxiv.org'],
    selectors: [
      'h1.title',
      'blockquote.abstract',
      '.ltx_abstract',
      '.ltx_p',
      '.ltx_title',
    ],
    noTranslateSelectors: ['.authors', '.ltx_equation', '.ltx_Math', '.MathJax'],
    description: 'Translate arXiv paper titles, abstracts, and HTML sections while preserving math',
  },
  {
    id: 'youtube',
    name: 'YouTube',
    hostnames: ['www.youtube.com', 'm.youtube.com', 'youtube.com'],
    selectors: [
      '#content-text',
      'ytd-comment-thread-renderer #content-text',
      '#attributed-snippet-text',
      'ytd-watch-metadata h1',
    ],
    noTranslateSelectors: ['#author-text', '.ytp-chrome-bottom', '#movie_player'],
    detectLanguagePerBlock: true,
    description: 'Translate YouTube video titles, descriptions, and comments without touching the player',
  },
  {
    id: 'artificial-analysis',
    name: 'Artificial Analysis',
    hostnames: ['artificialanalysis.ai', 'www.artificialanalysis.ai'],
    containerSelectors: ['main'],
    noTranslateSelectors: ['header nav'],
    includeUiElements: true,
    detectLanguagePerBlock: true,
    description: 'Translate benchmark prose, cards, and metric labels inside main content',
  },
  {
    id: 'stackoverflow',
    name: 'Stack Overflow / StackExchange',
    hostnames: ['stackoverflow.com'],
    hostnamePatterns: ['\\.stackexchange\\.com$'],
    selectors: ['h1[itemprop="name"]', '.s-prose', '.question-hyperlink'],
    noTranslateSelectors: ['.post-signature', '.js-post-menu', '.s-tag'],
    description: 'Translate Q&A titles and prose while keeping tags and author signatures intact',
  },
  {
    id: 'medium-substack',
    name: 'Medium & Substack',
    hostnames: ['medium.com'],
    hostnamePatterns: ['\\.medium\\.com$', '\\.substack\\.com$'],
    containerSelectors: ['article', '.post', '.comment-body'],
    noTranslateSelectors: ['figcaption .credit'],
    detectLanguagePerBlock: true,
    description: 'Translate Medium and Substack articles and comments while skipping image credits',
  },
  {
    id: 'wikipedia',
    name: 'Wikipedia',
    hostnamePatterns: ['\\.wikipedia\\.org$'],
    selectors: ['h1#firstHeading'],
    containerSelectors: ['#mw-content-text .mw-parser-output'],
    noTranslateSelectors: [
      '.mw-editsection',
      '.reference',
      '.reflist',
      '.navbox',
      '.infobox th',
      '.hatnote',
    ],
    detectLanguagePerBlock: true,
    description: 'Translate Wikipedia article headings and main prose while skipping citations and navboxes',
  },
];

function testRegexSafe(pattern: string, value: string, flags = ''): boolean {
  try {
    return new RegExp(pattern, flags).test(value);
  } catch {
    return false;
  }
}

export function matchSpecialRule(url: string): SpecialSiteRule | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname) return null;

  const originPath = `${parsed.origin}${parsed.pathname}`;

  for (const rule of SPECIAL_SITE_RULES) {
    const hasHostCriteria =
      Boolean(rule.hostnames?.length) || Boolean(rule.hostnamePatterns?.length);

    const hostMatched =
      rule.hostnames?.some((h) => h.toLowerCase().replace(/\.$/, '') === hostname) ||
      rule.hostnamePatterns?.some((pattern) => testRegexSafe(pattern, hostname, 'i')) ||
      false;

    if (hasHostCriteria && !hostMatched) continue;

    if (rule.urlRegex) {
      if (!testRegexSafe(rule.urlRegex, originPath)) continue;
      return rule;
    }

    if (hostMatched) {
      return rule;
    }
  }

  return null;
}
