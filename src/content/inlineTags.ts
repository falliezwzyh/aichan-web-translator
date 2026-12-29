export interface InlineTagMap {
  paired: Map<number, Element>;
  atomic: Map<number, Element>;
}

export interface SerializedInlineContent {
  text: string;
  map: InlineTagMap;
  hasTags: boolean;
}

export const PAIRED_INLINE_TAGS = new Set([
  'A',
  'STRONG',
  'B',
  'EM',
  'I',
  'MARK',
  'SUP',
  'SUB',
  'SMALL',
  'DEL',
  'S',
  'INS',
  'U',
  'ABBR',
  'SPAN',
]);

export const ATOMIC_INLINE_TAGS = new Set(['CODE', 'KBD', 'SAMP', 'VAR']);

const SKIP_INLINE_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG']);

const MEANINGFUL_SPAN_ATTRS = new Set([
  'class',
  'style',
  'id',
  'title',
  'lang',
  'dir',
  'role',
]);

const INLINE_PLACEHOLDER_RE = /\{\{\/?c?\d+\}\}/g;
const INLINE_TOKEN_RE = /\{\{(?:(\/)?(\d+)|(c\d+))\}\}/g;
const UNSAFE_STYLE_RE = /(?:expression\s*\(|javascript\s*:|vbscript\s*:)/i;

function isOwnMarkerElement(el: Element): boolean {
  return (
    el.hasAttribute('data-aichan-trans') ||
    el.hasAttribute('data-aichan-loading') ||
    el.hasAttribute('data-aichan-error') ||
    el.hasAttribute('data-aichan-host') ||
    el.hasAttribute('data-aichan-ignore')
  );
}

function normalizeInlineText(raw: string): string {
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ *\n */g, '\n')
    .trim();
}

function isSafeHref(rawHref: string): boolean {
  // Strip ASCII control characters and whitespace before scheme inspection.
  // eslint-disable-next-line no-control-regex
  const cleaned = rawHref.replace(/[\u0000-\u001f\u007f\s]+/g, '');
  if (!cleaned) return true;
  if (
    cleaned.startsWith('#') ||
    cleaned.startsWith('/') ||
    cleaned.startsWith('?') ||
    cleaned.startsWith('./') ||
    cleaned.startsWith('../')
  ) {
    return true;
  }

  const lower = cleaned.toLowerCase();
  if (
    lower.startsWith('http:') ||
    lower.startsWith('https:') ||
    lower.startsWith('mailto:')
  ) {
    return true;
  }

  // Relative path check: safe only if no colon appears before the first '/', '?', or '#'.
  const colonIdx = cleaned.indexOf(':');
  if (colonIdx === -1) return true;
  const slashIdx = cleaned.indexOf('/');
  const queryIdx = cleaned.indexOf('?');
  const hashIdx = cleaned.indexOf('#');
  const firstDelimiter = Math.min(
    slashIdx === -1 ? Infinity : slashIdx,
    queryIdx === -1 ? Infinity : queryIdx,
    hashIdx === -1 ? Infinity : hashIdx,
  );
  return colonIdx > firstDelimiter;
}

