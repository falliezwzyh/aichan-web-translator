import type { ExtensionConfig, LanguageCode } from './types';

// Common Traditional-only vs Simplified-only Han character sets for fast heuristic distinction.
const TRADITIONAL_ONLY_CHARS = new Set(
  '體臺灣國學繁體這來為說時會過發對個開關後點與業產門長書寫讀電風馬魚鳥龍龜齊齒歲應當經進還實頭問間題圖畫邊見觀愛覺無東車紅線級網經結給統總約記設該話語請讓變買賣錢銀鐵鐘鏡門開關陰陽際難響類體高點黨齊麗龍龜萬專兩嚴豐舉樂習買雲亞親',
);

const SIMPLIFIED_ONLY_CHARS = new Set(
  '体台湾国学简体这来为说时会过发对个开关后点与业产门长书写读电风马鱼鸟龙龟齐齿岁应当经进还实头问间题图画边见观爱觉无东车红线级网经结给统总约记设该话语请让变买卖钱银铁钟镜门开关阴阳际难响类体高点党齐丽龙龟万专两严丰举乐习买云亚亲',
);

// Remove characters that happen to overlap in the two sets (safety guard).
for (const ch of [...TRADITIONAL_ONLY_CHARS]) {
  if (SIMPLIFIED_ONLY_CHARS.has(ch)) {
    TRADITIONAL_ONLY_CHARS.delete(ch);
    SIMPLIFIED_ONLY_CHARS.delete(ch);
  }
}

type LatinLang = 'en' | 'fr' | 'de' | 'es' | 'pt' | 'it';

const LATIN_STOPWORDS: Record<LatinLang, Set<string>> = {
  en: new Set([
    'the',
    'and',
    'for',
    'that',
    'with',
    'you',
    'this',
    'from',
    'have',
    'are',
    'not',
    'but',
    'your',
    'what',
    'will',
    'can',
    'about',
    'which',
    'their',
    'would',
    'there',
    'been',
    'when',
    'more',
    'into',
  ]),
  fr: new Set([
    'les',
    'des',
    'est',
    'une',
    'dans',
    'pour',
    'que',
    'qui',
    'pas',
    'sur',
    'plus',
    'avec',
    'vous',
    'nous',
    'mais',
    'sont',
    'cette',
    'tout',
    'être',
    'avoir',
    'aux',
    'elle',
    'leur',
    'très',
  ]),
  de: new Set([
    'der',
    'die',
    'das',
    'und',
    'ist',
    'ein',
    'eine',
    'nicht',
    'mit',
    'auf',
    'für',
    'von',
    'sich',
    'dem',
    'den',
    'auch',
    'sind',
    'werden',
    'wie',
    'über',
    'aber',
    'nach',
    'oder',
    'kann',
    'wir',
  ]),
  es: new Set([
    'que',
    'los',
    'las',
    'del',
    'por',
    'con',
    'una',
    'para',
    'como',
    'más',
    'pero',
    'sus',
    'este',
    'esta',
    'todo',
    'sobre',
    'entre',
    'cuando',
    'muy',
    'sin',
    'también',
    'puede',
    'hay',
    'son',
  ]),
  pt: new Set([
    'que',
    'não',
    'com',
    'uma',
    'para',
    'por',
    'mais',
    'como',
    'mas',
    'dos',
    'das',
    'foi',
    'seu',
    'sua',
    'são',
    'você',
    'isso',
    'também',
    'pelo',
    'pela',
    'está',
    'muito',
    'pode',
    'entre',
  ]),
  it: new Set([
    'che',
    'per',
    'con',
    'una',
    'sono',
    'del',
    'della',
    'gli',
    'nel',
    'non',
    'più',
    'come',
    'anche',
    'questo',
    'questa',
    'essere',
    'alla',
    'degli',
    'delle',
    'tutto',
    'può',
    'stato',
    'molto',
    'fra',
  ]),
};

const URL_PATTERN = /https?:\/\/\S+|www\.\S+/gi;
const EMAIL_PATTERN = /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g;

function stripNoise(text: string): string {
  return text.replace(URL_PATTERN, ' ').replace(EMAIL_PATTERN, ' ').trim();
}

function hasAnyLetter(text: string): boolean {
  return /\p{L}/u.test(text);
}

