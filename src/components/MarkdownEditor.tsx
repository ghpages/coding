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
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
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
import { HighlightedCodeBlock } from '@/components/markdown/CodeBlockNode';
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
import { copyText } from '@/lib/clipboard';
import { MARKDOWN_SYNC_ORIGIN, type CollabSession } from '@/lib/collab';
import { DEFAULT_CONTENT_METRICS, type DrawingContentMetrics } from '@/lib/drawing';
import { parseGistUrl } from '@/lib/githubGist';
import { mapDocPosToMarkdownOffset } from '@/lib/markdownCursorMap';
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
  const { copied, trigger: handleCopy } = useCopyFeedback(onCopyCode);
  const [wordCount, setWordCount] = useState(0);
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

  // Keep scroll offset & centered article origin synchronized for cross-viewport drawing alignment
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const handleScroll = () => {
      setScrollPos({ left: el.scrollLeft, top: el.scrollTop });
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
        const top = rect.top - wrapRect.top + Math.min(rect.height / 2, 16) - 13;
        setGutterTop(Math.max(0, Math.round(top)));
        try {
          const pos = editor.view.posAtDOM(bestEl, 0);
          setGutterBlockPos(pos);
        } catch {
          setGutterBlockPos(null);
        }
      }
    },
    [drawEnabled, editor, gutterOpen, readOnly],
  );

  // Also keep `+` positioned at active selection line for keyboard & touch users
  useEffect(() => {
    if (!editor || readOnly) return;
    const syncCursorGutter = () => {
      if (!articleWrapRef.current || gutterOpen) return;
      try {
        const { from } = editor.state.selection;
        const domAt = editor.view.domAtPos(from);
        let node: globalThis.Node | null = domAt.node;
        const proseRoot = articleWrapRef.current.querySelector('.ProseMirror');
        if (!proseRoot) return;
        while (node && node.parentNode !== proseRoot) {
          node = node.parentNode;
        }
        if (node instanceof HTMLElement) {
          const wrapRect = articleWrapRef.current.getBoundingClientRect();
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
  }, [editor, gutterOpen, readOnly]);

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

  return (
    <div className="flex flex-1 min-h-0 flex-col bg-[var(--bg-canvas-default)]">
      {/* Minimalist Document Header (40px — aligns with right pane UnderlineNav, zero formatting toolbar clutter) */}
      <div className="flex h-[40px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 text-[12px] text-[var(--fg-muted)]">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent-fg)]" aria-hidden="true" />
          <span className="font-mono font-semibold text-[var(--fg-default)] truncate" title={activeFilename}>
            {activeFilename}
          </span>
          <span className="text-[var(--fg-subtle)]" aria-hidden="true">
            ·
          </span>
          <span className="tabular-nums whitespace-nowrap">{wordCount} words</span>
          {readOnly && (
            <Badge variant="attention" className="ml-0.5">
              View-only
            </Badge>
          )}
          {drawings.length > 0 && !drawEnabled && (
            <Badge variant="done" className="hidden sm:inline-flex tabular-nums">
              {drawings.length} sketch{drawings.length === 1 ? '' : 'es'}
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
              Doc
            </button>
            <button
              type="button"
              aria-pressed="false"
              onClick={handleSwitchToSource}
              className="rounded-[4px] px-2 py-0.5 font-medium text-[var(--fg-muted)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
            >
              Source
            </button>
          </div>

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
                aria-label="Toggle Draw Over Document"
                className="h-[24px] px-2 text-[11.5px]"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                <span className="hidden sm:inline">{drawEnabled ? 'Drawing' : 'Draw'}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Draw over Markdown or toggle Whiteboard</TooltipContent>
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
                    aria-label="Undo"
                    className="h-[24px] w-[24px]"
                  >
                    <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Undo (Ctrl/⌘+Z)</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={!canRedo}
                    onClick={() => editor.chain().focus().redo().run()}
                    aria-label="Redo"
                    className="h-[24px] w-[24px]"
                  >
                    <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Redo (Ctrl/⌘+Shift+Z)</TooltipContent>
              </Tooltip>
            </>
          )}

          {onToggleWrap && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="toggle"
                  size="icon"
                  aria-pressed={lineWrap}
                  onClick={onToggleWrap}
                  aria-label={lineWrap ? 'Disable soft wrap in code blocks' : 'Enable soft wrap in code blocks'}
                  className="h-[24px] w-[24px]"
                >
                  <WrapText className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Soft wrap: {lineWrap ? 'On' : 'Off'} (Alt+Z · :set wrap!)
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
                  aria-label="Upload file to edit"
                  className="h-[24px] w-[24px]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Upload local file to edit (or drag &amp; drop)</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleDownloadMarkdown}
                aria-label={`Download ${activeFilename}`}
                className="h-[24px] w-[24px]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Download {activeFilename}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void handleCopy()}
                aria-label="Copy Markdown"
                className="h-[24px] w-[24px]"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[var(--success-fg)]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{copied ? 'Copied Markdown' : 'Copy Markdown'}</TooltipContent>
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

      {/* Medium-Style Centered Reading & Writing Canvas */}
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
          }}
          className="h-full overflow-y-auto overflow-x-hidden px-4 sm:px-8 py-6 sm:py-9"
        >
          <div ref={articleWrapRef} className="relative mx-auto max-w-[740px] pl-9 sm:pl-11 pr-2">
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
                      aria-label="Link URL"
                      autoFocus
                      className="h-[24px] w-[190px] font-mono text-[11.5px]"
                    />
                    <Button type="submit" variant="accent" size="sm" className="h-[24px] px-2 text-[11px]">
                      Set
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
                      label="Bold"
                      onClick={() => editor.chain().focus().toggleBold().run()}
                    >
                      <Bold className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('italic')}
                      label="Italic"
                      onClick={() => editor.chain().focus().toggleItalic().run()}
                    >
                      <Italic className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('strike')}
                      label="Strikethrough"
                      onClick={() => editor.chain().focus().toggleStrike().run()}
                    >
                      <Strikethrough className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('code')}
                      label="Inline code"
                      onClick={() => editor.chain().focus().toggleCode().run()}
                    >
                      <Code className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <span className="mx-0.5 h-4 w-px bg-[var(--border-muted)]" />
                    <BubbleIconButton
                      active={editor.isActive('heading', { level: 2 })}
                      label="Heading 2"
                      onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                    >
                      <Heading2 className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('heading', { level: 3 })}
                      label="Heading 3"
                      onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
                    >
                      <Heading3 className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('blockquote')}
                      label="Quote"
                      onClick={() => editor.chain().focus().toggleBlockquote().run()}
                    >
                      <Quote className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                    <BubbleIconButton
                      active={editor.isActive('link')}
                      label="Link"
                      onClick={() => {
                        setLinkDraft(String(editor.getAttributes('link').href || ''));
                        setLinkPromptOpen(true);
                      }}
                    >
                      <LinkIcon className="h-3.5 w-3.5" />
                    </BubbleIconButton>
                  </>
                )}
              </BubbleMenu>
            )}

            <div data-vim-mode={localVimMode}>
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
