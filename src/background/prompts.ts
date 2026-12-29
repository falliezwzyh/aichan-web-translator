import { DEFAULT_SYSTEM_PROMPT, LANGUAGE_MAP } from '@/shared/constants';
import type { GlossaryEntry, LanguageCode, TranslationItem } from '@/shared/types';
import { formatGlossaryBlock } from './glossary';

export const PROMPT_VERSION = 'v3';

export interface PromptPair {
  systemPrompt: string;
  userPrompt: string;
}

function describeLanguage(code: LanguageCode | 'auto' | undefined): string {
  if (!code || code === 'auto') return 'the detected source language';
  const info = LANGUAGE_MAP[code];
  if (!info) return code;
  return `${info.name} (${info.code})`;
}

export function resolveEffectiveSystemPrompt(customPrompt?: string): string {
  const trimmed = customPrompt?.trim() ?? '';
  return trimmed || DEFAULT_SYSTEM_PROMPT;
}

/**
 * Builds strict XML-tag batch translation prompts (`<t id="0">...</t>`).
 * Using explicit numeric IDs guarantees mismatch detection and partial recovery
 * without shifting items across paragraphs.
 */
export function buildBatchPrompts(params: {
  items: TranslationItem[];
  targetLang: LanguageCode;
  sourceLang?: LanguageCode | 'auto';
  customPrompt?: string;
  glossary?: GlossaryEntry[];
  pageTitle?: string;
}): PromptPair {
  const baseSystem = resolveEffectiveSystemPrompt(params.customPrompt);
  const targetDesc = describeLanguage(params.targetLang);
  const sourceDesc = describeLanguage(params.sourceLang);
  const glossaryBlock = formatGlossaryBlock(params.glossary ?? []);

  const protocolRules = [
    `Translate each input segment from ${sourceDesc} into ${targetDesc}.`,
    'Output format (MANDATORY):',
    '- Wrap each translated segment in `<t id="N">...</t>` using the EXACT numeric id from the input.',
    '- Output ONLY the `<t id="N">...</t>` tags in order. Do NOT add explanations, notes, greetings, or markdown code fences.',
    '- Never merge, split, omit, or reorder segments.',
    '- Preserve paired inline formatting tags (`{{0}}...{{/0}}`, `{{1}}...{{/1}}`) wrapping the translated words that correspond to the original phrase, keeping exact tag indices and proper nesting (never drop, rename, swap, duplicate, or leave unclosed tags).',
    '- Preserve atomic placeholders (`{{c0}}`, `{{c1}}`) and standalone placeholders (e.g. `{{0}}` without a closing `{{/0}}`) verbatim without translating, duplicating, or deleting them.',
    '- Preserve code identifiers, URLs, numbers, units (e.g. tok/s, ms), common tech acronyms (AI, LLM, API, GPU, token), company/site brands (e.g. Google, OpenAI, Anthropic, GitHub, Artificial Analysis), and AI model names (e.g. Gemini Helium, GPT, Claude, DeepSeek, Qwen, Kimi, Grok) verbatim without translating them.',
    '- Keep natural spacing between Chinese and Latin words/numbers (e.g. "关于 AI 趋势").',
    params.pageTitle?.trim() ? `Page context title (for tone/disambiguation only, do not output): ${params.pageTitle.trim().slice(0, 120)}` : '',
    glossaryBlock,
  ]
    .filter(Boolean)
    .join('\n');

  const systemPrompt = `${baseSystem}\n\n${protocolRules}`;

  const userPrompt = params.items
    .map((item, idx) => `<t id="${idx}">${item.text}</t>`)
    .join('\n');

  return { systemPrompt, userPrompt };
}

/**
 * Builds a single-item strict translation prompt used during partial mismatch
 * recovery so a dropped segment is repaired cleanly on its own.
 */
export function buildSingleRetryPrompts(params: {
  text: string;
  targetLang: LanguageCode;
  sourceLang?: LanguageCode | 'auto';
  customPrompt?: string;
  glossary?: GlossaryEntry[];
}): PromptPair {
  const baseSystem = resolveEffectiveSystemPrompt(params.customPrompt);
  const targetDesc = describeLanguage(params.targetLang);
  const glossaryBlock = formatGlossaryBlock(params.glossary ?? []);

  const systemPrompt = [
    baseSystem,
    `Translate the user's text into ${targetDesc}.`,
    'Return ONLY the translated text without XML tags, markdown fences, quotes, or commentary.',
    'Preserve paired inline formatting tags (`{{0}}...{{/0}}`, `{{1}}...{{/1}}`) wrapping the translated words that correspond to the original phrase, keeping exact tag indices and proper nesting (never drop, rename, swap, duplicate, or leave unclosed tags).',
    'Preserve atomic placeholders (`{{c0}}`, `{{c1}}`) and standalone placeholders (e.g. `{{0}}` without a closing `{{/0}}`) verbatim without translating, duplicating, or deleting them.',
    'Preserve URLs, numbers, units, tech acronyms (AI, LLM, API, token, tok/s), brand/site names (e.g. Artificial Analysis, Google, GitHub), and AI model names (e.g. Gemini Helium, Claude, DeepSeek) verbatim.',
    glossaryBlock,
  ]
    .filter(Boolean)
    .join('\n');

  return { systemPrompt, userPrompt: params.text };
}

/**
 * Builds a compact structured JSON lookup prompt matching `SelectionLookupResult`.
 */
export function buildSelectionPrompts(params: {
  text: string;
  context?: string;
  targetLang: LanguageCode;
  customPrompt?: string;
  glossary?: GlossaryEntry[];
}): PromptPair {
  const targetDesc = describeLanguage(params.targetLang);
  const glossaryBlock = formatGlossaryBlock(params.glossary ?? []);
  const customNote = params.customPrompt?.trim()
    ? `Additional style preference: ${params.customPrompt.trim()}\n`
    : '';

  const systemPrompt = [
    'You are a concise, accurate dictionary and contextual translation assistant.',
    `Translate the selected text into ${targetDesc}.`,
    customNote + 'Respond with ONLY a valid JSON object matching this exact schema (no markdown fences, no commentary):',
    '{"translation":"string","phonetic":"string (IPA, only for a single word/short phrase, else empty)","partOfSpeech":"string (only for a word/short phrase, else empty)","explanation":"string (concise meaning or usage note in target language)","examples":[{"source":"string","target":"string"}],"detectedLang":"zh-CN|zh-TW|en|ja|ko|fr|de|es|ru|pt|it|ar|unknown"}',
    'Keep `examples` concise (0 to 2 short bilingual examples for words; [] for long sentences/paragraphs).',
    'If the selected text is a sentence or paragraph, focus on a natural `translation` and leave phonetic/partOfSpeech empty.',
    glossaryBlock,
  ]
    .filter(Boolean)
    .join('\n');

  const parts = [`Selected text:\n${params.text.trim()}`];
  if (params.context?.trim()) {
    parts.push(`Surrounding context (for disambiguation only):\n${params.context.trim().slice(0, 400)}`);
  }

  return {
    systemPrompt,
    userPrompt: parts.join('\n\n'),
  };
}
