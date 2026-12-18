import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LANGUAGE,
  DEFAULT_SETTINGS,
  LANGUAGE_META,
  PEER_COLORS,
  STARTER_CODE,
  STARTER_MARKDOWN_BY_LOCALE,
  generateRoomId,
  generateUserName,
  getStarterCode,
  isStarterCode,
  loadSavedSettings,
  pickPeerColor,
} from './defaults';
import type { Language } from '@/types';

const ALL_LANGUAGES: Language[] = ['javascript', 'typescript', 'python', 'kotlin', 'dart', 'swift'];

describe('defaults and language metadata', () => {
  it('defines metadata, locality classification, and non-empty starter code for every supported language', () => {
    for (const lang of ALL_LANGUAGES) {
      expect(LANGUAGE_META[lang]).toBeDefined();
      expect(LANGUAGE_META[lang].label.length).toBeGreaterThan(0);
      expect(LANGUAGE_META[lang].filename.length).toBeGreaterThan(0);
      expect(LANGUAGE_META[lang].privacySummary.length).toBeGreaterThan(10);
      expect(STARTER_CODE[lang].trim().length).toBeGreaterThan(20);
    }
    expect(LANGUAGE_META.javascript.locality).toBe('local');
    expect(LANGUAGE_META.typescript.locality).toBe('local');
    expect(LANGUAGE_META.python.locality).toBe('local');
    expect(LANGUAGE_META.kotlin.locality).toBe('external');
    expect(LANGUAGE_META.dart.locality).toBe('external');
    expect(LANGUAGE_META.swift.locality).toBe('external');
  });

  it('defaults to Markdown with standard keymap (Vim optional/off), line numbers, and 2-space indentation', () => {
    expect(DEFAULT_LANGUAGE).toBe('markdown');
    expect(DEFAULT_SETTINGS.vimEnabled).toBe(false);
    expect(DEFAULT_SETTINGS.lineNumbers).toBe(true);
    expect(DEFAULT_SETTINGS.tabSize).toBe(2);
  });

  it('generates Google Meet-style xxx-xxxx-xxx room IDs and readable display names', () => {
    const room = generateRoomId();
    expect(room).toMatch(/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/);
    expect(room.length).toBe(12);

    const name = generateUserName();
    expect(name).toMatch(/^[A-Z][a-z]+[A-Z][a-z]+$/);
  });

  it('picks deterministic Primer peer colors for a given seed', () => {
    const first = pickPeerColor('SwiftOtter');
    const second = pickPeerColor('SwiftOtter');
    expect(first).toBe(second);
    expect(PEER_COLORS).toContain(first);
  });

  it('defaults lineWrap to true on narrow viewports (<768px) when no saved preference exists', () => {
    const origWindow = globalThis.window;
    const origStorage = globalThis.localStorage;
    try {
      Object.defineProperty(globalThis, 'localStorage', {
        value: { getItem: () => null, setItem: () => undefined },
        configurable: true,
      });
      Object.defineProperty(globalThis, 'window', {
        value: { innerWidth: 390 },
        configurable: true,
      });
      expect(loadSavedSettings().lineWrap).toBe(true);

      Object.defineProperty(globalThis, 'window', {
        value: { innerWidth: 1280 },
        configurable: true,
      });
      expect(loadSavedSettings().lineWrap).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: origWindow,
        configurable: true,
      });
      Object.defineProperty(globalThis, 'localStorage', {
        value: origStorage,
        configurable: true,
      });
    }
  });

  it('provides localized Markdown starter templates with H1 title and basic examples', () => {
    for (const locale of ['en', 'zh-TW', 'ja'] as const) {
      const md = getStarterCode('markdown', locale);
      expect(md).toBe(STARTER_MARKDOWN_BY_LOCALE[locale]);
      expect(md).toMatch(/^#\s+\S+/m);
      expect(md).toMatch(/^##\s+\S+/m);
      expect(md).toContain('```ts');
      expect(md).toContain('- [x]');
      expect(isStarterCode(md)).toBe(true);
    }
    expect(isStarterCode('custom user content')).toBe(false);
  });
});
