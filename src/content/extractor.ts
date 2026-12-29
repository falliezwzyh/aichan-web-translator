import { shouldSkipForSameLang } from '@/shared/lang';
import type { LanguageCode, SpecialSiteRule } from '@/shared/types';
import { serializeInlineContent, type InlineTagMap } from './inlineTags';

export interface ExtractedBlock {
  id: string;
  element: Element;
  text: string;
  inlineMap?: InlineTagMap;
  context?: string;
}

export interface ExtractOptions {
  ignoreSelectors?: string[];
  existingElements?: WeakSet<Element> | Set<Element>;
  skipSameLang?: boolean;
  targetLang?: LanguageCode;
  includeContext?: boolean;
  /** Also extract standalone UI labels (`a`, `button`, `label`, leaf `span`) for complete replace-mode coverage. */
  includeUiElements?: boolean;
  /** Optional built-in or site-specific extraction rule. */
  specialRule?: SpecialSiteRule | null;
}

export const PRIMARY_BLOCK_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'BLOCKQUOTE',
  'DT',
  'DD',
  'FIGCAPTION',
  'SUMMARY',
  'CAPTION',
  'TD',
  'TH',
]);

export const LEAF_CONTAINER_TAGS = new Set(['DIV', 'ARTICLE', 'SECTION']);

const NESTED_BLOCK_SELECTOR = [
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'ul',
  'ol',
  'dl',
  'dt',
  'dd',
  'blockquote',
  'figcaption',
  'summary',
  'caption',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'div',
  'article',
  'section',
  'aside',
  'nav',
  'header',
  'footer',
  'main',
  'form',
  'fieldset',
  'pre',
  'hr',
  'figure',
].join(',');

export const HARD_SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'SVG',
  'CANVAS',
  'VIDEO',
  'AUDIO',
  'IFRAME',
  'MATH',
  'CODE',
  'PRE',
  'KBD',
  'SAMP',
  'VAR',
  'TEXTAREA',
  'INPUT',
  'SELECT',
  'OPTION',
  'BUTTON',
  'HEAD',
  'META',
  'LINK',
  'TITLE',
  'TEMPLATE',
  'OBJECT',
  'EMBED',
]);

const BASE_SKIP_TAGS_ARRAY = [
  'script',
  'style',
  'noscript',
  'svg',
  'canvas',
  'video',
  'audio',
  'iframe',
  'math',
  'code',
  'pre',
  'kbd',
  'samp',
  'var',
  'textarea',
  'input',
  'select',
  'option',
];

const COMMON_SKIP_ATTR_SELECTORS = [
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[contenteditable="plaintext-only"]',
  '[translate="no"]',
  '.notranslate',
  '[data-aichan-ignore]',
  '[data-aichan-host]',
  '[data-aichan-trans]',
  '[data-aichan-loading]',
  '[data-aichan-error]',
];

const BASE_SKIP_SELECTOR = [
  ...BASE_SKIP_TAGS_ARRAY,
  'button',
  ...COMMON_SKIP_ATTR_SELECTORS,
].join(',');

const BASE_SKIP_SELECTOR_WITH_UI = [
  ...BASE_SKIP_TAGS_ARRAY,
  ...COMMON_SKIP_ATTR_SELECTORS,
].join(',');

const BASE_CANDIDATE_TAGS = [
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'blockquote',
  'dt',
  'dd',
  'figcaption',
  'summary',
  'caption',
  'td',
  'th',
  'div',
  'article',
  'section',
];

const CANDIDATE_SELECTOR = BASE_CANDIDATE_TAGS.join(',');
const CANDIDATE_SELECTOR_WITH_UI = [...BASE_CANDIDATE_TAGS, 'a', 'button', 'label', 'span'].join(',');

const UI_ELEMENT_TAGS = new Set(['A', 'BUTTON', 'LABEL', 'SPAN']);

const HARD_SKIP_TAGS_WITH_UI = new Set(
  Array.from(HARD_SKIP_TAGS).filter((tag) => tag !== 'BUTTON'),
);

