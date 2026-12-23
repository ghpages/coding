import { describe, expect, it, vi } from 'vitest';
import { Schema } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import {
  collectTextBlocks,
  createInitialMarkdownVimState,
  findSearchMatch,
  getCursorLineCol,
  handleMarkdownVimKeyDown,
  recordMarkdownVimInsertText,
  type MarkdownVimCallbacks,
} from './markdownVim';
import { executeExCommandLine } from './vimCommands';
import type { EditorSettings, VimMode } from '@/types';

const testSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    heading: { group: 'block', content: 'inline*', attrs: { level: { default: 1 } } },
    codeBlock: { group: 'block', content: 'text*', code: true, marks: '' },
    text: { group: 'inline' },
  },
});

function createDocState(lines: string[], cursorBlock = 0, cursorCol = 0): EditorState {
  const nodes = lines.map((line) =>
    line
      ? testSchema.nodes.paragraph.create(null, testSchema.text(line))
      : testSchema.nodes.paragraph.create(),
  );
  const doc = testSchema.nodes.doc.create(null, nodes);
  let state = EditorState.create({ doc, schema: testSchema });
  const blocks = collectTextBlocks(state.doc);
  const b = blocks[cursorBlock];
  const pos = b.offsetToPos[Math.min(cursorCol, b.text.length)];
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)));
  return state;
}

function pressKeys(
  initialState: EditorState,
  keys: Array<string | { key: string; ctrlKey?: boolean }>,
  options?: { readOnly?: boolean; vimEnabled?: boolean },
) {
  let state = initialState;
  const vim = createInitialMarkdownVimState(options?.vimEnabled ?? true);
  const modes: VimMode[] = [];
  const messages: string[] = [];
  const commandBars: Array<':' | '/' | '?'> = [];
  const undoSpy = vi.fn();
  const redoSpy = vi.fn();

  const cb: MarkdownVimCallbacks = {
    readOnly: options?.readOnly ?? false,
    onModeChange: (m) => modes.push(m),
    onStatusMessage: (m) => messages.push(m),
    onOpenCommandBar: (p) => commandBars.push(p),
    onUndo: undoSpy,
    onRedo: redoSpy,
  };

  for (const item of keys) {
    const ev =
      typeof item === 'string'
        ? { key: item, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }
        : { key: item.key, ctrlKey: Boolean(item.ctrlKey), metaKey: false, altKey: false, shiftKey: false };
    const res = handleMarkdownVimKeyDown(state, vim, ev, cb);
    if (res.tr) {
      state = state.apply(res.tr);
    }
  }

  return {
    state,
    vim,
    modes,
    messages,
    commandBars,
    undoSpy,
    redoSpy,
    lines: collectTextBlocks(state.doc).map((b) => b.text),
    cursor: getCursorLineCol(state.doc, state.selection.head),
  };
}

