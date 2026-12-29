import type {
  LanguageCode,
  SelectionLookupExample,
  SelectionLookupResult,
} from '@/shared/types';
import { stripThinkingBlocks } from './adapters/shared';

export interface ParsedBatchResult {
  matched: Map<number, string>;
  missingIds: number[];
}

const VALID_LANG_CODES = new Set<LanguageCode | 'unknown'>([
  'zh-CN',
  'zh-TW',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'ru',
  'pt',
  'it',
  'ar',
  'unknown',
]);

function stripOuterCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:[a-zA-Z0-9_-]+)?\s*\r?\n([\s\S]*?)\r?\n```$/);
  if (fenceMatch) {
    return fenceMatch[1].trim();
  }
  return trimmed.replace(/^```[a-zA-Z0-9_-]*\s*$/gm, '').trim();
}

function unwrapCdata(value: string): { text: string; isCdata: boolean } {
  const trimmed = value.trim();
  const match = trimmed.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return match ? { text: match[1].trim(), isCdata: true } : { text: trimmed, isCdata: false };
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractXmlTags(text: string, expectedSet: Set<number>): Map<number, string> {
  const matched = new Map<number, string>();
  const tagRegex = /<t\b[^>]*\bid\s*=\s*(?:"(\d+)"|'(\d+)'|(\d+))[^>]*>([\s\S]*?)<\/t\s*>/gi;

  let m: RegExpExecArray | null;
  while ((m = tagRegex.exec(text)) !== null) {
    const idStr = m[1] ?? m[2] ?? m[3];
    const id = Number.parseInt(idStr, 10);
    if (!Number.isInteger(id) || !expectedSet.has(id)) continue;

    const rawValue = m[4] ?? '';
    const unwrapped = unwrapCdata(rawValue);
    const cleaned = (unwrapped.isCdata ? unwrapped.text : decodeXmlEntities(unwrapped.text)).trim();
    if (cleaned) {
      matched.set(id, cleaned);
    }
  }
  return matched;
}

function tryParseJsonPayload(text: string): unknown {
  const candidates: string[] = [text];
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(text.slice(firstBrace, lastBrace + 1));
  }
  const firstBracket = text.indexOf('[');
  const lastBracket = text.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    candidates.push(text.slice(firstBracket, lastBracket + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try next candidate slice.
    }
  }
  return undefined;
}

function extractFromJson(
  text: string,
  expectedIds: number[],
  expectedSet: Set<number>,
): Map<number, string> {
  const matched = new Map<number, string>();
  const parsed = tryParseJsonPayload(text);
  if (parsed === undefined || parsed === null) return matched;

  const consumeArray = (arr: unknown[]) => {
    // Array of plain strings matching exact expected length.
    if (arr.length === expectedIds.length && arr.every((el) => typeof el === 'string')) {
      for (let i = 0; i < expectedIds.length; i += 1) {
        const val = (arr[i] as string).trim();
        if (val) matched.set(expectedIds[i], val);
      }
      return;
    }
    for (const entry of arr) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const rawId = obj.id;
      const id =
        typeof rawId === 'number'
          ? rawId
          : typeof rawId === 'string' && /^\d+$/.test(rawId.trim())
            ? Number.parseInt(rawId.trim(), 10)
            : NaN;
      if (!Number.isInteger(id) || !expectedSet.has(id)) continue;
      const rawText = obj.translation ?? obj.text ?? obj.value ?? obj.target;
      if (typeof rawText === 'string' && rawText.trim()) {
        matched.set(id, rawText.trim());
      }
    }
  };

  if (Array.isArray(parsed)) {
    consumeArray(parsed);
    return matched;
  }

  if (typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      consumeArray(obj.items);
      if (matched.size > 0) return matched;
    }
    if (Array.isArray(obj.translations)) {
      consumeArray(obj.translations);
      if (matched.size > 0) return matched;
    }
    for (const [key, val] of Object.entries(obj)) {
      if (!/^\d+$/.test(key.trim())) continue;
      const id = Number.parseInt(key.trim(), 10);
      if (!expectedSet.has(id)) continue;
      if (typeof val === 'string' && val.trim()) {
        matched.set(id, val.trim());
      }
    }
  }

  return matched;
}