const NUMERIC_WITH_UNIT_RE =
  /^[+\-−~≈$€£¥#]?\d[\d.,]*\s*(?:[kKmMbBtT]|%|ms|s|min|h|hr|px|pt|em|rem|tok\/s|tokens?\/s|GB|MB|KB|TB|Hz|GHz|MHz|fps|x|×)?(?:\s*\/\s*\d[\d.,]*)?$/i;

const PROTECTED_STANDALONE_TERMS = new Set([
  'ai',
  'agi',
  'asi',
  'llm',
  'llms',
  'api',
  'apis',
  'sdk',
  'mcp',
  'cli',
  'ide',
  'ui',
  'ux',
  'os',
  'gpu',
  'gpus',
  'cpu',
  'cpus',
  'ram',
  'vram',
  'tpu',
  'npu',
  'url',
  'urls',
  'json',
  'yaml',
  'xml',
  'html',
  'css',
  'svg',
  'dom',
  'http',
  'https',
  'sql',
  'sse',
  'pdf',
  'csv',
  'png',
  'jpg',
  'webp',
  'token',
  'tokens',
  'tok/s',
  'gemini',
  'gemini helium',
  'gpt',
  'chatgpt',
  'claude',
  'deepseek',
  'qwen',
  'kimi',
  'grok',
  'llama',
  'mistral',
  'muse',
  'openai',
  'anthropic',
  'google',
  'google ai',
  'meta',
  'microsoft',
  'apple',
  'nvidia',
  'amazon',
  'aws',
  'github',
  'gitlab',
  'huggingface',
  'hugging face',
  'artificial analysis',
  'tokedex',
  'siliconflow',
  'openrouter',
  'groq',
  'ollama',
  'moonshot',
  'xai',
  'perplexity',
]);

export function isProtectedStandaloneTerm(raw: string): boolean {
  const cleaned = normalizeText(raw)
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
  if (!cleaned) return false;
  if (PROTECTED_STANDALONE_TERMS.has(cleaned)) return true;
  if (NUMERIC_WITH_UNIT_RE.test(cleaned)) return true;
  return false;
}

const URL_ONLY_RE = /^(?:https?:\/\/|www\.)\S+$/i;
const EMAIL_ONLY_RE = /^[\w.+-]+@[\w-]+\.[\w.-]+$/i;
const HAN_KANA_HANGUL_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const ANY_LETTER_RE = /\p{L}/u;

let nextBlockSeq = 1;

export function createBlockId(): string {
  const id = `aichan-b-${nextBlockSeq}`;
  nextBlockSeq += 1;
  return id;
}

export function normalizeText(raw: string): string {
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ *\n */g, '\n')
    .trim();
}

export function isTranslatableText(raw: string): boolean {
  const text = normalizeText(raw);
  if (!text) return false;
  if (URL_ONLY_RE.test(text)) return false;
  if (EMAIL_ONLY_RE.test(text)) return false;
  if (!ANY_LETTER_RE.test(text)) return false;

  // Strip URLs/emails/numbers/punctuation/symbols to check remaining letters.
  const stripped = text
    .replace(/https?:\/\/\S+|www\.\S+/gi, '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '')
    .replace(/[^\p{L}]/gu, '');

  if (!stripped) return false;
  if (stripped.length === 1 && !HAN_KANA_HANGUL_RE.test(stripped)) {
    return false;
  }
  return true;
}

function buildValidIgnoreSelectors(extraSelectors: string[] = []): string[] {
  const valid: string[] = [];
  for (const raw of extraSelectors) {
    const sel = raw.trim();
    if (!sel) continue;
    try {
      // Validate selector syntax so a typo in user settings never breaks extraction.
      document.createDocumentFragment().querySelector(sel);
      valid.push(sel);
    } catch {
      // Ignore invalid selector entry.
    }
  }
  return valid;
}

function matchesSelectorSafe(el: Element, selector: string): boolean {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
}

function closestSafe(el: Element, selector: string): Element | null {
  try {
    return el.closest(selector);
  } catch {
    return null;
  }
}

function isHiddenElement(el: Element): boolean {
  if (el.hasAttribute('hidden')) return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;
  const htmlEl = el as HTMLElement;
  if (htmlEl.style) {
    if (htmlEl.style.display === 'none') return true;
    if (htmlEl.style.visibility === 'hidden') return true;
  }
  try {
    const win = el.ownerDocument?.defaultView;
    if (win?.getComputedStyle) {
      const style = win.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return true;
      }
    }
  } catch {
    // Ignore computed style failures in detached/test environments.
  }
  return false;
}

function isEditableElement(el: Element): boolean {
  if ((el as HTMLElement).isContentEditable) return true;
  const attr = el.getAttribute('contenteditable');
  if (attr === '' || attr === 'true' || attr === 'plaintext-only') return true;
  return false;
}