function ensureSafeRel(el: Element): void {
  const existing = (el.getAttribute('rel') ?? '')
    .split(/\s+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const parts = new Set(existing);
  parts.add('noopener');
  parts.add('noreferrer');
  el.setAttribute('rel', Array.from(parts).join(' '));
}

function sanitizeElementAttributes(el: Element, deep: boolean): void {
  const tag = el.tagName.toUpperCase();
  const attrs = Array.from(el.attributes);

  for (const attr of attrs) {
    const name = attr.name.toLowerCase();
    const val = attr.value ?? '';

    if (
      name.startsWith('on') ||
      name === 'srcdoc' ||
      name === 'formaction'
    ) {
      el.removeAttribute(attr.name);
      continue;
    }

    if (name === 'style' && UNSAFE_STYLE_RE.test(val)) {
      el.removeAttribute(attr.name);
      continue;
    }

    if (name === 'href' || name === 'xlink:href') {
      if (!isSafeHref(val)) {
        el.removeAttribute(attr.name);
      }
      continue;
    }
  }

  if (tag === 'A' && el.getAttribute('target')?.trim().toLowerCase() === '_blank') {
    ensureSafeRel(el);
  }

  if (deep) {
    for (let i = 0; i < el.children.length; i += 1) {
      sanitizeElementAttributes(el.children[i], true);
    }
  }
}

function isMeaningfulSpan(el: Element): boolean {
  for (let i = 0; i < el.attributes.length; i += 1) {
    const attr = el.attributes[i];
    const name = attr.name.toLowerCase();
    if (name.startsWith('on')) continue;
    const val = (attr.value ?? '').trim();
    if (!val) continue;
    if (MEANINGFUL_SPAN_ATTRS.has(name) || name.startsWith('data-')) {
      return true;
    }
  }
  return false;
}

function hasRenderableInnerContent(inner: string): boolean {
  return inner.trim().length > 0;
}

/**
 * Serializes an element's inline content into text with paired formatting placeholders
 * (`{{0}}...{{/0}}`) and atomic protected spans (`{{c0}}`).
 * When no inline tags require preservation, returns plain normalized text with `hasTags: false`.
 */
export function serializeInlineContent(element: Element): SerializedInlineContent {
  const paired = new Map<number, Element>();
  const atomic = new Map<number, Element>();
  let nextPairedId = 0;
  let nextAtomicId = 0;

  const walk = (node: Node, out: string[]): void => {
    if (node.nodeType === 3) {
      out.push(node.nodeValue ?? '');
      return;
    }
    if (node.nodeType !== 1) return;

    const child = node as Element;
    if (isOwnMarkerElement(child)) return;

    const tag = child.tagName.toUpperCase();
    if (SKIP_INLINE_TAGS.has(tag)) return;

    if (tag === 'BR') {
      out.push('\n');
      return;
    }

    if (ATOMIC_INLINE_TAGS.has(tag)) {
      const id = nextAtomicId;
      nextAtomicId += 1;
      const clone = child.cloneNode(true) as Element;
      sanitizeElementAttributes(clone, true);
      atomic.set(id, clone);
      out.push(`{{c${id}}}`);
      return;
    }

    const shouldWrap =
      PAIRED_INLINE_TAGS.has(tag) && (tag !== 'SPAN' || isMeaningfulSpan(child));

    if (shouldWrap) {
      const id = nextPairedId;
      nextPairedId += 1;
      const innerParts: string[] = [];
      for (let i = 0; i < child.childNodes.length; i += 1) {
        walk(child.childNodes[i], innerParts);
      }
      const inner = innerParts.join('');
      if (!hasRenderableInnerContent(inner)) {
        // Keep IDs gapless when an empty wrapper produces no renderable content.
        if (nextPairedId === id + 1) {
          nextPairedId = id;
        }
        out.push(inner);
        return;
      }
      const clone = child.cloneNode(false) as Element;
      sanitizeElementAttributes(clone, false);
      paired.set(id, clone);
      out.push(`{{${id}}}${inner}{{/${id}}}`);
      return;
    }

    for (let i = 0; i < child.childNodes.length; i += 1) {
      walk(child.childNodes[i], out);
    }
  };

  const parts: string[] = [];
  for (let i = 0; i < element.childNodes.length; i += 1) {
    walk(element.childNodes[i], parts);
  }

  const text = normalizeInlineText(parts.join(''));
  const hasTags = paired.size > 0 || atomic.size > 0;
  return {
    text,
    map: { paired, atomic },
    hasTags,
  };
}

/**
 * Removes inline placeholder tokens (`{{0}}`, `{{/0}}`, `{{c0}}`) for clean plain-text fallback.
 */
export function stripInlinePlaceholders(text: string): string {
  return text.replace(INLINE_PLACEHOLDER_RE, '');
}

type Token =
  | { kind: 'text'; value: string }
  | { kind: 'open'; id: number }
  | { kind: 'close'; id: number }
  | { kind: 'atomic'; id: number };

function tokenizeTranslated(text: string): Token[] {
  const tokens: Token[] = [];
  INLINE_TOKEN_RE.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'text', value: text.slice(lastIndex, match.index) });
    }
    if (match[3]) {
      const atomicId = Number.parseInt(match[3].slice(1), 10);
      tokens.push({ kind: 'atomic', id: atomicId });
    } else if (match[1]) {
      const closeId = Number.parseInt(match[2], 10);
      tokens.push({ kind: 'close', id: closeId });
    } else {
      const openId = Number.parseInt(match[2], 10);
      tokens.push({ kind: 'open', id: openId });
    }
    lastIndex = INLINE_TOKEN_RE.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ kind: 'text', value: text.slice(lastIndex) });
  }

  return tokens;
}

