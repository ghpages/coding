import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Collaboration, { isChangeOrigin } from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import Image from '@tiptap/extension-image';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { EditorContent, useEditor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import * as Y from 'yjs';
import {
  Bold,
  Check,
  CheckSquare,
  Code,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileText,
  Hash,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  ListTree,
  MessageSquare,
  MessageSquarePlus,
  Minus,
  Pencil,
  Plus,
  Quote,
  Redo2,
  Strikethrough,
  Undo2,
  Upload,
  WrapText,
  X,
} from 'lucide-react';
import { DrawingOverlay, DrawingToolbar, useDrawingToolState } from '@/components/DrawingOverlay';
import { MarkdownCommentsSidebar } from '@/components/MarkdownCommentsSidebar';
import { MarkdownOutlineSidebar } from '@/components/MarkdownOutlineSidebar';
import { HighlightedCodeBlock } from '@/components/markdown/CodeBlockNode';
import { CommentMark, removeCommentMarkById } from '@/components/markdown/CommentMark';
import { GitHubGistNode } from '@/components/markdown/GistNode';
import { SourceCursorMirrorExtension } from '@/components/markdown/SourceCursorMirrorExtension';
import {
  createMarkdownVimController,
  MarkdownVimExtension,
} from '@/components/markdown/VimExtension';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { useI18n } from '@/hooks/useI18n';
import { copyText } from '@/lib/clipboard';
import { MARKDOWN_SYNC_ORIGIN, type CollabSession } from '@/lib/collab';
import {
  appendCommentReply,
  clampCommentRange,
  createCommentThread,
  shouldShowCommentsSidebar,
  toggleResolveThread,
  type CommentThread,
  type CommentsSidebarPref,
  type PendingCommentTarget,
} from '@/lib/comments';
import { randomId } from '@/lib/crypto';
import { DEFAULT_CONTENT_METRICS, type DrawingContentMetrics } from '@/lib/drawing';
import { parseGistUrl } from '@/lib/githubGist';
import { mapDocPosToMarkdownOffset } from '@/lib/markdownCursorMap';
import {
  shouldShowOutlineSidebar,
  type MarkdownOutlineItem,
  type OutlineSidebarPref,
} from '@/lib/markdownOutline';
import { getCursorLineCol, type MarkdownVimCallbacks } from '@/lib/markdownVim';
import { executeExCommandLine } from '@/lib/vimCommands';
import type { CursorPosition, DrawingStroke, EditorSettings, Language, VimMode } from '@/types';

interface MarkdownEditorProps {
  session: CollabSession;
  drawings: DrawingStroke[];
  userName: string;
  userColor: string;
  readOnly?: boolean;
  isHost?: boolean;
  hidden?: boolean;
  vimEnabled: boolean;
  lineWrap?: boolean;
  displayFilename?: string | null;
  onCopyCode: () => Promise<boolean>;
  onToggleWrap?: () => void;
  onUploadFile?: () => void;
  onSwitchToSource: () => void;
  onVimModeChange: (mode: VimMode) => void;
  onCursorChange: (pos: CursorPosition) => void;
  onRun: () => void;
  onClear: () => void;
  onChangeLanguage: (lang: Language) => void;
  onShareSnapshot: () => void;
  onOpenHelp: () => void;
  onUpdateSettings: (updater: (prev: EditorSettings) => EditorSettings) => void;
  onStatusMessage: (message: string) => void;
}

type GutterPromptMode = null | 'gist' | 'image';

function isSafeImageUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    // ignore
  }
  return null;
}

function extractOutlineFromDoc(
  doc: {
    descendants: (
      fn: (
        node: { type: { name: string }; attrs?: Record<string, unknown>; textContent: string },
        pos: number,
      ) => void,
    ) => void;
  },
): MarkdownOutlineItem[] {
  const items: MarkdownOutlineItem[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const text = node.textContent.trim();
      if (!text) return;
      const rawLevel = Number(node.attrs?.level ?? 1);
      const level = Math.min(6, Math.max(1, rawLevel)) as 1 | 2 | 3 | 4 | 5 | 6;
      const headingIndex = items.length;
      items.push({
        id: `md-h-${headingIndex}-${pos}`,
        level,
        text,
        headingIndex,
        pos,
      });
    }
  });
  return items;
}

function outlineItemsEqual(a: MarkdownOutlineItem[], b: MarkdownOutlineItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i].level !== b[i].level ||
      a[i].text !== b[i].text ||
      a[i].pos !== b[i].pos
    ) {
      return false;
    }
  }
  return true;
}