export function shouldSkipElement(
  el: Element,
  extraSelectors: string[] = [],
): boolean {
  if (HARD_SKIP_TAGS.has(el.tagName)) return true;
  if (isEditableElement(el)) return true;
  if (el.getAttribute('translate') === 'no') return true;
  if (isHiddenElement(el)) return true;

  if (closestSafe(el, BASE_SKIP_SELECTOR)) return true;

  const validated = buildValidIgnoreSelectors(extraSelectors);
  if (validated.length > 0) {
    const joined = validated.join(',');
    if (matchesSelectorSafe(el, joined) || closestSafe(el, joined)) {
      return true;
    }
  }

  return false;
}

function hasDirectMeaningfulText(el: Element): boolean {
  for (let i = 0; i < el.childNodes.length; i += 1) {
    const node = el.childNodes[i];
    if (node.nodeType === 3) {
      const val = node.nodeValue ?? '';
      if (val.trim().length > 0 && ANY_LETTER_RE.test(val)) {
        return true;
      }
    }
  }
  return false;
}

function hasNestedBlockChild(el: Element): boolean {
  return el.querySelector(NESTED_BLOCK_SELECTOR) !== null;
}

/**
 * Extracts text content excluding our own injected translation/loading/error nodes
 * and skipped code/script/style elements.
 */
export function getCleanTextContent(el: Element): string {
  const parts: string[] = [];

  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      parts.push(node.nodeValue ?? '');
      return;
    }
    if (node.nodeType !== 1) return;
    const child = node as Element;
    if (
      child.hasAttribute('data-aichan-trans') ||
      child.hasAttribute('data-aichan-loading') ||
      child.hasAttribute('data-aichan-error') ||
      child.hasAttribute('data-aichan-host') ||
      child.hasAttribute('data-aichan-ignore')
    ) {
      return;
    }
    const tag = child.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'SVG') {
      return;
    }
    if (tag === 'BR') {
      parts.push('\n');
      return;
    }
    for (let i = 0; i < child.childNodes.length; i += 1) {
      walk(child.childNodes[i]);
    }
  };

  walk(el);
  return normalizeText(parts.join(''));
}

function isCandidateReadableBlock(el: Element, includeUiElements = false): boolean {
  const tag = el.tagName;
  if (PRIMARY_BLOCK_TAGS.has(tag)) {
    // Avoid duplicating blockquote/li/td when they wrap inner block elements.
    if (tag === 'BLOCKQUOTE' || tag === 'LI' || tag === 'DD' || tag === 'DT') {
      const innerBlock = el.querySelector(
        'p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, div, section, article, table',
      );
      if (innerBlock && !hasDirectMeaningfulText(el)) {
        return false;
      }
      if (innerBlock && (tag === 'BLOCKQUOTE' || innerBlock.tagName === 'P')) {
        return false;
      }
      if (
        innerBlock &&
        (innerBlock.tagName === 'UL' || innerBlock.tagName === 'OL')
      ) {
        return false;
      }
    }
    if (tag === 'TD' || tag === 'TH') {
      if (el.querySelector('p, div, ul, ol, table')) {
        return false;
      }
    }
    if (includeUiElements && (tag === 'LI' || tag === 'DT' || tag === 'DD')) {
      const interactiveChildren = el.querySelectorAll('a, button');
      if (interactiveChildren.length >= 2 && !hasDirectMeaningfulText(el)) {
        return false;
      }
    }
    return true;
  }

  if (LEAF_CONTAINER_TAGS.has(tag)) {
    if (hasNestedBlockChild(el)) return false;
    if (includeUiElements) {
      // Do not flatten separate navbar links/buttons inside a flex row into one jammed string.
      const interactiveChildren = el.querySelectorAll('a, button');
      if (interactiveChildren.length >= 2) return false;
      if (el.children.length > 0 && !hasDirectMeaningfulText(el)) return false;
    }
    return hasDirectMeaningfulText(el);
  }

  if (includeUiElements && UI_ELEMENT_TAGS.has(tag)) {
    if (hasNestedBlockChild(el)) return false;
    if (tag === 'SPAN') {
      // Only take leaf spans that carry direct text, avoiding wrapper span duplication.
      if (el.querySelector('a, button, span')) return false;
      return hasDirectMeaningfulText(el);
    }
    if (tag === 'A' || tag === 'BUTTON') {
      return true;
    }
    return hasDirectMeaningfulText(el);
  }

  return false;
}

function isInsideExtractedAncestor(
  el: Element,
  extractedSet: Set<Element>,
  existingElements?: WeakSet<Element> | Set<Element>,
): boolean {
  let parent = el.parentElement;
  while (parent) {
    if (extractedSet.has(parent)) return true;
    if (existingElements?.has(parent)) return true;
    parent = parent.parentElement;
  }
  return false;
}