function validateTokensAgainstMap(tokens: Token[], map: InlineTagMap): boolean {
  const openCounts = new Map<number, number>();
  const closeCounts = new Map<number, number>();
  const atomicCounts = new Map<number, number>();
  const stack: number[] = [];

  for (const token of tokens) {
    if (token.kind === 'text') continue;

    if (token.kind === 'atomic') {
      if (!map.atomic.has(token.id)) return false;
      atomicCounts.set(token.id, (atomicCounts.get(token.id) ?? 0) + 1);
      continue;
    }

    if (token.kind === 'open') {
      if (!map.paired.has(token.id)) return false;
      openCounts.set(token.id, (openCounts.get(token.id) ?? 0) + 1);
      stack.push(token.id);
      continue;
    }

    // Close token
    if (!map.paired.has(token.id)) return false;
    closeCounts.set(token.id, (closeCounts.get(token.id) ?? 0) + 1);
    const top = stack.pop();
    if (top !== token.id) return false;
  }

  if (stack.length !== 0) return false;

  for (const id of map.paired.keys()) {
    if (openCounts.get(id) !== 1 || closeCounts.get(id) !== 1) return false;
  }

  for (const id of map.atomic.keys()) {
    if (atomicCounts.get(id) !== 1) return false;
  }

  return true;
}

/**
 * Reconstructs a safe DOM `DocumentFragment` from translated text and its `InlineTagMap`
 * without ever touching `innerHTML`.
 * If any placeholder is missing, duplicated, unknown, or mis-nested, gracefully strips all
 * placeholder tokens and returns a plain `TextNode`.
 */
export function buildFragmentFromTranslated(
  translated: string,
  map: InlineTagMap,
): DocumentFragment {
  const frag = document.createDocumentFragment();
  if (!translated) return frag;

  const tokens = tokenizeTranslated(translated);
  if (!validateTokensAgainstMap(tokens, map)) {
    frag.appendChild(document.createTextNode(stripInlinePlaceholders(translated)));
    return frag;
  }

  const stack: Node[] = [frag];

  for (const token of tokens) {
    const parent = stack[stack.length - 1];

    if (token.kind === 'text') {
      if (token.value) {
        parent.appendChild(document.createTextNode(token.value));
      }
      continue;
    }

    if (token.kind === 'atomic') {
      const template = map.atomic.get(token.id);
      if (template) {
        const clone = template.cloneNode(true) as Element;
        sanitizeElementAttributes(clone, true);
        parent.appendChild(clone);
      }
      continue;
    }

    if (token.kind === 'open') {
      const template = map.paired.get(token.id);
      if (template) {
        const el = template.cloneNode(false) as Element;
        sanitizeElementAttributes(el, false);
        parent.appendChild(el);
        stack.push(el);
      }
      continue;
    }

    // Close token
    if (stack.length > 1) {
      stack.pop();
    }
  }

  return frag;
}
