import type { GlossaryEntry } from '@/shared/types';

/**
 * Fast, deterministic 64-bit FNV-1a-style hex digest (two independent 32-bit
 * lanes) safe for synchronous use in MV3 service workers and unit tests.
 */
export function hashString(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isWordBoundaryChar(ch: string): boolean {
  return /^[A-Za-z0-9_]$/.test(ch);
}

function matchesTerm(haystack: string, haystackLower: string, term: string): boolean {
  const trimmed = term.trim();
  if (!trimmed) return false;
  const termLower = trimmed.toLowerCase();

  // Quick reject before regex boundary matching.
  if (!haystackLower.includes(termLower)) return false;

  const needsStartBoundary = isWordBoundaryChar(trimmed[0]);
  const needsEndBoundary = isWordBoundaryChar(trimmed[trimmed.length - 1]);

  if (!needsStartBoundary && !needsEndBoundary) {
    return true;
  }

  const startPrefix = needsStartBoundary ? '(?:^|[^A-Za-z0-9_])' : '';
  const endSuffix = needsEndBoundary ? '(?=$|[^A-Za-z0-9_])' : '';
  const pattern = new RegExp(`${startPrefix}${escapeRegExp(trimmed)}${endSuffix}`, 'i');
  return pattern.test(haystack);
}

/**
 * Filters glossary entries down to ONLY enabled terms that actually appear in
 * the provided text batch (case-insensitive, word-boundary-aware for Latin/ASCII
 * terms and substring-aware for CJK terms).
 */
export function filterRelevantGlossary(
  entries: GlossaryEntry[],
  texts: string[],
): GlossaryEntry[] {
  if (!Array.isArray(entries) || entries.length === 0 || texts.length === 0) {
    return [];
  }

  const combined = texts.join('\n');
  if (!combined.trim()) return [];
  const combinedLower = combined.toLowerCase();

  const matched: GlossaryEntry[] = [];
  const seen = new Set<string>();

  for (const entry of entries) {
    if (!entry || !entry.enabled) continue;
    const source = entry.source?.trim();
    const target = entry.target?.trim();
    if (!source || !target) continue;

    const dedupeKey = source.toLowerCase();
    if (seen.has(dedupeKey)) continue;

    if (matchesTerm(combined, combinedLower, source)) {
      seen.add(dedupeKey);
      matched.push({
        ...entry,
        source,
        target,
        note: entry.note?.trim() || undefined,
      });
    }
  }

  // Prefer longer terms first so multi-word phrases take precedence in prompts.
  matched.sort((a, b) => b.source.length - a.source.length || a.source.localeCompare(b.source));
  return matched;
}

export function computeGlossaryHash(entries: GlossaryEntry[]): string {
  const canonical = entries
    .filter((e) => e && e.enabled && e.source?.trim() && e.target?.trim())
    .map((e) => [e.source.trim().toLowerCase(), e.target.trim()] as const)
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  if (canonical.length === 0) return 'g0';
  return `g${hashString(JSON.stringify(canonical))}`;
}

export function computePromptHash(customPrompt: string, promptVersion = 'v1'): string {
  const normalized = `${promptVersion}\0${customPrompt.trim()}`;
  return `p${hashString(normalized)}`;
}

export function formatGlossaryBlock(entries: GlossaryEntry[]): string {
  if (entries.length === 0) return '';
  const lines = entries.map((entry) =>
    entry.note ? `- ${entry.source} => ${entry.target} (${entry.note})` : `- ${entry.source} => ${entry.target}`,
  );
  return `Glossary (strictly follow these translations):\n${lines.join('\n')}`;
}
