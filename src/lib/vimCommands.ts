import type { EditorView } from '@codemirror/view';
import { CodeMirror, Vim } from '@replit/codemirror-vim';
import { yUndoManagerKeymap } from 'y-codemirror.next';
import type { EditorSettings, Language } from '../types';

export interface VimCommandHandlers {
  onRun: () => void;
  onClear: () => void;
  onChangeLanguage: (lang: Language) => void;
  onShareSnapshot: () => void;
  onOpenHelp: () => void;
  onUpdateSettings: (updater: (prev: EditorSettings) => EditorSettings) => void;
  onStatusMessage: (message: string) => void;
  onToggleMarkdownMode?: (mode: 'doc' | 'source') => void;
}

export function parseLanguageAlias(input: string): Language | null {
  const normalized = input.trim().toLowerCase();
  if (normalized === 'js' || normalized === 'javascript') return 'javascript';
  if (normalized === 'ts' || normalized === 'typescript') return 'typescript';
  if (normalized === 'py' || normalized === 'python' || normalized === 'python3') return 'python';
  if (normalized === 'kt' || normalized === 'kts' || normalized === 'kotlin') return 'kotlin';
  if (normalized === 'dart') return 'dart';
  if (normalized === 'swift') return 'swift';
  if (normalized === 'md' || normalized === 'markdown') return 'markdown';
  return null;
}

export interface SetDirectiveResult {
  patch?: Partial<EditorSettings>;
  language?: Language;
  message: string;
  ok: boolean;
}

/**
 * Parses common Vim `:set` options like `nu`, `nonu`, `rnu`, `nornu`, `rnu!`,
 * `wrap`, `nowrap`, `wrap!`, `ts=4`, `tabstop=2`, `vim`, `novim`, `theme=light`.
 */
export function applySetDirective(
  expr: string,
  current: EditorSettings,
): SetDirectiveResult {
  const token = expr.trim().toLowerCase();
  if (!token) {
    return {
      ok: true,
      message: `nu=${current.lineNumbers} rnu=${current.relativeLineNumbers} wrap=${current.lineWrap} ts=${current.tabSize} vim=${current.vimEnabled}`,
    };
  }

  const toggle = token.endsWith('!');
  const clean = toggle ? token.slice(0, -1) : token;

  // key=value or key:value forms
  const eqIdx = clean.search(/[=:]/);
  if (eqIdx > 0) {
    const key = clean.slice(0, eqIdx).trim();
    const val = clean.slice(eqIdx + 1).trim();

    if (key === 'ts' || key === 'tabstop' || key === 'sw' || key === 'shiftwidth') {
      const parsed = Number.parseInt(val, 10);
      if (Number.isNaN(parsed) || parsed < 1 || parsed > 8) {
        return { ok: false, message: `Invalid tabstop: ${val} (expected 1-8)` };
      }
      return {
        ok: true,
        patch: { tabSize: parsed },
        message: `set tabstop=${parsed}`,
      };
    }

    if (key === 'lang' || key === 'ft' || key === 'filetype') {
      const lang = parseLanguageAlias(val);
      if (!lang) {
        return { ok: false, message: `Unknown language "${val}" (use js, ts, py, kt, dart)` };
      }
      return {
        ok: true,
        language: lang,
        message: `set filetype=${lang}`,
      };
    }

    if (key === 'bg' || key === 'background' || key === 'theme') {
      if (val === 'dark' || val === 'light') {
        return {
          ok: true,
          patch: { theme: val },
          message: `set background=${val}`,
        };
      }
      return { ok: false, message: `Unknown theme "${val}" (use dark or light)` };
    }

    return { ok: false, message: `Unknown option: ${token}` };
  }

  // Boolean options
  switch (clean) {
    case 'nu':
    case 'number': {
      const next = toggle ? !current.lineNumbers : true;
      return {
        ok: true,
        patch: next ? { lineNumbers: true } : { lineNumbers: false, relativeLineNumbers: false },
        message: next ? 'set number' : 'set nonumber',
      };
    }
    case 'nonu':
    case 'nonumber':
      return {
        ok: true,
        patch: { lineNumbers: false, relativeLineNumbers: false },
        message: 'set nonumber',
      };

    case 'rnu':
    case 'relativenumber': {
      const next = toggle ? !current.relativeLineNumbers : true;
      return {
        ok: true,
        patch: { relativeLineNumbers: next, lineNumbers: next ? true : current.lineNumbers },
        message: next ? 'set relativenumber' : 'set norelativenumber',
      };
    }
    case 'nornu':
    case 'norelativenumber':
      return { ok: true, patch: { relativeLineNumbers: false }, message: 'set norelativenumber' };

    case 'wrap': {
      const next = toggle ? !current.lineWrap : true;
      return { ok: true, patch: { lineWrap: next }, message: next ? 'set wrap' : 'set nowrap' };
    }
    case 'nowrap':
      return { ok: true, patch: { lineWrap: false }, message: 'set nowrap' };

    case 'vim': {
      const next = toggle ? !current.vimEnabled : true;
      return { ok: true, patch: { vimEnabled: next }, message: next ? 'Vim mode ON' : 'Vim mode OFF' };
    }
    case 'novim':
      return { ok: true, patch: { vimEnabled: false }, message: 'Vim mode OFF' };

    default:
      return { ok: false, message: `Unknown option: ${token}` };
  }
}

