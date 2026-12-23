import { describe, expect, it } from 'vitest';
import { CodeMirror } from '@replit/codemirror-vim';
import { DEFAULT_SETTINGS } from './defaults';
import {
  applySetDirective,
  executeExCommandLine,
  parseLanguageAlias,
  parseVimSubstituteCommand,
  registerVimCommands,
  runVimYjsHistory,
} from './vimCommands';
import {
  computeProseMirrorSubstituteEdits,
  navigateVimHistory,
  pushVimHistory,
  type ProseMirrorSubstituteNodeLike,
} from './vimExCommands';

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
    expect(parseLanguageAlias('go')).toBe('go');
    expect(parseLanguageAlias('golang')).toBe('go');
    expect(parseLanguageAlias('rs')).toBe('rust');
    expect(parseLanguageAlias('rust')).toBe('rust');
    expect(parseLanguageAlias('c++')).toBe('cpp');
    expect(parseLanguageAlias('cpp')).toBe('cpp');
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

  it('executes pure Markdown Ex commands without requiring CodeMirror Vim', () => {
    const events: string[] = [];
    let currentSettings = { ...DEFAULT_SETTINGS };
    const handlers = {
      onRun: () => events.push('run'),
      onClear: () => events.push('clear'),
      onChangeLanguage: (lang: string) => events.push(`lang:${lang}`),
      onShareSnapshot: () => events.push('share'),
      onOpenHelp: () => events.push('help'),
      onUpdateSettings: (updater: (prev: typeof DEFAULT_SETTINGS) => typeof DEFAULT_SETTINGS) => {
        currentSettings = updater(currentSettings);
      },
      onStatusMessage: (msg: string) => events.push(`msg:${msg}`),
      onToggleMarkdownMode: (mode: 'doc' | 'source') => events.push(`mode:${mode}`),
      onJumpToLine: (line: number) => events.push(`line:${line}`),
    };

    expect(executeExCommandLine('42', handlers)).toBe(true);
    expect(executeExCommandLine('source', handlers)).toBe(true);
    expect(executeExCommandLine('doc', handlers)).toBe(true);
    expect(executeExCommandLine('lang swift', handlers)).toBe(true);
    expect(executeExCommandLine('set wrap!', handlers)).toBe(true);
    expect(executeExCommandLine('unknowncmd', handlers)).toBe(false);

    expect(events).toContain('line:42');
    expect(events).toContain('mode:source');
    expect(events).toContain('mode:doc');
    expect(events).toContain('lang:swift');
    expect(currentSettings.lineWrap).toBe(!DEFAULT_SETTINGS.lineWrap);
  });

  it('parses Vim :%s / :s substitute commands with ranges, flags, and custom delimiters', () => {
    expect(parseVimSubstituteCommand('%s/aaa/bbb/g')).toEqual({
      range: { kind: 'all' },
      pattern: 'aaa',
      replacement: 'bbb',
      global: true,
      ignoreCase: false,
      countOnly: false,
    });

    expect(parseVimSubstituteCommand('s/foo/bar')).toEqual({
      range: { kind: 'current' },
      pattern: 'foo',
      replacement: 'bar',
      global: false,
      ignoreCase: false,
      countOnly: false,
    });

    expect(parseVimSubstituteCommand("'<,'>s/Hello/World/gi")).toEqual({
      range: { kind: 'selection' },
      pattern: 'Hello',
      replacement: 'World',
      global: true,
      ignoreCase: true,
      countOnly: false,
    });

    expect(parseVimSubstituteCommand('1,3s#http://a#https://b#g')).toEqual({
      range: { kind: 'lines', start: 1, end: 3 },
      pattern: 'http://a',
      replacement: 'https://b',
      global: true,
      ignoreCase: false,
      countOnly: false,
    });

    expect(parseVimSubstituteCommand('%s/a\\/b//gn')).toEqual({
      range: { kind: 'all' },
      pattern: 'a/b',
      replacement: '',
      global: true,
      ignoreCase: false,
      countOnly: true,
    });

    expect(parseVimSubstituteCommand('%s/aaa/bbb/z')).toBeNull();
  });

  it('computes ProseMirror substitute edits accurately for %s, current line, ranges, and capture groups', () => {
    const makeDoc = (blocks: string[]): ProseMirrorSubstituteNodeLike => {
      const entries: Array<{ text: string; pos: number; nodeSize: number }> = [];
      let cursor = 0;
      for (const text of blocks) {
        const nodeSize = text.length + 2;
        entries.push({ text, pos: cursor, nodeSize });
        cursor += nodeSize;
      }
      return {
        isText: false,
        isTextblock: false,
        nodeSize: cursor + 2,
        content: { size: cursor },
        descendants(cb) {
          for (const e of entries) {
            cb(
              {
                isText: false,
                isTextblock: true,
                nodeSize: e.nodeSize,
                content: { size: e.text.length },
                descendants(childCb) {
                  if (e.text.length > 0) {
                    childCb(
                      {
                        isText: true,
                        isTextblock: false,
                        text: e.text,
                        nodeSize: e.text.length,
                        content: { size: e.text.length },
                        descendants() {},
                      },
                      0,
                    );
                  }
                },
              },
              e.pos,
            );
          }
        },
      };
    };

    const doc = makeDoc(['aaa and aaa', 'second aaa line', 'third line']);

    // %s/aaa/bbb/g -> 3 substitutions on 2 lines
    const allCmd = parseVimSubstituteCommand('%s/aaa/bbb/g')!;
    const allRes = computeProseMirrorSubstituteEdits(doc, { from: 1, to: 1, head: 1 }, allCmd);
    expect(allRes.ok).toBe(true);
    expect(allRes.matchCount).toBe(3);
    expect(allRes.lineCount).toBe(2);
    expect(allRes.edits).toEqual([
      { from: 1, to: 4, text: 'bbb' },
      { from: 9, to: 12, text: 'bbb' },
      { from: 21, to: 24, text: 'bbb' },
    ]);

    // Current line without `g`: replaces only first occurrence on line 1
    const curCmd = parseVimSubstituteCommand('s/aaa/[&]/')!;
    const curRes = computeProseMirrorSubstituteEdits(doc, { from: 2, to: 2, head: 2 }, curCmd);
    expect(curRes.matchCount).toBe(1);
    expect(curRes.edits).toEqual([{ from: 1, to: 4, text: '[aaa]' }]);

    // Capture groups & case-insensitive
    const capCmd = parseVimSubstituteCommand('%s/(AAA)/(\\1)/gi')!;
    const capRes = computeProseMirrorSubstituteEdits(doc, { from: 1, to: 1, head: 1 }, capCmd);
    expect(capRes.matchCount).toBe(3);
    expect(capRes.edits[0].text).toBe('(aaa)');

    // Invalid regex returns ok: false without throwing
    const badCmd = parseVimSubstituteCommand('%s/[unclosed/bbb/g')!;
    const badRes = computeProseMirrorSubstituteEdits(doc, { from: 1, to: 1, head: 1 }, badCmd);
    expect(badRes.ok).toBe(false);
    expect(badRes.message).toContain('Invalid pattern');
  });

  it('tracks and navigates Vim Ex/search command history with Up/Down while preserving draft', () => {
    let history: string[] = [];
    history = pushVimHistory(history, '%s/aaa/bbb/g');
    history = pushVimHistory(history, 'set wrap');
    history = pushVimHistory(history, '%s/aaa/bbb/g'); // deduplicates & moves to newest
    expect(history).toEqual(['set wrap', '%s/aaa/bbb/g']);

    let nav = { index: -1, draft: '' };
    const up1 = navigateVimHistory(history, nav, 'unsent', 'prev');
    expect(up1.changed).toBe(true);
    expect(up1.value).toBe('%s/aaa/bbb/g');
    nav = up1.nav;

    const up2 = navigateVimHistory(history, nav, up1.value, 'prev');
    expect(up2.changed).toBe(true);
    expect(up2.value).toBe('set wrap');
    nav = up2.nav;

    // Clamps at oldest entry
    const up3 = navigateVimHistory(history, nav, up2.value, 'prev');
    expect(up3.changed).toBe(false);
    expect(up3.value).toBe('set wrap');

    // Stepping forward returns to newest, then restores unsent draft
    const down1 = navigateVimHistory(history, nav, up2.value, 'next');
    expect(down1.value).toBe('%s/aaa/bbb/g');
    nav = down1.nav;

    const down2 = navigateVimHistory(history, nav, down1.value, 'next');
    expect(down2.value).toBe('unsent');
    expect(down2.nav.index).toBe(-1);
  });
});
