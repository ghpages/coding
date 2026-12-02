import { Vim } from '@replit/codemirror-vim';
import type { EditorSettings, Language } from '../types';

export interface VimCommandHandlers {
  onRun: () => void;
  onClear: () => void;
  onChangeLanguage: (lang: Language) => void;
  onShareSnapshot: () => void;
  onOpenHelp: () => void;
  onUpdateSettings: (updater: (prev: EditorSettings) => EditorSettings) => void;
  onStatusMessage: (message: string) => void;
}

export function parseLanguageAlias(input: string): Language | null {
  const normalized = input.trim().toLowerCase();
  if (normalized === 'js' || normalized === 'javascript') return 'javascript';
  if (normalized === 'ts' || normalized === 'typescript') return 'typescript';
  if (normalized === 'py' || normalized === 'python' || normalized === 'python3') return 'python';
  if (normalized === 'kt' || normalized === 'kts' || normalized === 'kotlin') return 'kotlin';
  if (normalized === 'dart') return 'dart';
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

export function registerVimCommands(handlers: VimCommandHandlers): () => void {
  activeHandlers = handlers;

  if (!commandsRegistered) {
    commandsRegistered = true;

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
        activeHandlers?.onStatusMessage('Usage: :lang js | ts | py | kt | dart');
      }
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