let activeHandlers: VimCommandHandlers | null = null;
let commandsRegistered = false;

interface VimCmAdapter {
  cm6?: EditorView;
  curOp?: { $changeStart?: number };
}

const yUndoCommand = yUndoManagerKeymap.find((b) => b.key === 'Mod-z')?.run;
const yRedoCommand = yUndoManagerKeymap.find(
  (b) => b.key === 'Mod-y' || b.key === 'Mod-Shift-z',
)?.run;

/**
 * Bridges Vim's undo (`u`, `Nu`, `:u`, `:undo`) and redo (`<C-r>`, `N<C-r>`, `:red`, `:redo`)
 * to `y-codemirror.next`'s `Y.UndoManager` instead of `@codemirror/commands`'s local history.
 */
export function runVimYjsHistory(cm: VimCmAdapter | undefined, revert: boolean): boolean {
  const view = cm?.cm6;
  if (!view || view.state.readOnly) return false;
  if (cm?.curOp) {
    cm.curOp.$changeStart = undefined;
  }
  const cmd = revert ? yUndoCommand : yRedoCommand;
  const ok = cmd ? cmd(view) : false;
  const changeStartIndex = cm?.curOp?.$changeStart;
  if (changeStartIndex != null) {
    const clamped = Math.max(0, Math.min(changeStartIndex, view.state.doc.length));
    view.dispatch({ selection: { anchor: clamped } });
  }
  return ok;
}

export function registerVimCommands(handlers: VimCommandHandlers): () => void {
  activeHandlers = handlers;

  if (!commandsRegistered) {
    commandsRegistered = true;

    // Route Vim `u` / `Nu` and `<C-r>` / `N<C-r>` into Y.UndoManager
    CodeMirror.commands.undo = (cm) => {
      runVimYjsHistory(cm as unknown as VimCmAdapter, true);
    };
    CodeMirror.commands.redo = (cm) => {
      runVimYjsHistory(cm as unknown as VimCmAdapter, false);
    };

    // Ex commands `:u` / `:undo` and `:red` / `:redo` capture CM.commands at init time,
    // so re-define them explicitly to route through Y.UndoManager as well.
    Vim.defineEx('undo', 'u', (cm) => {
      runVimYjsHistory(cm as VimCmAdapter, true);
    });

    Vim.defineEx('redo', 'red', (cm) => {
      runVimYjsHistory(cm as VimCmAdapter, false);
    });

    Vim.defineEx('write', 'w', () => {
      activeHandlers?.onStatusMessage(':w — Running code...');
      activeHandlers?.onRun();
    });

    Vim.defineEx('run', 'run', () => {
      activeHandlers?.onStatusMessage(':run — Running code...');
      activeHandlers?.onRun();
    });

    Vim.defineEx('clear', 'cl', () => {
      activeHandlers?.onClear();
      activeHandlers?.onStatusMessage(':clear — Console cleared');
    });

    Vim.defineEx('lang', 'lang', (_cm, params) => {
      const arg = params.args?.[0] ?? '';
      const parsed = parseLanguageAlias(arg);
      if (parsed) {
        activeHandlers?.onChangeLanguage(parsed);
        activeHandlers?.onStatusMessage(`Switched runtime to ${parsed}`);
      } else {
        activeHandlers?.onStatusMessage('Usage: :lang js | ts | py | kt | dart | md');
      }
    });

    Vim.defineEx('doc', 'doc', () => {
      activeHandlers?.onToggleMarkdownMode?.('doc');
    });

    Vim.defineEx('source', 'so', () => {
      activeHandlers?.onToggleMarkdownMode?.('source');
    });

    Vim.defineEx('share', 'share', () => {
      activeHandlers?.onShareSnapshot();
    });

    Vim.defineEx('help', 'h', () => {
      activeHandlers?.onOpenHelp();
    });

    // Override :set to support our editor settings seamlessly alongside Vim
    Vim.defineEx('set', 'se', (_cm, params) => {
      const args = params.args ?? [];
      if (args.length === 0) {
        activeHandlers?.onUpdateSettings((prev) => {
          const res = applySetDirective('', prev);
          activeHandlers?.onStatusMessage(res.message);
          return prev;
        });
        return;
      }

      for (const arg of args) {
        activeHandlers?.onUpdateSettings((prev) => {
          const res = applySetDirective(arg, prev);
          activeHandlers?.onStatusMessage(res.message);
          if (res.language) {
            // Defer language update outside settings state setter
            queueMicrotask(() => activeHandlers?.onChangeLanguage(res.language!));
          }
          return res.patch ? { ...prev, ...res.patch } : prev;
        });
      }
    });
  }

  return () => {
    if (activeHandlers === handlers) {
      activeHandlers = null;
    }
  };
}