function extractNumberedLines(text: string, expectedSet: Set<number>): Map<number, string> {
  const matched = new Map<number, string>();
  const lines = text.split(/\r?\n/);
  let currentId: number | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (currentId !== null && expectedSet.has(currentId)) {
      const joined = buffer.join('\n').trim();
      if (joined) matched.set(currentId, joined);
    }
    currentId = null;
    buffer = [];
  };

  for (const line of lines) {
    const match = line.match(/^\s*(?:\[(\d+)\]|(\d+)\s*[.):：])\s*(.+)$/);
    if (match) {
      const id = Number.parseInt(match[1] ?? match[2], 10);
      if (Number.isInteger(id) && expectedSet.has(id)) {
        flush();
        currentId = id;
        buffer.push(match[3]);
        continue;
      }
    }
    if (currentId !== null && line.trim()) {
      buffer.push(line.trim());
    }
  }
  flush();

  return matched;
}

/**
 * Parses a structured batch translation response into `{ matched, missingIds }`.
 * Recovery order:
 * 1. Strict `<t id="N">...</t>` XML-like tags (handles quotes, whitespace, CDATA).
 * 2. Fallback JSON array / object extraction.
 * 3. Fallback numbered-line recovery (`0: ...`, `[0] ...`, `0. ...`).
 */
export function parseBatchResponse(raw: string, expectedIds: number[]): ParsedBatchResult {
  const expectedSet = new Set(expectedIds);
  const cleaned = stripOuterCodeFences(stripThinkingBlocks(raw));

  if (!cleaned || expectedIds.length === 0) {
    return { matched: new Map(), missingIds: [...expectedIds] };
  }

  let matched = extractXmlTags(cleaned, expectedSet);
  if (matched.size === 0) {
    matched = extractFromJson(cleaned, expectedIds, expectedSet);
  }
  if (matched.size === 0) {
    matched = extractNumberedLines(cleaned, expectedSet);
  }

  const missingIds = expectedIds.filter((id) => !matched.has(id));
  return { matched, missingIds };
}

type PlaceholderToken =
  | { kind: 'open'; id: string; raw: string }
  | { kind: 'close'; id: string; raw: string }
  | { kind: 'atomic'; id: string; raw: string };

const PLACEHOLDER_TOKEN_REGEX = /\{\{(?:(\/)?(\d+)|(c\d+))\}\}/g;

function tokenizePlaceholders(text: string): PlaceholderToken[] {
  const tokens: PlaceholderToken[] = [];
  PLACEHOLDER_TOKEN_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PLACEHOLDER_TOKEN_REGEX.exec(text)) !== null) {
    if (m[3]) {
      tokens.push({ kind: 'atomic', id: m[3], raw: m[0] });
    } else if (m[1]) {
      tokens.push({ kind: 'close', id: m[2], raw: m[0] });
    } else {
      tokens.push({ kind: 'open', id: m[2], raw: m[0] });
    }
  }
  return tokens;
}

function hasValidPairNesting(tokens: PlaceholderToken[], pairedIds: Set<string>): boolean {
  const stack: string[] = [];
  for (const token of tokens) {
    if (token.kind === 'atomic' || !pairedIds.has(token.id)) continue;
    if (token.kind === 'open') {
      stack.push(token.id);
    } else {
      const top = stack.pop();
      if (top !== token.id) return false;
    }
  }
  return stack.length === 0;
}

function countMapMatches(expected: Map<string, number>, actual: Map<string, number>): boolean {
  for (const [key, count] of expected.entries()) {
    if ((actual.get(key) ?? 0) !== count) return false;
  }
  return true;
}

/**
 * Extracts inline placeholder tokens such as `{{0}}`, `{{/0}}`, and `{{c0}}` from a string.
 */
export function extractPlaceholders(text: string): string[] {
  return tokenizePlaceholders(text).map((t) => t.raw);
}

/**
 * Returns true if every placeholder present in `source` is preserved in `translated`:
 * - Atomic placeholders (`{{cN}}`) and standalone numeric tags (`{{N}}` without `{{/N}}`)
 *   must appear with the exact same count.
 * - Paired inline formatting tags (`{{N}}...{{/N}}`) must appear with exact matching
 *   open/close counts and valid nesting order.
 */
