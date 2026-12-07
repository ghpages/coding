import { describe, expect, it } from 'vitest';
import { CodeMirror } from '@replit/codemirror-vim';
import { DEFAULT_SETTINGS } from './defaults';
import { applySetDirective, parseLanguageAlias, registerVimCommands, runVimYjsHistory } from './vimCommands';

describe('vim command helpers', () => {
  it('parses language aliases', () => {
    expect(parseLanguageAlias('js')).toBe('javascript');
    expect(parseLanguageAlias('TypeScript')).toBe('typescript');
    expect(parseLanguageAlias('py')).toBe('python');
    expect(parseLanguageAlias('python3')).toBe('python');
    expect(parseLanguageAlias('kt')).toBe('kotlin');
    expect(parseLanguageAlias('Kotlin')).toBe('kotlin');
    expect(parseLanguageAlias('dart')).toBe('dart');
    expect(parseLanguageAlias('Swift')).toBe('swift');
    expect(parseLanguageAlias('java')).toBeNull();
  });

  it('handles boolean :set toggles and negations', () => {
    const rnuOn = applySetDirective('rnu', DEFAULT_SETTINGS);
    expect(rnuOn.ok).toBe(true);
    expect(rnuOn.patch).toEqual({ relativeLineNumbers: true, lineNumbers: true });

    const rnuToggle = applySetDirective('rnu!', {
      ...DEFAULT_SETTINGS,
      relativeLineNumbers: true,
    });
    expect(rnuToggle.patch?.relativeLineNumbers).toBe(false);

    const nonu = applySetDirective('nonu', {
      ...DEFAULT_SETTINGS,
      lineNumbers: true,
      relativeLineNumbers: true,
    });
    expect(nonu.patch).toEqual({ lineNumbers: false, relativeLineNumbers: false });

    const wrapOn = applySetDirective('wrap', DEFAULT_SETTINGS);
    expect(wrapOn.patch).toEqual({ lineWrap: true });

    const vimOn = applySetDirective('vim', DEFAULT_SETTINGS);
    expect(vimOn.patch).toEqual({ vimEnabled: true });

    const noVim = applySetDirective('novim', { ...DEFAULT_SETTINGS, vimEnabled: true });
    expect(noVim.patch).toEqual({ vimEnabled: false });
  });

  it('handles value options like tabstop, filetype, and background', () => {
    const ts = applySetDirective('ts=4', DEFAULT_SETTINGS);
    expect(ts.ok).toBe(true);
    expect(ts.patch).toEqual({ tabSize: 4 });

    const badTs = applySetDirective('ts=99', DEFAULT_SETTINGS);
    expect(badTs.ok).toBe(false);

    const ft = applySetDirective('ft=py', DEFAULT_SETTINGS);
    expect(ft.ok).toBe(true);
    expect(ft.language).toBe('python');

    const bg = applySetDirective('bg=light', DEFAULT_SETTINGS);
    expect(bg.ok).toBe(true);
    expect(bg.patch).toEqual({ theme: 'light' });
  });

  it('wires Vim CodeMirror.commands.undo/redo safely to Yjs history bridge', () => {
    const noop = () => undefined;
    const cleanup = registerVimCommands({
      onRun: noop,
      onClear: noop,
      onChangeLanguage: noop,
      onShareSnapshot: noop,
      onOpenHelp: noop,
      onUpdateSettings: noop,
      onStatusMessage: noop,
    });

    const cmds = CodeMirror.commands as Record<string, unknown>;
    expect(typeof cmds.undo).toBe('function');
    expect(typeof cmds.redo).toBe('function');
    // Safely returns false when called without a live EditorView
    expect(runVimYjsHistory(undefined, true)).toBe(false);
    expect(runVimYjsHistory({}, false)).toBe(false);

    cleanup();
  });
});