export interface MarkdownExCommandHandlers extends VimCommandHandlers {
  onUndo?: () => void;
  onRedo?: () => void;
  onJumpToLine?: (lineNumber: number) => void;
}

/**
 * Executes a Vim Ex command line (without the leading `:`) for editors that
 * implement their own Ex command bar (e.g., Markdown WYSIWYG Doc mode).
 */
export function executeExCommandLine(
  rawInput: string,
  handlers: MarkdownExCommandHandlers,
): boolean {
  const trimmed = rawInput.trim();
  if (!trimmed) return false;

  // Numeric line jump: `:12`
  if (/^\d+$/.test(trimmed)) {
    const lineNum = Number.parseInt(trimmed, 10);
    handlers.onJumpToLine?.(lineNum);
    handlers.onStatusMessage(`Line ${lineNum}`);
    return true;
  }

  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const args = parts.slice(1);

  switch (cmd) {
    case 'w':
    case 'write':
    case 'wq':
    case 'run':
      handlers.onStatusMessage(`:${cmd} — Updating Markdown stats...`);
      handlers.onRun();
      return true;
    case 'cl':
    case 'clear':
      handlers.onClear();
      handlers.onStatusMessage(':clear — Console cleared');
      return true;
    case 'u':
    case 'undo':
      handlers.onUndo?.();
      return true;
    case 'red':
    case 'redo':
      handlers.onRedo?.();
      return true;
    case 'src':
    case 'source':
    case 'raw':
      handlers.onToggleMarkdownMode?.('source');
      handlers.onStatusMessage('Switched to raw Markdown source');
      return true;
    case 'doc':
    case 'preview':
      handlers.onToggleMarkdownMode?.('doc');
      handlers.onStatusMessage('Switched to Markdown Doc preview');
      return true;
    case 'lang': {
      const parsed = parseLanguageAlias(args[0] ?? '');
      if (parsed) {
        handlers.onChangeLanguage(parsed);
        handlers.onStatusMessage(`Switched runtime to ${parsed}`);
      } else {
        handlers.onStatusMessage('Usage: :lang js | ts | py | kt | dart | md');
      }
      return true;
    }
    case 'share':
      handlers.onShareSnapshot();
      return true;
    case 'h':
    case 'help':
      handlers.onOpenHelp();
      return true;
    case 'se':
    case 'set': {
      if (args.length === 0) {
        handlers.onUpdateSettings((prev) => {
          const res = applySetDirective('', prev);
          handlers.onStatusMessage(res.message);
          return prev;
        });
        return true;
      }
      for (const arg of args) {
        handlers.onUpdateSettings((prev) => {
          const res = applySetDirective(arg, prev);
          handlers.onStatusMessage(res.message);
          if (res.language) {
            queueMicrotask(() => handlers.onChangeLanguage(res.language!));
          }
          return res.patch ? { ...prev, ...res.patch } : prev;
        });
      }
      return true;
    }
    default:
      handlers.onStatusMessage(`Not an editor command: :${trimmed}`);
      return false;
  }
}
