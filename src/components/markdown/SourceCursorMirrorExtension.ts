import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import * as Y from 'yjs';
import type { CollabSession } from '@/lib/collab';
import { sanitizeDisplayName, sanitizeHexColor } from '@/lib/defaults';
import { mapMarkdownOffsetToDocPos } from '@/lib/markdownCursorMap';

const sourceCursorMirrorPluginKey = new PluginKey<DecorationSet>('sourceCursorMirror');

interface SourceCursorAwarenessState {
  user?: {
    name?: string;
    color?: string;
    colorLight?: string;
  };
  cursor?: {
    anchor?: unknown;
    head?: unknown;
  } | null;
}

function buildSourceCursorDecorations(state: EditorState, session: CollabSession): DecorationSet {
  const mdSource = session.getCode();
  const doc = state.doc;
  const maxPos = Math.max(1, doc.content.size);
  const decorations: Decoration[] = [];

  session.awareness.getStates().forEach((rawState, clientId) => {
    if (clientId === session.doc.clientID) return;
    const aw = rawState as SourceCursorAwarenessState | undefined;
    if (!aw?.cursor?.anchor || !aw?.cursor?.head) return;

    let anchorAbs: Y.AbsolutePosition | null = null;
    let headAbs: Y.AbsolutePosition | null = null;
    try {
      anchorAbs = Y.createAbsolutePositionFromRelativePosition(
        Y.createRelativePositionFromJSON(aw.cursor.anchor),
        session.doc,
      );
      headAbs = Y.createAbsolutePositionFromRelativePosition(
        Y.createRelativePositionFromJSON(aw.cursor.head),
        session.doc,
      );
    } catch {
      return;
    }

    // Only mirror remote cursors that point into session.yText (i.e. peers editing in MD Source);
    // peers editing in Doc already have native CollaborationCaret cursors pointing into Y.XmlFragment.
    if (
      !anchorAbs ||
      !headAbs ||
      anchorAbs.type !== session.yText ||
      headAbs.type !== session.yText
    ) {
      return;
    }

    const name = sanitizeDisplayName(aw.user?.name, `Peer ${clientId}`);
    const color = sanitizeHexColor(aw.user?.color, '#2f81f7');
    const colorLight = `${color}33`;

    const pmAnchor = Math.max(
      1,
      Math.min(mapMarkdownOffsetToDocPos(mdSource, anchorAbs.index, doc), maxPos),
    );
    const pmHead = Math.max(
      1,
      Math.min(mapMarkdownOffsetToDocPos(mdSource, headAbs.index, doc), maxPos),
    );

    const from = Math.min(pmAnchor, pmHead);
    const to = Math.max(pmAnchor, pmHead);
    if (from < to) {
      decorations.push(
        Decoration.inline(
          from,
          to,
          {
            style: `background-color: ${colorLight}`,
          },
          { inclusiveStart: false, inclusiveEnd: true },
        ),
      );
    }

    decorations.push(
      Decoration.widget(
        pmHead,
        () => {
          const caret = document.createElement('span');
          caret.className = 'collaboration-carets__caret';
          caret.style.borderColor = color;
          const label = document.createElement('div');
          label.className = 'collaboration-carets__label';
          label.style.backgroundColor = color;
          label.textContent = name;
          caret.appendChild(label);
          return caret;
        },
        {
          key: `src-caret-${clientId}`,
          side: 10,
        },
      ),
    );
  });

  return DecorationSet.create(doc, decorations);
}

export interface SourceCursorMirrorOptions {
  session: CollabSession | null;
}

/**
 * Mirrors remote peers' CodeMirror (`yText`) cursors & selections into the Tiptap
 * Markdown Doc view so peers watching Doc see live carets of peers editing in MD Source.
 */
export const SourceCursorMirrorExtension = Extension.create<SourceCursorMirrorOptions>({
  name: 'sourceCursorMirror',

  addOptions() {
    return {
      session: null,
    };
  },

  addProseMirrorPlugins() {
    const session = this.options.session;
    if (!session) return [];

    return [
      new Plugin<DecorationSet>({
        key: sourceCursorMirrorPluginKey,
        state: {
          init(_config, state) {
            return buildSourceCursorDecorations(state, session);
          },
          apply(tr, prev, _oldState, newState) {
            if (tr.docChanged || tr.getMeta(sourceCursorMirrorPluginKey)) {
              return buildSourceCursorDecorations(newState, session);
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            return sourceCursorMirrorPluginKey.getState(state) ?? DecorationSet.empty;
          },
        },
        view(view) {
          const onAwarenessChange = ({
            added,
            updated,
            removed,
          }: {
            added: number[];
            updated: number[];
            removed: number[];
          }) => {
            if (view.isDestroyed) return;
            const changed = added.concat(updated, removed);
            if (changed.some((id) => id !== session.doc.clientID)) {
              view.dispatch(view.state.tr.setMeta(sourceCursorMirrorPluginKey, true));
            }
          };

          session.awareness.on('change', onAwarenessChange);
          return {
            destroy() {
              session.awareness.off('change', onAwarenessChange);
            },
          };
        },
      }),
    ];
  },
});
