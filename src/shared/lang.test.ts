import { describe, expect, it } from 'vitest';
import {
  detectLanguage,
  resolveTargetLanguage,
  shouldSkipForSameLang,
} from './lang';

describe('detectLanguage', () => {
  it('returns unknown for empty, numeric, punctuation, or URL-only strings', () => {
    expect(detectLanguage('')).toBe('unknown');
    expect(detectLanguage('   \n\t  ')).toBe('unknown');
    expect(detectLanguage('1234567890')).toBe('unknown');
    expect(detectLanguage('$49.99 / €20.00')).toBe('unknown');
    expect(detectLanguage('https://example.com/docs/intro')).toBe('unknown');
    expect(detectLanguage('user@example.com')).toBe('unknown');
  });

  it('distinguishes Simplified and Traditional Chinese', () => {
    expect(detectLanguage('这是一个支持沉浸式双语翻译的浏览器扩展。')).toBe('zh-CN');
    expect(detectLanguage('這是一個支援沉浸式雙語翻譯的瀏覽器擴充功能。')).toBe('zh-TW');
    expect(detectLanguage('我們將繼續開發更多實用的語言學習功能。')).toBe('zh-TW');
  });

  it('detects Japanese, Korean, Russian, and Arabic scripts', () => {
    expect(detectLanguage('こんにちは、今日はとても良い天気ですね。')).toBe('ja');
    expect(detectLanguage('日本語の文章を自然に翻訳します。')).toBe('ja');
    expect(detectLanguage('안녕하세요. 오늘도 좋은 하루 되세요.')).toBe('ko');
    expect(detectLanguage('Привет, это тест автоматического определения языка.')).toBe('ru');
    expect(detectLanguage('مرحبا، هذا اختبار لاكتشاف اللغة العربية.')).toBe('ar');
  });

  it('detects English and major European Latin languages', () => {
    expect(
      detectLanguage('The quick brown fox jumps over the lazy dog and runs into the forest.'),
    ).toBe('en');
    expect(
      detectLanguage("Bonjour, c'est une très belle journée pour apprendre avec vous."),
    ).toBe('fr');
    expect(
      detectLanguage('Die Erweiterung übersetzt Webseiten schnell und zuverlässig für dich.'),
    ).toBe('de');
    expect(
      detectLanguage('Esta es una prueba para los usuarios con más detalles sobre el proyecto.'),
    ).toBe('es');
    expect(
      detectLanguage('Não se esqueça de verificar também os detalhes desta configuração.'),
    ).toBe('pt');
    expect(
      detectLanguage('Questo è un test per verificare la qualità della traduzione con gli utenti.'),
    ).toBe('it');
  });

  it('keeps English when text has only a tiny CJK snippet', () => {
    expect(
      detectLanguage('Use 微信 to share this documentation link with your engineering team today.'),
    ).toBe('en');
  });
});

describe('resolveTargetLanguage', () => {
  const cfg = { defaultTargetLang: 'zh-CN' as const, reverseTargetLang: 'en' as const };

  it('returns defaultTargetLang for foreign or unknown samples', () => {
    expect(resolveTargetLanguage('Hello world, welcome to the docs.', cfg)).toBe('zh-CN');
    expect(resolveTargetLanguage('日本語のページです。', cfg)).toBe('zh-CN');
    expect(resolveTargetLanguage('12345', cfg)).toBe('zh-CN');
  });

  it('flips to reverseTargetLang when sample matches defaultTargetLang', () => {
    expect(resolveTargetLanguage('欢迎使用我们的开发者文档中心。', cfg)).toBe('en');
  });

  it('does not flip Traditional Chinese when defaultTargetLang is Simplified Chinese', () => {
    expect(resolveTargetLanguage('歡迎使用我們的開發者文件中心。', cfg)).toBe('zh-CN');
  });
});

describe('shouldSkipForSameLang', () => {
  it('skips empty, punctuation-only, or URL-only strings', () => {
    expect(shouldSkipForSameLang('', 'zh-CN')).toBe(true);
    expect(shouldSkipForSameLang('   ', 'en')).toBe(true);
    expect(shouldSkipForSameLang('2025-12-29', 'zh-CN')).toBe(true);
    expect(shouldSkipForSameLang('https://github.com/openai', 'en')).toBe(true);
  });

  it('skips text already in the target language', () => {
    expect(shouldSkipForSameLang('这是一段需要保留的简体中文。', 'zh-CN')).toBe(true);
    expect(shouldSkipForSameLang('This paragraph is already written in English.', 'en')).toBe(
      true,
    );
    expect(shouldSkipForSameLang('これは日本語のテキストです。', 'ja')).toBe(true);
  });

  it('does not skip text in a different language', () => {
    expect(shouldSkipForSameLang('This paragraph should be translated.', 'zh-CN')).toBe(false);
    expect(shouldSkipForSameLang('这是一段需要翻译成英文的文字。', 'en')).toBe(false);
    expect(shouldSkipForSameLang('這是一段繁體中文測試文字。', 'zh-CN')).toBe(false);
  });
});
