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
  if (normalized === 'flutter' || normalized === 'fl') return 'flutter';
  if (normalized === 'swift') return 'swift';
  if (normalized === 'go' || normalized === 'golang') return 'go';
  if (normalized === 'rs' || normalized === 'rust') return 'rust';
  if (normalized === 'cpp' || normalized === 'c++' || normalized === 'cxx' || normalized === 'cc') {
    return 'cpp';
  }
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