function getElementContext(el: Element): string | undefined {
  const title = el.ownerDocument?.title?.trim();
  if (!title) return undefined;
  return title.length > 80 ? title.slice(0, 80) : title;
}

function sortByDocumentOrder(elements: Element[]): Element[] {
  if (elements.length <= 1) return elements;
  return elements.sort((a, b) => {
    if (a === b) return 0;
    const pos = a.compareDocumentPosition(b);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  });
}

function collectDefaultCandidates(
  root: Element | Document,
  candidateSelector: string,
): Element[] {
  const candidates: Element[] = [];
  if (root instanceof Element && matchesSelectorSafe(root, candidateSelector)) {
    candidates.push(root);
  }
  const found = root.querySelectorAll(candidateSelector);
  for (let i = 0; i < found.length; i += 1) {
    candidates.push(found[i]);
  }
  return candidates;
}

/**
 * Extracts readable non-overlapping text blocks under `root`.
 */
export function extractReadableBlocks(
  root: Element | Document = document.body ?? document,
  options: ExtractOptions = {},
): ExtractedBlock[] {
  if (!root) return [];

  const specialRule = options.specialRule ?? null;
  const ignoreSelectors = [
    ...(options.ignoreSelectors ?? []),
    ...(specialRule?.noTranslateSelectors ?? []),
  ];
  const includeUiElements =
    options.includeUiElements !== undefined
      ? Boolean(options.includeUiElements)
      : Boolean(specialRule?.includeUiElements);
  const skipSameLang = Boolean(
    options.skipSameLang || specialRule?.detectLanguagePerBlock,
  );
  const candidateSelector = includeUiElements
    ? CANDIDATE_SELECTOR_WITH_UI
    : CANDIDATE_SELECTOR;
  const skipSelector = includeUiElements
    ? BASE_SKIP_SELECTOR_WITH_UI
    : BASE_SKIP_SELECTOR;
  const hardSkipTags = includeUiElements ? HARD_SKIP_TAGS_WITH_UI : HARD_SKIP_TAGS;
  const validIgnoreSelectors = buildValidIgnoreSelectors(ignoreSelectors);
  const combinedIgnore =
    validIgnoreSelectors.length > 0 ? validIgnoreSelectors.join(',') : null;

  const validRuleSelectors = buildValidIgnoreSelectors(specialRule?.selectors ?? []);
  const validRuleContainers = buildValidIgnoreSelectors(
    specialRule?.containerSelectors ?? [],
  );
  const hasRuleScope =
    validRuleSelectors.length > 0 || validRuleContainers.length > 0;

  let candidates: Element[] = [];
  const ruleExplicitSet = new Set<Element>();

  if (hasRuleScope) {
    const candidateSet = new Set<Element>();
    const addCandidate = (el: Element): void => {
      candidateSet.add(el);
    };

    if (validRuleSelectors.length > 0) {
      const joinedRuleSel = validRuleSelectors.join(',');
      const ruleMatches: Element[] = [];
      if (root instanceof Element && matchesSelectorSafe(root, joinedRuleSel)) {
        ruleMatches.push(root);
      }
      try {
        const found = root.querySelectorAll(joinedRuleSel);
        for (let i = 0; i < found.length; i += 1) {
          ruleMatches.push(found[i]);
        }
      } catch {
        // Ignore unexpected selector errors.
      }

      for (const matched of ruleMatches) {
        const innerCandidates = matched.querySelectorAll(candidateSelector);
        let addedInner = false;
        for (let i = 0; i < innerCandidates.length; i += 1) {
          const inner = innerCandidates[i];
          if (isCandidateReadableBlock(inner, includeUiElements)) {
            addCandidate(inner);
            addedInner = true;
          }
        }
        if (!addedInner) {
          ruleExplicitSet.add(matched);
          addCandidate(matched);
        }
      }
    }

    if (validRuleContainers.length > 0) {
      const joinedContainers = validRuleContainers.join(',');
      const containers: Element[] = [];
      if (root instanceof Element) {
        if (
          matchesSelectorSafe(root, joinedContainers) ||
          closestSafe(root, joinedContainers)
        ) {
          containers.push(root);
        }
      }
      try {
        const foundContainers = root.querySelectorAll(joinedContainers);
        for (let i = 0; i < foundContainers.length; i += 1) {
          containers.push(foundContainers[i]);
        }
      } catch {
        // Ignore unexpected selector errors.
      }

      for (const container of containers) {
        if (matchesSelectorSafe(container, candidateSelector)) {
          addCandidate(container);
        }
        const found = container.querySelectorAll(candidateSelector);
        for (let i = 0; i < found.length; i += 1) {
          addCandidate(found[i]);
        }
      }
    }

    if (candidateSet.size > 0) {
      candidates = sortByDocumentOrder(Array.from(candidateSet));
    }
  }

  // Fallback safely to normal extraction when no special rule scope is active or matched nothing.
  if (candidates.length === 0) {
    candidates = collectDefaultCandidates(root, candidateSelector);
  }

  const extractedSet = new Set<Element>();
  const results: ExtractedBlock[] = [];
  const pageTitle = options.includeContext ? getElementContext(
    root instanceof Element ? root : (root.documentElement ?? root.body),
  ) : undefined;

  for (const el of candidates) {
    if (options.existingElements?.has(el)) continue;
    if (extractedSet.has(el)) continue;
    if (isInsideExtractedAncestor(el, extractedSet, options.existingElements)) {
      continue;
    }
    if (!ruleExplicitSet.has(el) && !isCandidateReadableBlock(el, includeUiElements)) {
      continue;
    }
    if (hardSkipTags.has(el.tagName)) continue;
    if (isEditableElement(el)) continue;
    if (el.getAttribute('translate') === 'no') continue;
    if (isHiddenElement(el)) continue;
    if (closestSafe(el, skipSelector)) continue;
    if (
      combinedIgnore &&
      (matchesSelectorSafe(el, combinedIgnore) || closestSafe(el, combinedIgnore))
    ) {
      continue;
    }

    const plainText = getCleanTextContent(el);
    if (!isTranslatableText(plainText)) continue;
    if (isProtectedStandaloneTerm(plainText)) continue;

    if (
      skipSameLang &&
      options.targetLang &&
      shouldSkipForSameLang(plainText, options.targetLang)
    ) {
      continue;
    }

    const serialized = serializeInlineContent(el);
    extractedSet.add(el);
    results.push({
      id: createBlockId(),
      element: el,
      text: serialized.hasTags ? serialized.text : plainText,
      ...(serialized.hasTags ? { inlineMap: serialized.map } : {}),
      ...(pageTitle ? { context: pageTitle } : {}),
    });
  }

  return results;
}

