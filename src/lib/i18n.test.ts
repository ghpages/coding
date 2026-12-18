import { describe, expect, it } from 'vitest';
import {
  APP_LOCALES,
  MESSAGES,
  resolveLocaleFromNavigator,
  translate,
  type TranslationKey,
} from './i18n';

describe('i18n multi-language support', () => {
  it('provides non-empty translations for every key across all supported locales', () => {
    const enKeys = Object.keys(MESSAGES.en) as TranslationKey[];
    expect(enKeys.length).toBeGreaterThan(50);

    for (const { code } of APP_LOCALES) {
      const dict = MESSAGES[code];
      expect(Object.keys(dict).sort()).toEqual([...enKeys].sort());
      for (const key of enKeys) {
        expect(dict[key].trim().length, `Missing or empty translation for ${code}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('interpolates template placeholders cleanly in every locale', () => {
    expect(translate('en', 'status.lnCol', { line: 12, col: 4 })).toBe('Ln 12, Col 4');
    expect(translate('zh-TW', 'status.lnCol', { line: 12, col: 4 })).toBe('第 12 行，第 4 欄');
    expect(translate('ja', 'status.lnCol', { line: 12, col: 4 })).toBe('12 行, 4 列');
    expect(translate('ko', 'status.lnCol', { line: 12, col: 4 })).toBe('12행 4열');
    expect(translate('es', 'status.lnCol', { line: 12, col: 4 })).toBe('Lín 12, Col 4');
    expect(translate('zh-TW', 'comments.done', { count: 3 })).toBe('已解決 (3)');
  });

  it('resolves browser navigator languages with sensible fallback', () => {
    expect(resolveLocaleFromNavigator(['zh-TW', 'en-US'])).toBe('zh-TW');
    expect(resolveLocaleFromNavigator(['zh-Hant'])).toBe('zh-TW');
    expect(resolveLocaleFromNavigator(['ja-JP', 'en'])).toBe('ja');
    expect(resolveLocaleFromNavigator(['ko-KR', 'en'])).toBe('ko');
    expect(resolveLocaleFromNavigator(['es-ES', 'en'])).toBe('es');
    expect(resolveLocaleFromNavigator(['fr-FR', 'de-DE'])).toBe('en');
    expect(resolveLocaleFromNavigator(undefined)).toBe('en');
  });
});
