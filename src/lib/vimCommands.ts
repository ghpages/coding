import type { EditorView } from '@codemirror/view';
import { CodeMirror, Vim } from '@replit/codemirror-vim';
import { yUndoManagerKeymap } from 'y-codemirror.next';
import {
  applySetDirective,
  parseLanguageAlias,
  type VimCommandHandlers,
} from './vimExCommands';

export {
  applySetDirective,
  executeExCommandLine,
  expandVimReplacement,
  parseLanguageAlias,
  parseVimSubstituteCommand,
  type MarkdownExCommandHandlers,
  type SetDirectiveResult,
  type VimCommandHandlers,
  type VimSubstituteCommand,
  type VimSubstituteRange,
} from './vimExCommands';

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