/**
 * Finds the nearest readable block enclosing `target` (for hover translation).
 */
export function extractSingleBlock(
  target: Element | null,
  ignoreSelectors: string[] = [],
  specialRule?: SpecialSiteRule | null,
): ExtractedBlock | null {
  const combinedIgnoreSelectors = [
    ...ignoreSelectors,
    ...(specialRule?.noTranslateSelectors ?? []),
  ];
  let current: Element | null = target;
  const maxDepth = 10;

  for (let depth = 0; current && depth < maxDepth; depth += 1) {
    if (
      current.tagName === 'BODY' ||
      current.tagName === 'HTML' ||
      current.hasAttribute('data-aichan-host')
    ) {
      return null;
    }

    if (
      (PRIMARY_BLOCK_TAGS.has(current.tagName) ||
        LEAF_CONTAINER_TAGS.has(current.tagName)) &&
      isCandidateReadableBlock(current) &&
      !shouldSkipElement(current, combinedIgnoreSelectors)
    ) {
      const plainText = getCleanTextContent(current);
      if (isTranslatableText(plainText)) {
        const serialized = serializeInlineContent(current);
        return {
          id: createBlockId(),
          element: current,
          text: serialized.hasTags ? serialized.text : plainText,
          ...(serialized.hasTags ? { inlineMap: serialized.map } : {}),
          context: getElementContext(current),
        };
      }
      return null;
    }

    current = current.parentElement;
  }

  return null;
}

/**
 * Packs items into ordered chunks respecting both `maxCount` and `maxChars`.
 * Single items longer than `maxChars` are emitted alone instead of being dropped.
 */
export function createBatchChunks<T extends { text: string }>(
  items: T[],
  maxCount: number,
  maxChars: number,
): T[][] {
  const safeCount = Math.max(1, Math.floor(Number.isFinite(maxCount) ? maxCount : 1));
  const safeChars = Math.max(1, Math.floor(Number.isFinite(maxChars) ? maxChars : 1));

  const chunks: T[][] = [];
  let current: T[] = [];
  let currentChars = 0;

  for (const item of items) {
    const len = item.text.length;
    if (
      current.length > 0 &&
      (current.length >= safeCount || currentChars + len > safeChars)
    ) {
      chunks.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(item);
    currentChars += len;
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
}