export function hasPreservedPlaceholders(source: string, translated: string): boolean {
  const srcTokens = tokenizePlaceholders(source);
  if (srcTokens.length === 0) return true;

  const transTokens = tokenizePlaceholders(translated);

  const srcAtomic = new Map<string, number>();
  const srcOpen = new Map<string, number>();
  const srcClose = new Map<string, number>();
  for (const t of srcTokens) {
    if (t.kind === 'atomic') {
      srcAtomic.set(t.id, (srcAtomic.get(t.id) ?? 0) + 1);
    } else if (t.kind === 'open') {
      srcOpen.set(t.id, (srcOpen.get(t.id) ?? 0) + 1);
    } else {
      srcClose.set(t.id, (srcClose.get(t.id) ?? 0) + 1);
    }
  }

  const transAtomic = new Map<string, number>();
  const transOpen = new Map<string, number>();
  const transClose = new Map<string, number>();
  for (const t of transTokens) {
    if (t.kind === 'atomic') {
      transAtomic.set(t.id, (transAtomic.get(t.id) ?? 0) + 1);
    } else if (t.kind === 'open') {
      transOpen.set(t.id, (transOpen.get(t.id) ?? 0) + 1);
    } else {
      transClose.set(t.id, (transClose.get(t.id) ?? 0) + 1);
    }
  }

  if (!countMapMatches(srcAtomic, transAtomic)) return false;

  const allNumericIds = new Set<string>([...srcOpen.keys(), ...srcClose.keys()]);
  const pairedIds = new Set<string>();
  for (const id of allNumericIds) {
    const oSrc = srcOpen.get(id) ?? 0;
    const cSrc = srcClose.get(id) ?? 0;
    if ((transOpen.get(id) ?? 0) !== oSrc) return false;
    if ((transClose.get(id) ?? 0) !== cSrc) return false;
    if (oSrc > 0 && oSrc === cSrc) {
      pairedIds.add(id);
    }
  }

  if (pairedIds.size === 0) return true;

  if (hasValidPairNesting(srcTokens, pairedIds)) {
    return hasValidPairNesting(transTokens, pairedIds);
  }

  // If source itself had cross-nested pairs, enforce per-ID balance individually.
  for (const id of pairedIds) {
    if (!hasValidPairNesting(transTokens, new Set([id]))) return false;
  }
  return true;
}

function normalizeExamples(raw: unknown): SelectionLookupExample[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const results: SelectionLookupExample[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const source =
      typeof obj.source === 'string'
        ? obj.source.trim()
        : typeof obj.en === 'string'
          ? obj.en.trim()
          : typeof obj.original === 'string'
            ? obj.original.trim()
            : '';
    const target =
      typeof obj.target === 'string'
        ? obj.target.trim()
        : typeof obj.zh === 'string'
          ? obj.zh.trim()
          : typeof obj.translation === 'string'
            ? obj.translation.trim()
            : '';
    if (source && target) {
      results.push({ source, target });
    }
  }
  return results.length > 0 ? results : undefined;
}

/**
 * Parses a selection lookup response into `SelectionLookupResult` matching
 * `src/shared/types.ts`. Falls back cleanly to plain text if JSON parsing fails.
 */
export function parseSelectionResponse(
  raw: string,
  fallbackDetectedLang: LanguageCode | 'unknown' = 'unknown',
): SelectionLookupResult {
  const cleaned = stripOuterCodeFences(stripThinkingBlocks(raw));
  if (!cleaned) {
    return { translation: '', detectedLang: fallbackDetectedLang };
  }

  const parsed = tryParseJsonPayload(cleaned);
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    const translation =
      typeof obj.translation === 'string' && obj.translation.trim()
        ? obj.translation.trim()
        : '';

    if (translation) {
      const phonetic =
        typeof obj.phonetic === 'string' && obj.phonetic.trim()
          ? obj.phonetic.trim()
          : undefined;
      const partOfSpeech =
        typeof obj.partOfSpeech === 'string' && obj.partOfSpeech.trim()
          ? obj.partOfSpeech.trim()
          : undefined;

      let explanation: string | undefined;
      if (typeof obj.explanation === 'string' && obj.explanation.trim()) {
        explanation = obj.explanation.trim();
      } else if (Array.isArray(obj.definitions)) {
        const defs = obj.definitions
          .filter((d): d is string => typeof d === 'string' && Boolean(d.trim()))
          .map((d) => d.trim());
        if (defs.length > 0) explanation = defs.join('；');
      }

      const examples = normalizeExamples(obj.examples);
      const rawLang = typeof obj.detectedLang === 'string' ? obj.detectedLang.trim() : '';
      const detectedLang = VALID_LANG_CODES.has(rawLang as LanguageCode | 'unknown')
        ? (rawLang as LanguageCode | 'unknown')
        : fallbackDetectedLang;

      return {
        translation,
        ...(phonetic ? { phonetic } : {}),
        ...(partOfSpeech ? { partOfSpeech } : {}),
        ...(explanation ? { explanation } : {}),
        ...(examples ? { examples } : {}),
        detectedLang,
      };
    }
  }

  // Graceful plain-text fallback when the model replies without JSON.
  return {
    translation: cleaned,
    detectedLang: fallbackDetectedLang,
  };
}
