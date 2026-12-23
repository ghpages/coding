import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import {
  collectTextBlocks,
  createInitialMarkdownVimState,
  findSearchMatch,
  handleMarkdownVimKeyDown,
  posToBlockCol,
  recordMarkdownVimInsertText,
  toPublicVimMode,
  type MarkdownVimCallbacks,
  type MarkdownVimMode,
  type MarkdownVimState,
} from '@/lib/markdownVim';
import type { VimMode } from '@/types';

export const MARKDOWN_VIM_PLUGIN_KEY = new PluginKey('markdownVim');

export interface MarkdownVimController {
  state: MarkdownVimState;
  getCallbacks: () => MarkdownVimCallbacks;
  syncEnabled: (view: EditorView | null, enabled: boolean) => void;
  setMode: (view: EditorView | null, mode: MarkdownVimMode) => void;
  jumpToLine: (view: EditorView | null, lineNumber: number) => boolean;
  executeSearch: (view: EditorView | null, query: string, direction: 1 | -1) => boolean;
  getPublicMode: () => VimMode;
}

export function createMarkdownVimController(
  initialEnabled: boolean,
  getCallbacks: () => MarkdownVimCallbacks,
): MarkdownVimController {
  const state = createInitialMarkdownVimState(initialEnabled);

  const refreshView = (view: EditorView | null) => {
    if (!view || view.isDestroyed) return;
    view.dispatch(view.state.tr.setMeta(MARKDOWN_VIM_PLUGIN_KEY, { refresh: true }));
  };

  return {
    state,
    getCallbacks,
    getPublicMode: () => toPublicVimMode(state),
    syncEnabled: (view, enabled) => {
      if (state.enabled === enabled) return;
      state.enabled = enabled;
      state.mode = 'NORMAL';
      state.countStr = '';
      state.pendingOperator = '';
      state.pendingG = false;
      state.pendingFind = '';
      state.visualAnchor = null;
      getCallbacks().onModeChange?.(toPublicVimMode(state));
      refreshView(view);
    },
    setMode: (view, mode) => {
      if (state.mode !== mode) {
        state.mode = mode;
        if (mode === 'NORMAL') {
          state.visualAnchor = null;
          state.countStr = '';
          state.pendingOperator = '';
          state.pendingG = false;
          state.pendingFind = '';
        }
        getCallbacks().onModeChange?.(toPublicVimMode(state));
      }
      refreshView(view);
    },
    jumpToLine: (view, lineNumber) => {
      if (!view || view.isDestroyed) return false;
      const blocks = collectTextBlocks(view.state.doc);
      if (blocks.length === 0) return false;
      const idx = Math.max(0, Math.min(blocks.length - 1, lineNumber - 1));
      const target = blocks[idx];
      const tr = view.state.tr
        .setSelection(TextSelection.create(view.state.doc, target.start))
        .scrollIntoView();
      view.dispatch(tr);
      view.focus();
      return true;
    },
    executeSearch: (view, query, direction) => {
      if (!view || view.isDestroyed || !query) return false;
      state.lastSearch = { query, direction };
      const match = findSearchMatch(view.state.doc, view.state.selection.head, query, direction);
      if (!match) {
        getCallbacks().onStatusMessage?.(`Pattern not found: ${query}`);
        view.focus();
        return false;
      }
      const tr = view.state.tr
        .setSelection(TextSelection.create(view.state.doc, match.from))
        .scrollIntoView();
      view.dispatch(tr);
      view.focus();
      return true;
    },
  };
}

function buildNormalCursorDecorations(
  editorState: EditorState,
  vim: MarkdownVimState,
): DecorationSet {
  if (!vim.enabled || vim.mode !== 'NORMAL') {
    return DecorationSet.empty;
  }

  const head = editorState.selection.head;
  const blocks = collectTextBlocks(editorState.doc);
  const found = posToBlockCol(blocks, head);
  if (!found) return DecorationSet.empty;

  const { block, col } = found;
  if (block.text.length > 0 && col < block.text.length) {
    const from = block.offsetToPos[col];
    const to = block.offsetToPos[col + 1];
    if (to > from) {
      return DecorationSet.create(editorState.doc, [
        Decoration.inline(from, to, { class: 'pm-vim-cursor' }),
      ]);
    }
  }

  // Empty paragraph or cursor at end-of-block: render an inline block-cursor widget
  const widgetPos = Math.min(head, editorState.doc.content.size);
  const widget = Decoration.widget(
    widgetPos,
    () => {
      const span = document.createElement('span');
      span.className = 'pm-vim-cursor-eol';
      span.setAttribute('aria-hidden', 'true');
      span.textContent = '\u00a0';
      return span;
    },
    { side: 1 },
  );
  return DecorationSet.create(editorState.doc, [widget]);
}

export interface MarkdownVimExtensionOptions {
  controller: MarkdownVimController | null;
}

export const MarkdownVimExtension = Extension.create<MarkdownVimExtensionOptions>({
  name: 'markdownVim',
  priority: 1000,

  addOptions() {
    return {
      controller: null,
    };
  },

  addProseMirrorPlugins() {
    const controller = this.options.controller;
    if (!controller) return [];

    return [
      new Plugin({
        key: MARKDOWN_VIM_PLUGIN_KEY,
        props: {
          handleKeyDown(view, event) {
            if (!controller.state.enabled) return false;
            const target = event.target as HTMLElement | null;
            if (
              target &&
              (target.tagName === 'INPUT' ||
                target.tagName === 'TEXTAREA' ||
                target.tagName === 'SELECT' ||
                target.tagName === 'BUTTON' ||
                target.closest('[contenteditable="false"]'))
            ) {
              return false;
            }
            const prevMode = controller.state.mode;
            const result = handleMarkdownVimKeyDown(
              view.state,
              controller.state,
              event,
              controller.getCallbacks(),
            );
            if (!result.handled) return false;

            event.preventDefault();
            if (result.tr) {
              const tr = result.scrollIntoView ? result.tr.scrollIntoView() : result.tr;
              view.dispatch(tr.setMeta(MARKDOWN_VIM_PLUGIN_KEY, { refresh: true }));
            } else if (prevMode !== controller.state.mode) {
              view.dispatch(
                view.state.tr.setMeta(MARKDOWN_VIM_PLUGIN_KEY, { refresh: true }),
              );
            }
            return true;
          },
          handleTextInput(_view, _from, _to, text) {
            // Guard against IME/dead-key or stray printable input leaking in NORMAL/VISUAL mode
            if (controller.state.enabled && controller.state.mode !== 'INSERT') {
              return true;
            }
            if (controller.state.enabled && controller.state.mode === 'INSERT') {
              recordMarkdownVimInsertText(controller.state, text);
            }
            return false;
          },
          decorations(editorState) {
            return buildNormalCursorDecorations(editorState, controller.state);
          },
        },
      }),
    ];
  },
});