function detectChineseVariant(text: string): 'zh-CN' | 'zh-TW' {
  let trad = 0;
  let simp = 0;
  for (const ch of text) {
    if (TRADITIONAL_ONLY_CHARS.has(ch)) trad += 1;
    else if (SIMPLIFIED_ONLY_CHARS.has(ch)) simp += 1;
  }
  return trad > simp ? 'zh-TW' : 'zh-CN';
}

function detectLatinLanguage(cleaned: string, latinCount: number): LanguageCode | 'unknown' {
  if (latinCount < 2) return 'unknown';

  const lower = cleaned.toLowerCase();
  const words = lower.match(/\p{Script=Latin}+/gu) ?? [];

  const scores: Record<LatinLang, number> = {
    en: 0,
    fr: 0,
    de: 0,
    es: 0,
    pt: 0,
    it: 0,
  };

  for (const word of words) {
    for (const lang of Object.keys(LATIN_STOPWORDS) as LatinLang[]) {
      if (LATIN_STOPWORDS[lang].has(word)) {
        scores[lang] += 2;
      }
    }
  }

  // Distinct diacritic / letter signals.
  if (/[äöüß]/.test(lower)) scores.de += 4;
  if (/[ñ¿¡]/.test(lower)) scores.es += 5;
  if (/[ãõç]/.test(lower)) scores.pt += 4;
  if (/[œçàèêëîïôùû]/.test(lower)) scores.fr += 2.5;
  if (/[àèéìòù]/.test(lower) && /\b(gli|della|degli|che|sono|questa|questo)\b/.test(lower)) {
    scores.it += 3;
  }

  let bestLang: LatinLang = 'en';
  let bestScore = scores.en;

  for (const lang of Object.keys(scores) as LatinLang[]) {
    if (scores[lang] > bestScore) {
      bestScore = scores[lang];
      bestLang = lang;
    }
  }

  if (bestScore > 0) return bestLang;

  // Fallback to English when text is predominantly Latin letters.
  return latinCount >= 3 ? 'en' : 'unknown';
}

export function detectLanguage(text: string): LanguageCode | 'unknown' {
  const cleaned = stripNoise(text);
  if (!cleaned || !hasAnyLetter(cleaned)) return 'unknown';

  let han = 0;
  let kana = 0;
  let hangul = 0;
  let cyrillic = 0;
  let arabic = 0;
  let latin = 0;

  for (const ch of cleaned) {
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(ch)) kana += 1;
    else if (/\p{Script=Han}/u.test(ch)) han += 1;
    else if (/\p{Script=Hangul}/u.test(ch)) hangul += 1;
    else if (/\p{Script=Cyrillic}/u.test(ch)) cyrillic += 1;
    else if (/\p{Script=Arabic}/u.test(ch)) arabic += 1;
    else if (/\p{Script=Latin}/u.test(ch)) latin += 1;
  }

  const totalLetters = han + kana + hangul + cyrillic + arabic + latin;
  if (totalLetters === 0) return 'unknown';

  // Japanese uses kana alongside kanji; any notable kana presence signals Japanese.
  if (kana >= 1 && (kana + han) >= latin * 0.4 && kana + han >= hangul && kana + han >= cyrillic) {
    return 'ja';
  }

  if (hangul > 0 && hangul >= han && hangul >= cyrillic && hangul >= arabic && hangul >= latin * 0.5) {
    return 'ko';
  }

  if (arabic > 0 && arabic >= han && arabic >= cyrillic && arabic >= latin * 0.5) {
    return 'ar';
  }

  if (cyrillic > 0 && cyrillic >= han && cyrillic >= latin * 0.5) {
    return 'ru';
  }

  if (han > 0 && han >= latin * 0.35) {
    return detectChineseVariant(cleaned);
  }

  if (latin > 0) {
    return detectLatinLanguage(cleaned, latin);
  }

  return 'unknown';
}

export function resolveTargetLanguage(
  sampleText: string,
  config: Pick<ExtensionConfig, 'defaultTargetLang' | 'reverseTargetLang'>,
): LanguageCode {
  const detected = detectLanguage(sampleText);
  if (detected !== 'unknown' && detected === config.defaultTargetLang) {
    return config.reverseTargetLang;
  }
  return config.defaultTargetLang;
}

export function shouldSkipForSameLang(text: string, targetLang: LanguageCode): boolean {
  const cleaned = stripNoise(text);
  if (!cleaned || !hasAnyLetter(cleaned)) return true;

  const detected = detectLanguage(cleaned);
  if (detected === 'unknown') return false;

  return detected === targetLang;
}