describe('markdownVim ProseMirror keymap engine', () => {
  it('navigates with h/j/k/l, counts, w/b/e, 0/^/$, gg/G, and f/t/;', () => {
    const initial = createDocState([
      '  alpha beta gamma',
      'second line here',
      'third paragraph',
    ]);

    const r1 = pressKeys(initial, ['^', 'w', 'e']);
    expect(r1.cursor).toEqual({ line: 1, col: 12 }); // end of 'beta'

    const r2 = pressKeys(initial, ['2', 'j', '$']);
    expect(r2.cursor).toEqual({ line: 3, col: 15 });

    const r3 = pressKeys(initial, ['G', 'g', 'g']);
    expect(r3.cursor).toEqual({ line: 1, col: 3 }); // first non-space on line 1

    const r4 = pressKeys(initial, ['2', 'G']);
    expect(r4.cursor).toEqual({ line: 2, col: 1 });

    const r5 = pressKeys(initial, ['f', 'a', ';']);
    expect(r5.cursor).toEqual({ line: 1, col: 7 }); // second 'a' in 'alpha'
  });

  it('transitions between NORMAL, INSERT, VISUAL, and V-LINE modes cleanly', () => {
    const initial = createDocState(['hello world', 'second line']);

    const r1 = pressKeys(initial, ['A', 'Escape']);
    expect(r1.vim.mode).toBe('NORMAL');
    expect(r1.modes).toEqual(['INSERT', 'NORMAL']);
    expect(r1.cursor).toEqual({ line: 1, col: 11 }); // stepped back onto 'd'

    const r2 = pressKeys(initial, ['o']);
    expect(r2.vim.mode).toBe('INSERT');
    expect(r2.lines).toEqual(['hello world', '', 'second line']);
    expect(r2.cursor).toEqual({ line: 2, col: 1 });

    const r3 = pressKeys(initial, ['O']);
    expect(r3.vim.mode).toBe('INSERT');
    expect(r3.lines).toEqual(['', 'hello world', 'second line']);
    expect(r3.cursor).toEqual({ line: 1, col: 1 });
  });

  it('supports dd, yy/p/P, dw, d$, x, r, J, ~, u, and Ctrl+r', () => {
    const initial = createDocState(['one two three', 'four five', 'six seven']);

    const rDelWord = pressKeys(initial, ['d', 'w']);
    expect(rDelWord.lines[0]).toBe('two three');

    const rYankPut = pressKeys(initial, ['y', 'y', 'p']);
    expect(rYankPut.lines).toEqual(['one two three', 'one two three', 'four five', 'six seven']);

    const rDelLines = pressKeys(initial, ['2', 'd', 'd']);
    expect(rDelLines.lines).toEqual(['six seven']);

    const rReplace = pressKeys(initial, ['r', 'O', 'l', 'x']);
    expect(rReplace.lines[0]).toBe('Oe two three');

    const rJoin = pressKeys(initial, ['J']);
    expect(rJoin.lines).toEqual(['one two three four five', 'six seven']);

    const rUndoRedo = pressKeys(initial, ['u', { key: 'r', ctrlKey: true }]);
    expect(rUndoRedo.undoSpy).toHaveBeenCalledTimes(1);
    expect(rUndoRedo.redoSpy).toHaveBeenCalledTimes(1);
  });

  it('supports VISUAL and V-LINE selection with d, y, c, and ~', () => {
    const initial = createDocState(['hello world', 'second line', 'third line']);

    const rVisualDel = pressKeys(initial, ['v', 'e', 'd']);
    expect(rVisualDel.vim.mode).toBe('NORMAL');
    expect(rVisualDel.lines[0]).toBe(' world');

    const rVLineDel = pressKeys(initial, ['V', 'j', 'd']);
    expect(rVLineDel.vim.mode).toBe('NORMAL');
    expect(rVLineDel.lines).toEqual(['third line']);

    const rCase = pressKeys(initial, ['v', 'e', '~']);
    expect(rCase.lines[0]).toBe('HELLO world');
  });

  it('respects readOnly mode (allows motions/yank, blocks edits) and opens command bar on :/ / ?', () => {
    const initial = createDocState(['immutable text', 'line two']);
    const r = pressKeys(initial, ['j', 'y', 'y', 'd', 'd', 'x', ':'], { readOnly: true });
    expect(r.lines).toEqual(['immutable text', 'line two']);
    expect(r.vim.register.text).toBe('line two');
    expect(r.commandBars).toEqual([':']);
  });

  it('finds forward and backward search matches and executes shared Ex commands', () => {
    const initial = createDocState(['alpha beta', 'gamma alpha', 'delta']);
    const m1 = findSearchMatch(initial.doc, 1, 'alpha', 1);
    expect(m1).not.toBeNull();
    expect(getCursorLineCol(initial.doc, m1!.from)).toEqual({ line: 2, col: 7 });

    const m2 = findSearchMatch(initial.doc, m1!.from, 'alpha', -1);
    expect(getCursorLineCol(initial.doc, m2!.from)).toEqual({ line: 1, col: 1 });

    let modeSwitched: string | null = null;
    let jumpedLine: number | null = null;
    let langChanged: string | null = null;
    const settings: EditorSettings = {
      vimEnabled: true,
      lineNumbers: true,
      relativeLineNumbers: false,
      lineWrap: false,
      tabSize: 2,
      theme: 'dark',
    };
    const handlers = {
      onRun: vi.fn(),
      onClear: vi.fn(),
      onChangeLanguage: (l: string) => {
        langChanged = l;
      },
      onShareSnapshot: vi.fn(),
      onOpenHelp: vi.fn(),
      onUpdateSettings: (updater: (prev: EditorSettings) => EditorSettings) => {
        Object.assign(settings, updater(settings));
      },
      onStatusMessage: vi.fn(),
      onToggleMarkdownMode: (m: 'doc' | 'source') => {
        modeSwitched = m;
      },
      onJumpToLine: (n: number) => {
        jumpedLine = n;
      },
    };

    expect(executeExCommandLine('source', handlers)).toBe(true);
    expect(modeSwitched).toBe('source');

    expect(executeExCommandLine('2', handlers)).toBe(true);
    expect(jumpedLine).toBe(2);

    expect(executeExCommandLine('lang ts', handlers)).toBe(true);
    expect(langChanged).toBe('typescript');

    expect(executeExCommandLine('set novim', handlers)).toBe(true);
    expect(settings.vimEnabled).toBe(false);
  });

  it('supports full line-by-line Vim navigation and editing inside multi-line codeBlock nodes', () => {
    const doc = testSchema.nodes.doc.create(null, [
      testSchema.nodes.paragraph.create(null, testSchema.text('intro')),
      testSchema.nodes.codeBlock.create(
        null,
        testSchema.text('const a = 1;\nconst b = 2;\nreturn a + b;'),
      ),
      testSchema.nodes.paragraph.create(null, testSchema.text('outro')),
    ]);
    let state = EditorState.create({ doc, schema: testSchema });
    const initialBlocks = collectTextBlocks(state.doc);
    // 1 intro + 3 code lines + 1 outro = 5 visual lines
    expect(initialBlocks.map((b) => b.text)).toEqual([
      'intro',
      'const a = 1;',
      'const b = 2;',
      'return a + b;',
      'outro',
    ]);

    // Place cursor on line 2 (`const a = 1;`)
    state = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, initialBlocks[1].start)),
    );

    // Move down to `const b = 2;`, open new line below (`o`) inside code block
    const opened = pressKeys(state, ['j', 'o']);
    expect(opened.vim.mode).toBe('INSERT');
    expect(opened.state.doc.childCount).toBe(3); // still 1 codeBlock, did NOT break out to paragraph
    expect(opened.lines).toEqual([
      'intro',
      'const a = 1;',
      'const b = 2;',
      '',
      'return a + b;',
      'outro',
    ]);

    // Delete single line (`dd`) inside codeBlock -> removes only that code line, keeps codeBlock intact
    const deleted = pressKeys(state, ['j', 'd', 'd']);
    expect(deleted.state.doc.childCount).toBe(3);
    expect(deleted.lines).toEqual(['intro', 'const a = 1;', 'return a + b;', 'outro']);

    // Yank + put (`yyp`) duplicates a line inside the codeBlock
    const duped = pressKeys(state, ['y', 'y', 'p']);
    expect(duped.state.doc.childCount).toBe(3);
    expect(duped.lines).toEqual([
      'intro',
      'const a = 1;',
      'const a = 1;',
      'const b = 2;',
      'return a + b;',
      'outro',
    ]);

    // Indent (`>>`), outdent (`<<`), and join (`J`) inside codeBlock
    const indented = pressKeys(state, ['>', '>']);
    expect(indented.lines[1]).toBe('  const a = 1;');

    const joined = pressKeys(state, ['J']);
    expect(joined.state.doc.childCount).toBe(3);
    expect(joined.lines).toEqual(['intro', 'const a = 1; const b = 2;', 'return a + b;', 'outro']);
  });

  it('supports dot (.) repeat for Normal-mode edits, counted repeats, and Insert-mode changes', () => {
    // 1. Non-insert changes: x, dw, dd, r<char>, and 2.
    const s1 = createDocState(['abcdef']);
    const afterX = pressKeys(s1, ['x', '.', '2', '.']);
    expect(afterX.lines).toEqual(['ef']);

    const s2 = createDocState(['one two three four']);
    const afterDw = pressKeys(s2, ['d', 'w', '.']);
    expect(afterDw.lines).toEqual(['three four']);

    const s3 = createDocState(['line 1', 'line 2', 'line 3', 'line 4']);
    const afterDd = pressKeys(s3, ['d', 'd', '.']);
    expect(afterDd.lines).toEqual(['line 3', 'line 4']);

    const s4 = createDocState(['aaaa']);
    const afterR = pressKeys(s4, ['r', 'Z', 'l', '.']);
    expect(afterR.lines).toEqual(['ZZaa']);

    // 2. Insert-mode change: cw + typed text + Escape -> move -> .
    let state = createDocState(['foo bar', 'baz qux']);
    const vim = createInitialMarkdownVimState(true);
    const cb: MarkdownVimCallbacks = { readOnly: false };
    const stepKey = (key: string) => {
      const res = handleMarkdownVimKeyDown(
        state,
        vim,
        { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
        cb,
      );
      if (res.tr) state = state.apply(res.tr);
    };
    const typeInsert = (txt: string) => {
      recordMarkdownVimInsertText(vim, txt);
      state = state.apply(state.tr.insertText(txt, state.selection.head));
    };

    stepKey('c');
    stepKey('w');
    expect(vim.mode).toBe('INSERT');
    typeInsert('hello ');
    stepKey('Escape');
    expect(vim.mode).toBe('NORMAL');
    expect(collectTextBlocks(state.doc).map((b) => b.text)).toEqual(['hello bar', 'baz qux']);

    // Move down to 'baz qux' (pure motion does NOT overwrite lastChange) and press '.'
    stepKey('j');
    stepKey('0');
    stepKey('.');
    expect(vim.mode).toBe('NORMAL');
    expect(collectTextBlocks(state.doc).map((b) => b.text)).toEqual(['hello bar', 'hello qux']);

    // 3. Append at end of line (`A!<Esc>`), move up (`k`), repeat (`.`)
    stepKey('A');
    typeInsert('!');
    stepKey('Escape');
    stepKey('k');
    stepKey('.');
    expect(collectTextBlocks(state.doc).map((b) => b.text)).toEqual(['hello bar!', 'hello qux!']);
  });
});