export function MarkdownEditor({
  session,
  drawings,
  userName,
  userColor,
  readOnly = false,
  isHost = false,
  hidden = false,
  vimEnabled,
  lineWrap = false,
  displayFilename,
  onCopyCode,
  onToggleWrap,
  onUploadFile,
  onSwitchToSource,
  onVimModeChange,
  onCursorChange,
  onRun,
  onClear,
  onChangeLanguage,
  onShareSnapshot,
  onOpenHelp,
  onUpdateSettings,
  onStatusMessage,
}: MarkdownEditorProps) {
  const { t } = useI18n();
  const { copied, trigger: handleCopy } = useCopyFeedback(onCopyCode);
  const [wordCount, setWordCount] = useState(0);
  const [outlineItems, setOutlineItems] = useState<MarkdownOutlineItem[]>([]);
  const [outlinePref, setOutlinePref] = useState<OutlineSidebarPref>('auto');
  const [activeHeadingIndex, setActiveHeadingIndex] = useState(0);
  const [isCompactOutline, setIsCompactOutline] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 840 : false,
  );
  const [bodyRowWidth, setBodyRowWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1200,
  );
  const [comments, setComments] = useState<CommentThread[]>(() => session.getComments());
  const [commentsPref, setCommentsPref] = useState<CommentsSidebarPref>('auto');
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [pendingCommentTarget, setPendingCommentTarget] = useState<PendingCommentTarget | null>(null);
  const [hoverCommentTrigger, setHoverCommentTrigger] = useState<
    (PendingCommentTarget & { top: number }) | null
  >(null);
  const [selectionCommentTrigger, setSelectionCommentTrigger] = useState<
    (PendingCommentTarget & { top: number }) | null
  >(null);
  const [showDocLineNumbers, setShowDocLineNumbers] = useState(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('coding-pages:md-doc-line-numbers') === '1';
    } catch {
      return false;
    }
  });
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [localVimMode, setLocalVimMode] = useState<VimMode>(vimEnabled ? 'NORMAL' : 'OFF');
  const [vimBarPrefix, setVimBarPrefix] = useState<null | ':' | '/' | '?'>(null);
  const [vimBarValue, setVimBarValue] = useState('');

  // Collaborative Draw Over Doc / Whiteboard state
  const [drawEnabled, setDrawEnabled] = useState(false);
  const [whiteboardMode, setWhiteboardMode] = useState(false);
  const [drawVisible, setDrawVisible] = useState(true);
  const [scrollPos, setScrollPos] = useState({ left: 0, top: 0 });
  const [contentMetrics, setContentMetrics] = useState<DrawingContentMetrics>(DEFAULT_CONTENT_METRICS);
  const drawingToolState = useDrawingToolState(userColor, drawEnabled && !readOnly);

  // Medium-style left-gutter hover `+` menu state
  const [gutterTop, setGutterTop] = useState<number | null>(null);
  const [gutterBlockPos, setGutterBlockPos] = useState<number | null>(null);
  const [gutterOpen, setGutterOpen] = useState(false);
  const [gutterPrompt, setGutterPrompt] = useState<GutterPromptMode>(null);
  const [gutterInput, setGutterInput] = useState('');
  const [gutterError, setGutterError] = useState<string | null>(null);

  // Inline link prompt inside BubbleMenu
  const [linkPromptOpen, setLinkPromptOpen] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');

  const bodyRowRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapperRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const articleWrapRef = useRef<HTMLDivElement | null>(null);
  const gutterMenuRef = useRef<HTMLDivElement | null>(null);
  const vimBarInputRef = useRef<HTMLInputElement | null>(null);
  const syncTimerRef = useRef<number | null>(null);
  const localSourceSyncTimerRef = useRef<number | null>(null);
  const lastSerializedMdRef = useRef<string>('');
  const applyingExternalRef = useRef(false);
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;

  const awarenessProvider = useMemo(() => ({ awareness: session.awareness }), [session.awareness]);
  const xmlFragment = session.yMarkdown;

  const vimCallbacksRef = useRef<MarkdownVimCallbacks>({ readOnly });
  const vimController = useMemo(
    () => createMarkdownVimController(vimEnabled, () => vimCallbacksRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session],
  );

  const editor = useEditor(
    {
      editable: !readOnly,
      extensions: [
        StarterKit.configure({
          undoRedo: false,
          codeBlock: false,
          link: {
            openOnClick: true,
            autolink: true,
            HTMLAttributes: {
              rel: 'noopener noreferrer',
              target: '_blank',
            },
          },
        }),
        HighlightedCodeBlock,
        TaskList,
        TaskItem.configure({ nested: true }),
        Image.configure({
          inline: false,
          allowBase64: false,
        }),
        Placeholder.configure({
          placeholder: ({ node }) =>
            node.type.name === 'heading'
              ? 'Heading…'
              : 'Write something, or click + on the left to insert blocks or a GitHub Gist…',
        }),
        GitHubGistNode,
        CommentMark,
        Markdown,
        Collaboration.configure({
          document: session.doc,
          fragment: xmlFragment,
          yUndoOptions: {
            undoManager: session.undoManager,
          },
        }),
        CollaborationCaret.configure({
          provider: awarenessProvider,
          user: {
            name: userName,
            color: userColor,
          },
        }),
        SourceCursorMirrorExtension.configure({
          session,
        }),
        MarkdownVimExtension.configure({
          controller: vimController,
        }),
      ],
      editorProps: {
        attributes: {
          class: 'markdown-prose focus:outline-none',
          'aria-label': 'Collaborative Markdown document',
        },
      },
      onSelectionUpdate: ({ editor: ed }) => {
        if (hiddenRef.current) return;
        onCursorChange(getCursorLineCol(ed.state.doc, ed.state.selection.head));
        try {
          const md = session.getCode();
          const anchorIdx = mapDocPosToMarkdownOffset(ed.state.doc, ed.state.selection.anchor, md);
          const headIdx = mapDocPosToMarkdownOffset(ed.state.doc, ed.state.selection.head, md);
          session.awareness.setLocalStateField('mdSourceCursor', {
            anchor: Y.createRelativePositionFromTypeIndex(session.yText, anchorIdx),
            head: Y.createRelativePositionFromTypeIndex(session.yText, headIdx),
          });
        } catch {
          // ignore transient awareness position errors
        }
      },
      onBlur: () => {
        if (!hiddenRef.current) {
          session.awareness.setLocalStateField('mdSourceCursor', null);
        }
      },
      onUpdate: ({ editor: ed, transaction }) => {
        const plain = ed.getText().trim();
        setWordCount(plain ? plain.split(/\s+/).length : 0);
        const nextOutline = extractOutlineFromDoc(ed.state.doc);
        setOutlineItems((prev) => (outlineItemsEqual(prev, nextOutline) ? prev : nextOutline));

        // Ignore programmatic sync writes, readOnly viewers, background hidden syncs,
        // and remote Yjs Collaboration updates so we never echo or clobber raw Markdown.
        if (
          applyingExternalRef.current ||
          readOnly ||
          hiddenRef.current ||
          isChangeOrigin(transaction)
        ) {
          return;
        }
        if (syncTimerRef.current) {
          window.clearTimeout(syncTimerRef.current);
        }
        syncTimerRef.current = window.setTimeout(() => {
          syncTimerRef.current = null;
          try {
            const md = ed.getMarkdown().trimEnd() + '\n';
            const existing = session.getCode();
            if (md !== existing) {
              lastSerializedMdRef.current = md;
              session.doc.transact(() => {
                session.yText.delete(0, session.yText.length);
                session.yText.insert(0, md);
                session.yMeta.set('mdAuthoritative', 'doc');
              }, MARKDOWN_SYNC_ORIGIN);
            }
            session.markMarkdownDocSynced();
          } catch {
            // ignore serialization edge cases mid-transaction
          }
        }, 180);
      },
    },
    [session, xmlFragment, awarenessProvider, vimController],
  );

  // Keep Vim callbacks fresh without recreating the Tiptap editor instance
  vimCallbacksRef.current = {
    readOnly,
    onModeChange: (nextMode) => {
      setLocalVimMode(nextMode);
      onVimModeChange(nextMode);
    },
    onStatusMessage,
    onOpenCommandBar: (prefix) => {
      setVimBarPrefix(prefix);
      setVimBarValue('');
      window.requestAnimationFrame(() => {
        vimBarInputRef.current?.focus();
      });
    },
    onUndo: () => {
      if (editor && !editor.isDestroyed) {
        editor.chain().focus().undo().run();
      }
    },
    onRedo: () => {
      if (editor && !editor.isDestroyed) {
        editor.chain().focus().redo().run();
      }
    },
    onIndentList: () => {
      if (!editor || editor.isDestroyed) return false;
      if (editor.can().sinkListItem('taskItem')) {
        return editor.chain().focus().sinkListItem('taskItem').run();
      }
      if (editor.can().sinkListItem('listItem')) {
        return editor.chain().focus().sinkListItem('listItem').run();
      }
      return false;
    },
    onOutdentList: () => {
      if (!editor || editor.isDestroyed) return false;
      if (editor.can().liftListItem('taskItem')) {
        return editor.chain().focus().liftListItem('taskItem').run();
      }
      if (editor.can().liftListItem('listItem')) {
        return editor.chain().focus().liftListItem('listItem').run();
      }
      return false;
    },
    onCopyRegister: (text) => {
      if (text) {
        void copyText(text);
      }
    },
  };

  // Sync Vim enabled state into ProseMirror plugin & global StatusBar (only when Doc view is active)
  useEffect(() => {
    const view = editor && !editor.isDestroyed ? editor.view : null;
    vimController.syncEnabled(view, vimEnabled);
    const nextMode = vimController.getPublicMode();
    setLocalVimMode(nextMode);
    if (!hidden) {
      onVimModeChange(nextMode);
      if (editor && !editor.isDestroyed) {
        onCursorChange(getCursorLineCol(editor.state.doc, editor.state.selection.head));
      }
    } else {
      session.awareness.setLocalStateField('mdSourceCursor', null);
    }
    if (!vimEnabled) {
      setVimBarPrefix(null);
      setVimBarValue('');
    }
  }, [editor, hidden, onCursorChange, onVimModeChange, session, vimController, vimEnabled]);

  useEffect(() => {
    return () => {
      session.awareness.setLocalStateField('mdSourceCursor', null);
    };
  }, [session]);

  const handleCloseVimBar = useCallback(() => {
    setVimBarPrefix(null);
    setVimBarValue('');
    if (editor && !editor.isDestroyed) {
      editor.view.focus();
    }
  }, [editor]);

  // Flush any debounced Doc -> Source edit immediately before switching to Raw Source
  const handleSwitchToSource = useCallback(() => {
    if (syncTimerRef.current && editor && !editor.isDestroyed && !readOnly) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
      try {
        const md = editor.getMarkdown().trimEnd() + '\n';
        const existing = session.getCode();
        if (md !== existing) {
          lastSerializedMdRef.current = md;
          session.doc.transact(() => {
            session.yText.delete(0, session.yText.length);
            session.yText.insert(0, md);
            session.yMeta.set('mdAuthoritative', 'doc');
          }, MARKDOWN_SYNC_ORIGIN);
        }
        session.markMarkdownDocSynced();
      } catch {
        // ignore serialization edge cases mid-transaction
      }
    }
    session.undoManager.stopCapturing();
    onSwitchToSource();
  }, [editor, onSwitchToSource, readOnly, session]);

  const handleSubmitVimBar = useCallback(
    (e: React.SyntheticEvent) => {
      e.preventDefault();
      const prefix = vimBarPrefix;
      const query = vimBarValue;
      setVimBarPrefix(null);
      setVimBarValue('');
      const view = editor && !editor.isDestroyed ? editor.view : null;
      if (!prefix) return;

      if (prefix === '/' || prefix === '?') {
        if (query) {
          vimController.executeSearch(view, query, prefix === '/' ? 1 : -1);
        } else {
          view?.focus();
        }
        return;
      }

      executeExCommandLine(query, {
        onRun,
        onClear,
        onChangeLanguage,
        onShareSnapshot,
        onOpenHelp,
        onUpdateSettings,
        onStatusMessage,
        onToggleMarkdownMode: (mode) => {
          if (mode === 'source') handleSwitchToSource();
        },
        onUndo: () => {
          if (editor && !editor.isDestroyed) editor.chain().focus().undo().run();
        },
        onRedo: () => {
          if (editor && !editor.isDestroyed) editor.chain().focus().redo().run();
        },
        onJumpToLine: (lineNumber) => {
          vimController.jumpToLine(view, lineNumber);
        },
      });
      view?.focus();
    },
    [
      editor,
      onChangeLanguage,
      onClear,
      onOpenHelp,
      onRun,
      onShareSnapshot,
      onStatusMessage,
      handleSwitchToSource,
      onUpdateSettings,
      vimBarPrefix,
      vimBarValue,
      vimController,
    ],
  );

  // Wire unified Y.UndoManager across Doc (Y.XmlFragment) and Source (Y.Text):
  // - Track Tiptap's ySyncPluginKey origin on session.undoManager so Doc & Source share one stack
  // - Mirror Doc-originated undo/redo immediately back to session.yText (even while in Source tab)
  // - Restore session.undoManager if yUndoPlugin detaches it when switching language away from Markdown
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    session.ensureUndoManagerActive();

    const syncPlugin = editor.state.plugins.find((p) => {
      const key = (p as unknown as { key?: string }).key;
      return typeof key === 'string' && key.startsWith('y-sync$');
    });
    const syncOrigin = (syncPlugin as unknown as { spec?: { key?: unknown } } | undefined)?.spec
      ?.key;
    if (syncOrigin) {
      session.undoManager.addTrackedOrigin(syncOrigin);
    }

    const um = session.undoManager;
    const syncStacks = () => {
      setCanUndo(um.undoStack.length > 0);
      setCanRedo(um.redoStack.length > 0);
    };
    const handleStackPopped = (event: { changedParentTypes: Map<unknown, unknown> }) => {
      syncStacks();
      if (readOnly || editor.isDestroyed) return;
      // When Undo/Redo reverted a Doc edit in Y.XmlFragment (e.g. triggered from Source tab),
      // immediately mirror the reverted Doc markdown back to session.yText without polluting UndoManager.
      if (event.changedParentTypes.has(xmlFragment)) {
        queueMicrotask(() => {
          if (editor.isDestroyed) return;
          if (syncTimerRef.current) {
            window.clearTimeout(syncTimerRef.current);
            syncTimerRef.current = null;
          }
          try {
            const md = editor.isEmpty ? '' : editor.getMarkdown().trimEnd() + '\n';
            const existing = session.getCode();
            if (md !== existing) {
              lastSerializedMdRef.current = md;
              session.doc.transact(() => {
                session.yText.delete(0, session.yText.length);
                if (md) session.yText.insert(0, md);
                session.yMeta.set('mdAuthoritative', 'doc');
              }, MARKDOWN_SYNC_ORIGIN);
            }
            session.markMarkdownDocSynced();
          } catch {
            // ignore serialization edge cases mid-undo
          }
        });
      }
    };

    syncStacks();
    um.on('stack-item-added', syncStacks);
    um.on('stack-item-popped', handleStackPopped);
    um.on('stack-cleared', syncStacks);

    return () => {
      um.off('stack-item-added', syncStacks);
      um.off('stack-item-popped', handleStackPopped);
      um.off('stack-cleared', syncStacks);
      if (syncOrigin) {
        um.removeTrackedOrigin(syncOrigin);
      }
      queueMicrotask(() => {
        session.ensureUndoManagerActive();
      });
    };
  }, [editor, readOnly, session, xmlFragment]);

  // Keep editable & user presence synced when props change
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || !editor.isInitialized) return;
    editor.chain().updateUser({ name: userName, color: userColor }).run();
  }, [editor, userName, userColor]);

  // Seed Y.XmlFragment from session.yText on initial load, and mirror local/source yText updates
  // (e.g., Raw Source tab edits, AI Apply, History Restore, File Upload, or MCP replace/patch).
  // Also lets the Host mirror remote Raw Source edits into Y.XmlFragment so live Doc viewers stay synced.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    let cancelled = false;
    let remoteSourceTimer: number | null = null;

    const loadFromYText = (force: boolean) => {
      if (cancelled || editor.isDestroyed) return;
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      if (localSourceSyncTimerRef.current) {
        window.clearTimeout(localSourceSyncTimerRef.current);
        localSourceSyncTimerRef.current = null;
      }
      const md = session.getCode();
      if (!force && xmlFragment.length > 0) {
        const plain = editor.getText().trim();
        setWordCount(plain ? plain.split(/\s+/).length : 0);
        const nextOutline = extractOutlineFromDoc(editor.state.doc);
        setOutlineItems((prev) => (outlineItemsEqual(prev, nextOutline) ? prev : nextOutline));
        return;
      }
      if (!force && !md.trim()) return;
      applyingExternalRef.current = true;
      try {
        lastSerializedMdRef.current = md;
        if (!md.trim()) {
          if (xmlFragment.length > 0) {
            session.doc.transact(() => {
              xmlFragment.delete(0, xmlFragment.length);
            }, MARKDOWN_SYNC_ORIGIN);
          }
          editor.chain().setMeta('addToHistory', false).clearContent(false).run();
        } else {
          editor
            .chain()
            .setMeta('addToHistory', false)
            .setContent(md, { contentType: 'markdown', emitUpdate: false })
            .run();
        }
        const plain = editor.getText().trim();
        setWordCount(plain ? plain.split(/\s+/).length : 0);
        const nextOutline = extractOutlineFromDoc(editor.state.doc);
        setOutlineItems((prev) => (outlineItemsEqual(prev, nextOutline) ? prev : nextOutline));
        session.markMarkdownDocSynced();
      } finally {
        window.setTimeout(() => {
          applyingExternalRef.current = false;
        }, 50);
      }
    };

    // Immediate sync when returning from MD Source tab (or after local MCP/file edit while unmounted)
    if (!readOnly && session.isLocalMarkdownSourceDirty()) {
      loadFromYText(true);
    }

    const runInitialSeed = () => {
      void session.indexeddbReady.then(() => {
        if (cancelled || editor.isDestroyed) return;
        const md = session.getCode();
        // Sync if MD Source is authoritative (e.g. edited in Source before reload/switch)
        // OR if xmlFragment is still empty on initial room load.
        if (!readOnly && (session.isMarkdownSourceDirty() || (editor.isEmpty && md.trim()))) {
          loadFromYText(true);
        } else {
          const plain = editor.getText().trim();
          setWordCount(plain ? plain.split(/\s+/).length : 0);
          const nextOutline = extractOutlineFromDoc(editor.state.doc);
          setOutlineItems((prev) => (outlineItemsEqual(prev, nextOutline) ? prev : nextOutline));
        }
      });
    };

    const seedTimer = window.setTimeout(runInitialSeed, isHost ? 40 : 900);

    const scheduleRemoteSourceSync = () => {
      if (cancelled || !isHost || readOnly || editor.isDestroyed) return;
      if (session.yMeta.get('mdAuthoritative') !== 'source') return;
      if (remoteSourceTimer) window.clearTimeout(remoteSourceTimer);
      remoteSourceTimer = window.setTimeout(() => {
        remoteSourceTimer = null;
        if (!cancelled && !editor.isDestroyed && session.yMeta.get('mdAuthoritative') === 'source') {
          loadFromYText(true);
        }
      }, 220);
    };

    const handleYTextExternal = (_ev: unknown, tr: { origin: unknown }) => {
      if (tr.origin === MARKDOWN_SYNC_ORIGIN) return;
      if (editor.isDestroyed) return;
      if (tr.origin === 'collab-remote') {
        scheduleRemoteSourceSync();
        return;
      }
      if (readOnly) return;
      const md = session.getCode();
      if (
        tr.origin !== session.undoManager &&
        md === lastSerializedMdRef.current &&
        !session.isLocalMarkdownSourceDirty()
      ) {
        return;
      }
      // Undo/Redo on yText should mirror into Doc immediately (zero debounce);
      // rapid typing/backspacing in MD Source debounces ~100ms for smooth remote streaming.
      if (hiddenRef.current && tr.origin !== session.undoManager) {
        if (localSourceSyncTimerRef.current) {
          window.clearTimeout(localSourceSyncTimerRef.current);
        }
        localSourceSyncTimerRef.current = window.setTimeout(() => {
          localSourceSyncTimerRef.current = null;
          loadFromYText(true);
        }, 100);
      } else {
        loadFromYText(true);
      }
    };
    const handleMetaAuthoritative = (ev: { keysChanged: Set<string>; transaction: { origin: unknown } }) => {
      if (
        ev.transaction.origin === 'collab-remote' &&
        ev.keysChanged.has('mdAuthoritative') &&
        session.yMeta.get('mdAuthoritative') === 'source'
      ) {
        scheduleRemoteSourceSync();
      }
    };
    session.yText.observe(handleYTextExternal);
    session.yMeta.observe(handleMetaAuthoritative);

    return () => {
      cancelled = true;
      window.clearTimeout(seedTimer);
      if (remoteSourceTimer) window.clearTimeout(remoteSourceTimer);
      if (localSourceSyncTimerRef.current) {
        window.clearTimeout(localSourceSyncTimerRef.current);
        localSourceSyncTimerRef.current = null;
      }
      session.yText.unobserve(handleYTextExternal);
      session.yMeta.unobserve(handleMetaAuthoritative);
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, [editor, hidden, isHost, readOnly, session, xmlFragment]);

  const outlineVisible = shouldShowOutlineSidebar(
    outlinePref,
    outlineItems.length,
    isCompactOutline,
  );

  const openCommentsCount = useMemo(
    () => comments.filter((c) => !c.resolved).length,
    [comments],
  );
  const isCompactComments = bodyRowWidth < (outlineVisible ? 1080 : 900);
  const commentsVisible = shouldShowCommentsSidebar(
    commentsPref,
    openCommentsCount,
    isCompactComments,
  );

  // Live-sync inline comment threads from E2EE Yjs map
  useEffect(() => {
    const syncComments = () => {
      setComments(session.getComments());
    };
    syncComments();
    session.yComments.observe(syncComments);
    return () => {
      session.yComments.unobserve(syncComments);
    };
  }, [session]);

  // Sync active & resolved highlight attributes onto rendered <mark data-comment-id> elements
  useEffect(() => {
    const article = articleWrapRef.current;
    if (!article) return;
    const resolvedSet = new Set(comments.filter((c) => c.resolved).map((c) => c.id));
    const marks = article.querySelectorAll('mark.md-inline-comment[data-comment-id]');
    marks.forEach((el) => {
      const id = el.getAttribute('data-comment-id');
      if (!id) return;
      if (id === activeCommentId) {
        el.setAttribute('data-comment-active', 'true');
      } else {
        el.removeAttribute('data-comment-active');
      }
      if (resolvedSet.has(id)) {
        el.setAttribute('data-comment-resolved', 'true');
      } else {
        el.removeAttribute('data-comment-resolved');
      }
    });
  }, [activeCommentId, comments, editor, wordCount]);

  const handleToggleComments = useCallback(() => {
    setCommentsPref((prev) => {
      const currentlyVisible = shouldShowCommentsSidebar(
        prev,
        openCommentsCount,
        isCompactComments,
      );
      return currentlyVisible ? 'closed' : 'open';
    });
  }, [isCompactComments, openCommentsCount]);

  const handleSelectCommentThread = useCallback((commentId: string) => {
    setActiveCommentId(commentId);
    const article = articleWrapRef.current;
    if (!article) return;
    const target = article.querySelector(
      `mark.md-inline-comment[data-comment-id="${CSS.escape(commentId)}"]`,
    ) as HTMLElement | null;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, []);

  const handleStartPendingComment = useCallback(
    (target: PendingCommentTarget) => {
      if (readOnly) return;
      setGutterOpen(false);
      setLinkPromptOpen(false);
      setPendingCommentTarget(target);
      setCommentsPref('open');
    },
    [readOnly],
  );

  const handleCancelPendingComment = useCallback(() => {
    setPendingCommentTarget(null);
  }, []);

  const handleSubmitPendingComment = useCallback(
    (rawText: string) => {
      if (!editor || editor.isDestroyed || readOnly || !pendingCommentTarget) return;
      const text = rawText.trim();
      if (!text) return;
      const range = clampCommentRange(
        pendingCommentTarget.from,
        pendingCommentTarget.to,
        editor.state.doc.content.size,
      );
      if (!range) {
        setPendingCommentTarget(null);
        return;
      }
      const liveQuote =
        editor.state.doc.textBetween(range.from, range.to, ' ').trim() ||
        pendingCommentTarget.quote;
      const commentId = `c-${randomId(10)}`;
      const thread = createCommentThread({
        id: commentId,
        quote: liveQuote,
        author: userName,
        color: userColor,
        text,
      });
      if (!thread) return;
      editor.chain().focus().setTextSelection(range).setMark('comment', { commentId }).run();
      session.upsertComment(thread);
      setActiveCommentId(commentId);
      setCommentsPref('open');
      setPendingCommentTarget(null);
      setSelectionCommentTrigger(null);
    },
    [editor, pendingCommentTarget, readOnly, session, userColor, userName],
  );

  const handleReplyComment = useCallback(
    (commentId: string, text: string) => {
      if (readOnly) return;
      const existing = session.yComments.get(commentId);
      if (!existing) return;
      const updated = appendCommentReply(existing, {
        id: `r-${randomId(8)}`,
        author: userName,
        color: userColor,
        text,
      });
      if (updated) {
        session.upsertComment(updated);
      }
    },
    [readOnly, session, userColor, userName],
  );

  const handleToggleResolveComment = useCallback(
    (commentId: string) => {
      if (readOnly) return;
      const existing = session.yComments.get(commentId);
      if (!existing) return;
      const updated = toggleResolveThread(existing, userName);
      session.upsertComment(updated);
    },
    [readOnly, session, userName],
  );

  const handleDeleteComment = useCallback(
    (commentId: string) => {
      if (readOnly) return;
      if (editor && !editor.isDestroyed) {
        removeCommentMarkById(editor, commentId);
      }
      session.deleteComment(commentId);
      setActiveCommentId((prev) => (prev === commentId ? null : prev));
    },
    [editor, readOnly, session],
  );

  const handleDocumentClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement | null)?.closest?.(
      'mark.md-inline-comment[data-comment-id]',
    ) as HTMLElement | null;
    if (!target) return;
    if (target.getAttribute('data-comment-resolved') === 'true') return;
    const commentId = target.getAttribute('data-comment-id');
    if (commentId) {
      setActiveCommentId(commentId);
      setCommentsPref('open');
    }
  }, []);

  const handleToggleOutline = useCallback(() => {
    setOutlinePref((prev) => {
      const currentlyVisible = shouldShowOutlineSidebar(
        prev,
        outlineItems.length,
        isCompactOutline,
      );
      return currentlyVisible ? 'closed' : 'open';
    });
  }, [isCompactOutline, outlineItems.length]);

  const handleJumpToOutlineItem = useCallback(
    (item: MarkdownOutlineItem) => {
      setActiveHeadingIndex(item.headingIndex);
      const article = articleWrapRef.current;
      if (article) {
        const headingEls = article.querySelectorAll(
          '.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6',
        );
        const targetEl = headingEls[item.headingIndex] as HTMLElement | undefined;
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
      if (editor && !editor.isDestroyed && !readOnly && typeof item.pos === 'number') {
        try {
          const safePos = Math.min(item.pos + 1, editor.state.doc.content.size);
          editor.chain().focus().setTextSelection(safePos).run();
        } catch {
          // ignore transient position mismatch during concurrent edits
        }
      }
    },
    [editor, readOnly],
  );

  // Track available width inside Markdown editor so Outline & Comments stay compact overlays on narrow panes
  useEffect(() => {
    const row = bodyRowRef.current;
    if (!row) return;
    const updateCompact = () => {
      setBodyRowWidth(row.clientWidth);
      setIsCompactOutline(row.clientWidth < 840);
    };
    updateCompact();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateCompact);
    ro.observe(row);
    return () => ro.disconnect();
  }, []);

  // Keep scroll offset, active outline heading, & centered article origin synchronized
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateActiveHeading = () => {
      const article = articleWrapRef.current;
      if (!article) return;
      const headingEls = article.querySelectorAll(
        '.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6',
      );
      if (headingEls.length === 0) return;
      const threshold = el.getBoundingClientRect().top + 88;
      let activeIdx = 0;
      for (let i = 0; i < headingEls.length; i += 1) {
        if (headingEls[i].getBoundingClientRect().top <= threshold) {
          activeIdx = i;
        } else {
          break;
        }
      }
      setActiveHeadingIndex((prev) => (prev === activeIdx ? prev : activeIdx));
    };
    const handleScroll = () => {
      setScrollPos({ left: el.scrollLeft, top: el.scrollTop });
      updateActiveHeading();
    };
    const measureOrigin = () => {
      const wrapper = canvasWrapperRef.current;
      const article = articleWrapRef.current;
      if (!wrapper || !article) return;
      const prose = article.querySelector('.ProseMirror') as HTMLElement | null;
      const target = prose ?? article;
      const wrapperRect = wrapper.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const originLeft =
        Math.round((targetRect.left - wrapperRect.left + el.scrollLeft) * 10) / 10;
      const originTop =
        Math.round((targetRect.top - wrapperRect.top + el.scrollTop) * 10) / 10;
      setContentMetrics((prev) => {
        if (
          Math.abs(prev.originLeft - originLeft) <= 0.2 &&
          Math.abs(prev.originTop - originTop) <= 0.2
        ) {
          return prev;
        }
        return { originLeft, originTop, scaleX: 1, scaleY: 1 };
      });
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    const rafId = window.requestAnimationFrame(measureOrigin);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measureOrigin);
      if (canvasWrapperRef.current) ro.observe(canvasWrapperRef.current);
      ro.observe(el);
      if (articleWrapRef.current) ro.observe(articleWrapRef.current);
    }
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      el.removeEventListener('scroll', handleScroll);
    };
  }, [editor]);

  // Close floating `+` menu when clicking outside
  useEffect(() => {
    if (!gutterOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (gutterMenuRef.current && !gutterMenuRef.current.contains(e.target as Node)) {
        setGutterOpen(false);
        setGutterPrompt(null);
        setGutterError(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [gutterOpen]);

  // Track hovered block in the Medium canvas to position the left-gutter `+` button
  const handleCanvasMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (readOnly || drawEnabled || gutterOpen || !editor || !articleWrapRef.current) return;
      const proseRoot = articleWrapRef.current.querySelector('.ProseMirror');
      if (!proseRoot) return;

      const wrapRect = articleWrapRef.current.getBoundingClientRect();
      const children = Array.from(proseRoot.children) as HTMLElement[];
      let bestEl: HTMLElement | null = null;
      let bestDist = Infinity;

      for (const child of children) {
        const rect = child.getBoundingClientRect();
        if (e.clientY >= rect.top - 8 && e.clientY <= rect.bottom + 8) {
          bestEl = child;
          bestDist = 0;
          break;
        }
        const center = (rect.top + rect.bottom) / 2;
        const dist = Math.abs(e.clientY - center);
        if (dist < bestDist && dist < 44) {
          bestDist = dist;
          bestEl = child;
        }
      }

      if (bestEl) {
        const rect = bestEl.getBoundingClientRect();
        const top = Math.max(0, Math.round(rect.top - wrapRect.top + Math.min(rect.height / 2, 16) - 13));
        setGutterTop(top);
        try {
          const pos = editor.view.posAtDOM(bestEl, 0);
          setGutterBlockPos(pos);
          const safePos = Math.max(0, Math.min(pos, editor.state.doc.content.size));
          const $pos = editor.state.doc.resolve(safePos);
          if ($pos.depth >= 1) {
            const blockStart = $pos.start(1);
            const blockEnd = $pos.end(1);
            const blockQuote =
              blockEnd > blockStart
                ? editor.state.doc.textBetween(blockStart, blockEnd, ' ').trim()
                : '';
            if (blockQuote.length > 0) {
              setHoverCommentTrigger({
                from: blockStart,
                to: blockEnd,
                quote: blockQuote.slice(0, 180),
                scope: 'block',
                top,
              });
            } else {
              setHoverCommentTrigger(null);
            }
          } else {
            setHoverCommentTrigger(null);
          }
        } catch {
          setGutterBlockPos(null);
          setHoverCommentTrigger(null);
        }
      } else {
        setHoverCommentTrigger(null);
      }
    },
    [drawEnabled, editor, gutterOpen, readOnly],
  );

  // Also keep `+` positioned at active selection line for keyboard & touch users,
  // and position the right-side comment trigger whenever a text range is selected.
  useEffect(() => {
    if (!editor || readOnly) {
      setSelectionCommentTrigger(null);
      return;
    }
    const syncCursorGutter = () => {
      if (!articleWrapRef.current) return;
      try {
        const { from, to } = editor.state.selection;
        const wrapRect = articleWrapRef.current.getBoundingClientRect();

        if (!drawEnabled && to > from) {
          const quote = editor.state.doc.textBetween(from, to, ' ').trim();
          if (quote.length > 0) {
            const coords = editor.view.coordsAtPos(from);
            const selTop = Math.max(0, Math.round(coords.top - wrapRect.top - 2));
            setSelectionCommentTrigger({
              from,
              to,
              quote: quote.slice(0, 180),
              scope: 'selection',
              top: selTop,
            });
          } else {
            setSelectionCommentTrigger(null);
          }
        } else {
          setSelectionCommentTrigger(null);
        }

        if (gutterOpen) return;
        const domAt = editor.view.domAtPos(from);
        let node: globalThis.Node | null = domAt.node;
        const proseRoot = articleWrapRef.current.querySelector('.ProseMirror');
        if (!proseRoot) return;
        while (node && node.parentNode !== proseRoot) {
          node = node.parentNode;
        }
        if (node instanceof HTMLElement) {
          const rect = node.getBoundingClientRect();
          const top = rect.top - wrapRect.top + Math.min(rect.height / 2, 16) - 13;
          setGutterTop(Math.max(0, Math.round(top)));
          setGutterBlockPos(from);
        }
      } catch {
        // ignore transient selection positions
      }
    };
    editor.on('selectionUpdate', syncCursorGutter);
    return () => {
      editor.off('selectionUpdate', syncCursorGutter);
    };
  }, [drawEnabled, editor, gutterOpen, readOnly]);

  const focusGutterTarget = useCallback(() => {
    if (!editor) return;
    if (gutterBlockPos !== null) {
      const clamped = Math.max(1, Math.min(gutterBlockPos, editor.state.doc.content.size));
      editor.chain().focus().setTextSelection(clamped).run();
    } else {
      editor.chain().focus().run();
    }
  }, [editor, gutterBlockPos]);

  const runGutterAction = useCallback(
    (action: () => void) => {
      focusGutterTarget();
      action();
      setGutterOpen(false);
      setGutterPrompt(null);
      setGutterError(null);
    },
    [focusGutterTarget],
  );

  const handleInsertPromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    const raw = gutterInput.trim();
    if (!raw) return;

    if (gutterPrompt === 'gist') {
      const parsed = parseGistUrl(raw);
      if (!parsed) {
        setGutterError('Enter a valid https://gist.github.com/user/gist-id URL.');
        return;
      }
      focusGutterTarget();
      editor.chain().focus().insertGitHubGist(parsed.canonicalUrl).run();
    } else if (gutterPrompt === 'image') {
      const safe = isSafeImageUrl(raw);
      if (!safe) {
        setGutterError('Enter a valid https:// image URL.');
        return;
      }
      focusGutterTarget();
      editor.chain().focus().setImage({ src: safe }).run();
    }

    setGutterInput('');
    setGutterError(null);
    setGutterPrompt(null);
    setGutterOpen(false);
  };

  const activeFilename = displayFilename || 'README.md';

  const handleDownloadMarkdown = () => {
    const md = editor ? editor.getMarkdown() : session.getCode();
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFilename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleApplyLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    const trimmed = linkDraft.trim();
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
    } else {
      const safe = isSafeImageUrl(trimmed);
      if (safe) {
        editor.chain().focus().extendMarkRange('link').setLink({ href: safe }).run();
      }
    }
    setLinkPromptOpen(false);
    setLinkDraft('');
  };

  const rightCommentTrigger = selectionCommentTrigger ?? hoverCommentTrigger;

  return (
    <div className="flex flex-1 min-h-0 flex-col bg-[var(--bg-canvas-default)]">
      {/* Minimalist Document Header (40px — aligns with right pane UnderlineNav, zero formatting toolbar clutter) */}
      <div className="flex h-[40px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 text-[12px] text-[var(--fg-muted)]">
        <div className="flex items-center gap-2 min-w-0">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={outlineVisible || outlineItems.length > 0 ? 'toggle' : 'ghost'}
                size="sm"
                aria-pressed={outlineVisible}
                onClick={handleToggleOutline}
                aria-label={outlineVisible ? 'Hide document outline' : 'Show document outline'}
                className="h-[24px] px-1.5 gap-1 text-[11.5px] shrink-0"
              >
                <ListTree className="h-3.5 w-3.5" aria-hidden="true" />
                {!outlineVisible && outlineItems.length > 0 && (
                  <span className="font-mono text-[10.5px] tabular-nums">{outlineItems.length}</span>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {outlineVisible
                ? t('editor.outlineHide')
                : outlineItems.length > 0
                  ? `${t('editor.outlineShow')} (${outlineItems.length})`
                  : t('editor.outlineShow')}
            </TooltipContent>
          </Tooltip>
          <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent-fg)]" aria-hidden="true" />
          <span className="font-mono font-semibold text-[var(--fg-default)] truncate" title={activeFilename}>
            {activeFilename}
          </span>
          <span className="text-[var(--fg-subtle)]" aria-hidden="true">
            ·
          </span>
          <span className="tabular-nums whitespace-nowrap">{t('editor.words', { count: wordCount })}</span>
          {readOnly && (
            <Badge variant="attention" className="ml-0.5">
              {t('editor.readOnly')}
            </Badge>
          )}
          {drawings.length > 0 && !drawEnabled && (
            <Badge variant="done" className="hidden sm:inline-flex tabular-nums">
              {drawings.length}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* WYSIWYG / Raw Source Switch */}
          <div
            className="inline-flex h-[24px] items-center rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] p-0.5 text-[11px]"
            role="group"
            aria-label="Markdown editor mode"
          >
            <button
              type="button"
              aria-pressed="true"
              className="rounded-[4px] bg-[var(--accent-subtle)] px-2 py-0.5 font-semibold text-[var(--accent-fg)] cursor-default"
            >
              {t('editor.doc')}
            </button>
            <button
              type="button"
              aria-pressed="false"
              onClick={handleSwitchToSource}
              className="rounded-[4px] px-2 py-0.5 font-medium text-[var(--fg-muted)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
            >
              {t('editor.source')}
            </button>
          </div>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={commentsVisible || openCommentsCount > 0 ? 'toggle' : 'ghost'}
                size="sm"
                aria-pressed={commentsVisible}
                onClick={handleToggleComments}
                aria-label={commentsVisible ? t('comments.hide') : t('comments.show')}
                className="h-[24px] px-2 text-[11.5px] gap-1"
              >
                <MessageSquare className="h-3 w-3" aria-hidden="true" />
                {openCommentsCount > 0 && (
                  <span className="font-mono text-[10.5px] tabular-nums">{openCommentsCount}</span>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {commentsVisible
                ? t('comments.hide')
                : openCommentsCount > 0
                  ? t('comments.showWithCount', { count: openCommentsCount })
                  : t('comments.show')}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="toggle"
                size="sm"
                aria-pressed={drawEnabled}
                onClick={() => {
                  setDrawEnabled((prev) => {
                    const next = !prev;
                    if (next) setDrawVisible(true);
                    return next;
                  });
                }}
                aria-label={t('editor.drawTooltip')}
                className="h-[24px] px-2 text-[11.5px]"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {drawEnabled ? t('editor.drawing') : t('editor.draw')}
                </span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('editor.drawTooltip')}</TooltipContent>
          </Tooltip>

          {!readOnly && editor && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={!canUndo}
                    onClick={() => editor.chain().focus().undo().run()}
                    aria-label={t('editor.undo')}
                    className="h-[24px] w-[24px]"
                  >
                    <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('editor.undo')}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={!canRedo}
                    onClick={() => editor.chain().focus().redo().run()}
                    aria-label={t('editor.redo')}
                    className="h-[24px] w-[24px]"
                  >
                    <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('editor.redo')}</TooltipContent>
              </Tooltip>
            </>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={showDocLineNumbers ? 'toggle' : 'ghost'}
                size="icon"
                aria-pressed={showDocLineNumbers}
                onClick={() => {
                  setShowDocLineNumbers((prev) => {
                    const next = !prev;
                    try {
                      localStorage.setItem('coding-pages:md-doc-line-numbers', next ? '1' : '0');
                    } catch {
                      // ignore storage errors
                    }
                    return next;
                  });
                }}
                aria-label={
                  showDocLineNumbers ? t('editor.lineNumbersHide') : t('editor.lineNumbersShow')
                }
                className="h-[24px] w-[24px]"
              >
                <Hash className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {showDocLineNumbers ? t('editor.lineNumbersHide') : t('editor.lineNumbersShow')}
            </TooltipContent>
          </Tooltip>

          {onToggleWrap && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="toggle"
                  size="icon"
                  aria-pressed={lineWrap}
                  onClick={onToggleWrap}
                  aria-label={
                    lineWrap ? t('editor.softWrapOnTooltip') : t('editor.softWrapOffTooltip')
                  }
                  className="h-[24px] w-[24px]"
                >
                  <WrapText className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {lineWrap ? t('editor.softWrapOnTooltip') : t('editor.softWrapOffTooltip')}
              </TooltipContent>
            </Tooltip>
          )}

          {!readOnly && onUploadFile && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onUploadFile}
                  aria-label={t('editor.upload')}
                  className="h-[24px] w-[24px]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('editor.upload')}</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleDownloadMarkdown}
                aria-label={t('editor.download', { filename: activeFilename })}
                className="h-[24px] w-[24px]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('editor.download', { filename: activeFilename })}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void handleCopy()}
                aria-label={t('editor.copyMarkdown')}
                className="h-[24px] w-[24px]"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[var(--success-fg)]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {copied ? t('editor.copiedMarkdown') : t('editor.copyMarkdown')}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      <DrawingToolbar
        session={session}
        strokesCount={drawings.length}
        active={drawEnabled && !readOnly}
        whiteboard={whiteboardMode}
        readOnly={readOnly}
        toolState={drawingToolState}
        onToggleWhiteboard={() => setWhiteboardMode((v) => !v)}
        onExitDrawMode={() => {
          setDrawEnabled(false);
          setWhiteboardMode(false);
        }}
      />

      {/* Medium-Style Centered Reading & Writing Canvas + Calm Collapsible Outline Sidebar */}
      <div ref={bodyRowRef} className="relative flex flex-1 min-h-0 overflow-hidden">
        <MarkdownOutlineSidebar
          items={outlineItems}
          activeIndex={activeHeadingIndex}
          visible={outlineVisible}
          isCompact={isCompactOutline}
          onSelectItem={handleJumpToOutlineItem}
          onCollapse={() => setOutlinePref('closed')}
          onExpand={() => setOutlinePref('open')}
        />
        <div
          ref={canvasWrapperRef}
          data-line-wrap={lineWrap ? 'on' : 'off'}
          className="relative flex-1 min-h-0 overflow-hidden"
        >
        <div
          ref={scrollContainerRef}
          onMouseMove={handleCanvasMouseMove}
          onMouseLeave={() => {
            if (!gutterOpen) setGutterTop(null);
            setHoverCommentTrigger(null);
          }}
          className="h-full overflow-y-auto overflow-x-hidden px-4 sm:px-8 py-6 sm:py-9"
        >
          <div
            ref={articleWrapRef}
            data-doc-line-numbers={showDocLineNumbers ? 'on' : 'off'}
            className={`relative mx-auto max-w-[740px] pr-10 sm:pr-11 transition-[padding] duration-150 ${
              showDocLineNumbers ? 'pl-14 sm:pl-16' : 'pl-9 sm:pl-11'
            }`}
          >
            {/* Right-margin Hover & Selection Comment Trigger (Google Docs / Notion style) */}
            {!readOnly && !drawEnabled && editor && rightCommentTrigger && (
              <div
                style={{ top: `${rightCommentTrigger.top}px` }}
                className="absolute right-0 z-30 transition-[top] duration-100"
              >
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        // Preserve ProseMirror text selection when clicking the right-margin trigger
                        e.preventDefault();
                      }}
                      onClick={() =>
                        handleStartPendingComment({
                          from: rightCommentTrigger.from,
                          to: rightCommentTrigger.to,
                          quote: rightCommentTrigger.quote,
                          scope: rightCommentTrigger.scope,
                        })
                      }
                      aria-label={
                        rightCommentTrigger.scope === 'selection'
                          ? t('comments.addOnSelectionTooltip')
                          : t('comments.addOnBlockTooltip')
                      }
                      className={`inline-flex h-[26px] w-[26px] items-center justify-center rounded-full border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                        rightCommentTrigger.scope === 'selection'
                          ? 'border-[var(--attention-fg)] bg-[var(--attention-subtle)] text-[var(--attention-fg)] shadow-xs scale-105'
                          : 'border-[var(--border-default)] bg-[var(--bg-canvas-default)] text-[var(--fg-muted)] hover:border-[var(--attention-fg)] hover:bg-[var(--attention-subtle)] hover:text-[var(--attention-fg)]'
                      }`}
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="left">
                    {rightCommentTrigger.scope === 'selection'
                      ? t('comments.addOnSelectionTooltip')
                      : t('comments.addOnBlockTooltip')}
                  </TooltipContent>
                </Tooltip>
              </div>
            )}
            {/* Medium-style Hover Left-Gutter `+` Button & Compact Floating Insert Toolbar */}
            {!readOnly && !drawEnabled && editor && gutterTop !== null && (
              <div
                ref={gutterMenuRef}
                style={{ top: `${gutterTop}px` }}
                className="absolute left-0 z-30 flex items-center gap-1.5 transition-[top] duration-100"
              >
                <button
                  type="button"
                  aria-label={gutterOpen ? 'Close insert menu' : 'Insert block or GitHub Gist'}
                  aria-expanded={gutterOpen}
                  onClick={() => {
                    setGutterOpen((v) => !v);
                    setGutterPrompt(null);
                    setGutterError(null);
                  }}
                  className={`inline-flex h-[26px] w-[26px] items-center justify-center rounded-full border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                    gutterOpen
                      ? 'border-[var(--accent-emphasis)] bg-[var(--accent-subtle)] text-[var(--accent-fg)] rotate-45'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas-default)] text-[var(--fg-muted)] hover:border-[var(--fg-subtle)] hover:text-[var(--fg-default)]'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                {gutterOpen && (
                  <div
                    role="toolbar"
                    aria-label="Insert block"
                    className="flex flex-wrap items-center gap-0.5 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-overlay)] px-1.5 py-1 shadow-[var(--shadow-overlay)] max-w-[min(92vw,520px)]"
                  >
                    {gutterPrompt ? (
                      <form
                        onSubmit={handleInsertPromptSubmit}
                        className="flex flex-wrap items-center gap-1.5 px-1 py-0.5"
                      >
                        <Input
                          value={gutterInput}
                          onChange={(e) => {
                            setGutterInput(e.target.value);
                            setGutterError(null);
                          }}
                          autoFocus
                          placeholder={
                            gutterPrompt === 'gist'
                              ? 'https://gist.github.com/user/gist-id'
                              : 'https://example.com/image.png'
                          }
                          aria-label={
                            gutterPrompt === 'gist' ? 'GitHub Gist URL' : 'Image URL'
                          }
                          className="h-[26px] w-[230px] sm:w-[270px] font-mono text-[11.5px]"
                        />
                        <Button type="submit" variant="accent" size="sm" className="h-[26px] px-2.5 text-[11.5px]">
                          Embed
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setGutterPrompt(null);
                            setGutterError(null);
                          }}
                          aria-label="Cancel"
                          className="h-[24px] w-[24px]"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        {gutterError && (
                          <span className="w-full text-[11px] text-[var(--danger-fg)]">
                            {gutterError}
                          </span>
                        )}
                      </form>
                    ) : (
                      <>
                        <GutterIconButton
                          label="Heading 1"
                          onClick={() =>
                            runGutterAction(() =>
                              editor.chain().focus().toggleHeading({ level: 1 }).run(),
                            )
                          }
                        >
                          <Heading1 className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label="Heading 2"
                          onClick={() =>
                            runGutterAction(() =>
                              editor.chain().focus().toggleHeading({ level: 2 }).run(),
                            )
                          }
                        >
                          <Heading2 className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label="Heading 3"
                          onClick={() =>
                            runGutterAction(() =>
                              editor.chain().focus().toggleHeading({ level: 3 }).run(),
                            )
                          }
                        >
                          <Heading3 className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <span className="mx-0.5 h-4 w-px bg-[var(--border-muted)]" />
                        <GutterIconButton
                          label="Bullet list"
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().toggleBulletList().run())
                          }
                        >
                          <List className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label="Numbered list"
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().toggleOrderedList().run())
                          }
                        >
                          <ListOrdered className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label="Checklist"
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().toggleTaskList().run())
                          }
                        >
                          <CheckSquare className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <span className="mx-0.5 h-4 w-px bg-[var(--border-muted)]" />
                        <GutterIconButton
                          label="Code block"
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().toggleCodeBlock().run())
                          }
                        >
                          <Code2 className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label="Blockquote"
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().toggleBlockquote().run())
                          }
                        >
                          <Quote className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label="Divider"
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().setHorizontalRule().run())
                          }
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <span className="mx-0.5 h-4 w-px bg-[var(--border-muted)]" />
                        <GutterIconButton
                          label="Image URL"
                          onClick={() => {
                            setGutterPrompt('image');
                            setGutterInput('');
                            setGutterError(null);
                          }}
                        >
                          <ImageIcon className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <button
                          type="button"
                          onClick={() => {
                            setGutterPrompt('gist');
                            setGutterInput('');
                            setGutterError(null);
                          }}
                          className="inline-flex h-[26px] items-center gap-1 rounded-[5px] px-2 text-[11.5px] font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-subtle)] cursor-pointer transition-colors"
                          title="Embed GitHub Gist"
                        >
                          <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Gist</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Medium-style Floating Bubble Menu (only appears when text is selected) */}
            {editor && !readOnly && (
              <BubbleMenu
                editor={editor}
                className="flex items-center gap-0.5 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-overlay)] px-1.5 py-1 shadow-[var(--shadow-overlay)]"
              >
                {linkPromptOpen ? (
                  <form onSubmit={handleApplyLink} className="flex items-center gap-1 px-0.5">
                    <Input
                      value={linkDraft}
                      onChange={(e) => setLinkDraft(e.target.value)}
                      placeholder="https://…"
                      aria-label={t('format.link')}
                      autoFocus
                      className="h-[24px] w-[190px] font-mono text-[11.5px]"
                    />
                    <Button type="submit" variant="accent" size="sm" className="h-[24px] px-2 text-[11px]">
                      {t('format.set')}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setLinkPromptOpen(false)}
                      className="h-[22px] w-[22px]"
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </form>
                ) : (
                  <>
                    <BubbleIconButton
                      active={editor.isActive('bold')}
                      label={t('format.bold')}
                      onClick={() => editor.chain().focus().toggleBold().run()}
                    >
                      <Bold className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('italic')}
                      label={t('format.italic')}
                      onClick={() => editor.chain().focus().toggleItalic().run()}
                    >
                      <Italic className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('strike')}
                      label={t('format.strike')}
                      onClick={() => editor.chain().focus().toggleStrike().run()}
                    >
                      <Strikethrough className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('code')}
                      label={t('format.code')}
                      onClick={() => editor.chain().focus().toggleCode().run()}
                    >
                      <Code className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <span className="mx-0.5 h-4 w-px bg-[var(--border-muted)]" />
                    <BubbleIconButton
                      active={editor.isActive('heading', { level: 2 })}
                      label={t('format.heading2')}
                      onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                    >
                      <Heading2 className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('heading', { level: 3 })}
                      label={t('format.heading3')}
                      onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
                    >
                      <Heading3 className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('blockquote')}
                      label={t('format.quote')}
                      onClick={() => editor.chain().focus().toggleBlockquote().run()}
                    >
                      <Quote className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('link')}
                      label={t('format.link')}
                      onClick={() => {
                        setLinkDraft(String(editor.getAttributes('link').href || ''));
                        setLinkPromptOpen(true);
                      }}
                    >
                      <LinkIcon className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <span className="mx-0.5 h-4 w-px bg-[var(--border-muted)]" />
                    <button
                      type="button"
                      title={t('comments.addOnSelectionTooltip')}
                      aria-label={t('comments.addOnSelectionTooltip')}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        const { from, to } = editor.state.selection;
                        if (to <= from) return;
                        const quote = editor.state.doc.textBetween(from, to, ' ').trim();
                        if (!quote) return;
                        handleStartPendingComment({
                          from,
                          to,
                          quote: quote.slice(0, 180),
                          scope: 'selection',
                        });
                      }}
                      className="inline-flex h-[26px] items-center gap-1 rounded-[5px] px-2 text-[11.5px] font-medium text-[var(--fg-default)] hover:bg-[var(--attention-subtle)] hover:text-[var(--attention-fg)] cursor-pointer transition-colors"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('comments.addOnSelection')}</span>
                    </button>
                  </>
                )}
              </BubbleMenu>
            )}

            <div data-vim-mode={localVimMode} onClick={handleDocumentClick}>
              <EditorContent editor={editor} />
            </div>
          </div>
        </div>

        {/* Collaborative Draw Over Doc / Whiteboard SVG layer */}
        <DrawingOverlay
          session={session}
          strokes={drawings}
          active={drawEnabled && !readOnly}
          visible={drawVisible || drawEnabled}
          whiteboard={whiteboardMode}
          readOnly={readOnly}
          userName={userName}
          userColor={userColor}
          scrollOffset={scrollPos}
          contentMetrics={contentMetrics}
          toolState={drawingToolState}
          onScrollCanvas={(dx, dy) => {
            scrollContainerRef.current?.scrollBy({ left: dx, top: dy });
          }}
          onToggleWhiteboard={() => setWhiteboardMode((v) => !v)}
          onExitDrawMode={() => {
            setDrawEnabled(false);
            setWhiteboardMode(false);
          }}
        />
        </div>

        <MarkdownCommentsSidebar
          threads={comments}
          activeCommentId={activeCommentId}
          pendingTarget={pendingCommentTarget}
          visible={commentsVisible || Boolean(pendingCommentTarget)}
          isCompact={isCompactComments}
          readOnly={readOnly}
          onSubmitPendingComment={handleSubmitPendingComment}
          onCancelPendingComment={handleCancelPendingComment}
          onSelectThread={handleSelectCommentThread}
          onReplyThread={handleReplyComment}
          onToggleResolveThread={handleToggleResolveComment}
          onDeleteThread={handleDeleteComment}
          onCollapse={() => {
            setPendingCommentTarget(null);
            setCommentsPref('closed');
          }}
        />
      </div>

      {/* Vim Ex / Search command bar (`:`, `/`, `?`) */}
      {vimEnabled && vimBarPrefix && (
        <form
          onSubmit={handleSubmitVimBar}
          className="flex h-[28px] shrink-0 items-center gap-1.5 border-t border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 font-mono text-[12px] text-[var(--fg-default)]"
        >
          <span className="font-semibold text-[var(--accent-fg)] select-none">{vimBarPrefix}</span>
          <input
            ref={vimBarInputRef}
            type="text"
            value={vimBarValue}
            onChange={(e) => setVimBarValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSubmitVimBar(e);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                handleCloseVimBar();
              } else if (e.key === 'Backspace' && vimBarValue === '') {
                e.preventDefault();
                handleCloseVimBar();
              }
            }}
            aria-label={vimBarPrefix === ':' ? 'Vim Ex command' : 'Vim search query'}
            placeholder={
              vimBarPrefix === ':'
                ? 'source | w | lang js | set novim | 12'
                : 'Search document…'
            }
            className="flex-1 bg-transparent text-[12px] text-[var(--fg-default)] placeholder:text-[var(--fg-subtle)] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleCloseVimBar}
            className="text-[11px] text-[var(--fg-subtle)] hover:text-[var(--fg-default)] cursor-pointer"
          >
            Esc
          </button>
        </form>
      )}
    </div>
  );
}

function GutterIconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-[5px] text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
    >
      {children}
    </button>
  );
}

function BubbleIconButton({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex h-[26px] w-[26px] items-center justify-center rounded-[5px] cursor-pointer transition-colors ${
        active
          ? 'bg-[var(--accent-subtle)] text-[var(--accent-fg)]'
          : 'text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)]'
      }`}
    >
      {children}
    </button>
  );
}
