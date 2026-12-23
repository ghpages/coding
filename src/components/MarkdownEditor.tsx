import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Collaboration, { isChangeOrigin } from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import Image from '@tiptap/extension-image';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import * as Y from 'yjs';
import {
  Bold,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Code,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileText,
  GitBranch,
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
import { CursorNavigationPill } from '@/components/CursorNavigationPill';
import {
  MarkdownCommentsSidebar,
  MarkdownMarginComments,
} from '@/components/MarkdownCommentsSidebar';
import {
  MarkdownOutlineSidebar,
  type OutlineViewportRange,
} from '@/components/MarkdownOutlineSidebar';
import { HighlightedCodeBlock } from '@/components/markdown/CodeBlockNode';
import { CommentMark, removeCommentMarkById } from '@/components/markdown/CommentMark';
import { GitHubGistNode } from '@/components/markdown/GistNode';
import {
  HEADING_SECTION_PLUGIN_KEY,
  HeadingSectionExtension,
  type FallbackCommentHighlight,
} from '@/components/markdown/HeadingSectionExtension';
import {
  SPLIT_CURSOR_MIRROR_PLUGIN_KEY,
  SourceCursorMirrorExtension,
  SplitCursorMirrorExtension,
} from '@/components/markdown/SourceCursorMirrorExtension';
import {
  AuthorAttributionPopover,
  AuthorBarsIcon,
} from '@/components/AuthorAttributionPopover';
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
import {
  computeYMarkdownBlockAttributions,
  formatAuthorAttributionTooltip,
  resolveAuthorBarsVisible,
  type AuthorBarsPref,
  type LineAuthorAttribution,
} from '@/lib/authorAttribution';
import { copyText } from '@/lib/clipboard';
import { MARKDOWN_SYNC_ORIGIN, type CollabSession } from '@/lib/collab';
import {
  appendCommentReply,
  clampCommentRange,
  createCommentThread,
  findNormalizedQuoteSpans,
  toggleResolveThread,
  type CommentThread,
  type CommentsSidebarPref,
  type PendingCommentTarget,
} from '@/lib/comments';
import { randomId } from '@/lib/crypto';
import {
  DEFAULT_CONTENT_METRICS,
  extractPeerDrawingPoint,
  mapDocYToLocalY,
  type DrawingContentMetrics,
} from '@/lib/drawing';
import { parseGistUrl } from '@/lib/githubGist';
import {
  mapDocPosToMarkdownOffset,
  mapMarkdownOffsetToDocPos,
  type MarkdownSplitCursorSync,
  type MarkdownViewSyncState,
} from '@/lib/markdownCursorMap';
import {
  allocateUniqueHeadingSlug,
  buildSectionLinkUrl,
  cleanHeadingText,
  computeHeadingSections,
  computeHiddenBlockIndices,
  deriveMarkdownFilenameFromOutline,
  findAncestorSectionsToExpand,
  parseSectionSlugFromHash,
  shouldShowOutlineSidebar,
  type MarkdownOutlineItem,
  type OutlineSidebarPref,
} from '@/lib/markdownOutline';
import { getCursorLineCol, type MarkdownVimCallbacks } from '@/lib/markdownVim';
import {
  computeProseMirrorSubstituteEdits,
  executeExCommandLine,
  loadVimHistory,
  navigateVimHistory,
  pushVimHistory,
  saveVimHistory,
  type VimHistoryNavigationState,
} from '@/lib/vimExCommands';
import type {
  CursorPosition,
  DrawingStroke,
  EditorSettings,
  Language,
  PeerUser,
  VimMode,
} from '@/types';

interface MarkdownEditorProps {
  session: CollabSession;
  drawings: DrawingStroke[];
  userName: string;
  userColor: string;
  readOnly?: boolean;
  isHost?: boolean;
  peerCount?: number;
  hidden?: boolean;
  markdownViewMode?: 'doc' | 'split' | 'source';
  vimEnabled: boolean;
  lineWrap?: boolean;
  authorBarsPref?: AuthorBarsPref;
  syncFromSource?: MarkdownViewSyncState | null;
  splitCursorSync?: MarkdownSplitCursorSync | null;
  onSplitCursorSync?: (anchorOffset: number, headOffset: number) => void;
  displayFilename?: string | null;
  followingPeerId?: number | null;
  followedPeer?: PeerUser | null;
  jumpToSelfSeq?: number;
  onStopFollowing?: () => void;
  onJumpToMyCursor?: () => void;
  onCopyCode: () => Promise<boolean>;
  onToggleWrap?: () => void;
  onToggleAuthorBars?: (currentlyVisible: boolean) => void;
  onUploadFile?: () => void;
  onSwitchToDoc?: () => void;
  onSwitchToSplit?: () => void;
  onSwitchToSource: (sync?: MarkdownViewSyncState) => void;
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

function applyMinimalYTextDiff(yText: Y.Text, existing: string, next: string): void {
  if (existing === next) return;
  const minLen = Math.min(existing.length, next.length);
  let prefix = 0;
  while (prefix < minLen && existing.charCodeAt(prefix) === next.charCodeAt(prefix)) {
    prefix += 1;
  }
  let suffix = 0;
  const maxSuffix = minLen - prefix;
  while (
    suffix < maxSuffix &&
    existing.charCodeAt(existing.length - 1 - suffix) === next.charCodeAt(next.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  const deleteCount = existing.length - prefix - suffix;
  const insertText = next.slice(prefix, next.length - suffix);
  if (deleteCount > 0) {
    yText.delete(prefix, deleteCount);
  }
  if (insertText.length > 0) {
    yText.insert(prefix, insertText);
  }
}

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
    forEach: (
      fn: (
        node: { type: { name: string }; attrs?: Record<string, unknown>; textContent: string },
        offset: number,
        index: number,
      ) => void,
    ) => void;
  },
): MarkdownOutlineItem[] {
  const items: MarkdownOutlineItem[] = [];
  const slugCounts = new Map<string, number>();
  doc.forEach((node, offset, blockIndex) => {
    if (node.type.name === 'heading') {
      const text = cleanHeadingText(node.textContent);
      if (!text) return;
      const rawLevel = Number(node.attrs?.level ?? 1);
      const level = Math.min(6, Math.max(1, rawLevel)) as 1 | 2 | 3 | 4 | 5 | 6;
      const headingIndex = items.length;
      const slug = allocateUniqueHeadingSlug(text, slugCounts, headingIndex);
      items.push({
        id: `md-h-${headingIndex}-${offset}`,
        level,
        text,
        slug,
        headingIndex,
        blockIndex,
        pos: offset,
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
      a[i].slug !== b[i].slug ||
      a[i].blockIndex !== b[i].blockIndex ||
      a[i].pos !== b[i].pos
    ) {
      return false;
    }
  }
  return true;
}

function collectCommentMarkIds(doc: ProseMirrorNode): Set<string> {
  const ids = new Set<string>();
  doc.descendants((node) => {
    if (!node.isText || node.marks.length === 0) return;
    for (const mark of node.marks) {
      if (mark.type.name === 'comment' && typeof mark.attrs.commentId === 'string') {
        ids.add(mark.attrs.commentId);
      }
    }
  });
  return ids;
}

/**
 * Resolves a ProseMirror document range for an open comment thread that has no inline
 * `<mark>` in the document (for example, comments anchored inside a `codeBlock` where
 * ProseMirror schema sets `marks: ""`, or threads restored after raw-Markdown edits).
 */
function resolveCommentFallbackRange(
  doc: ProseMirrorNode,
  thread: CommentThread,
): { from: number; to: number } | null {
  const docSize = doc.content.size;
  if (docSize < 2) return null;
  const preferred = thread.anchorFrom ?? 1;

  const findBestQuoteMatch = (needle: string): { from: number; to: number } | null => {
    if (!needle) return null;
    let best: { from: number; to: number } | null = null;
    let bestDist = Infinity;
    doc.descendants((node, pos) => {
      if (!node.isTextblock) return;
      const text = node.textContent;
      if (!text) return;
      const spans = findNormalizedQuoteSpans(text, needle);
      for (const span of spans) {
        const from = pos + 1 + span.start;
        const to = pos + 1 + span.end;
        if (to <= from || to > docSize) continue;
        const dist = Math.abs(from - preferred);
        if (dist < bestDist) {
          bestDist = dist;
          best = { from, to };
        }
      }
    });
    return best;
  };

  if (thread.quote) {
    const exact = findBestQuoteMatch(thread.quote);
    if (exact) return exact;
    if (thread.quote.length > 24) {
      const prefix = findBestQuoteMatch(thread.quote.slice(0, 40).trim());
      if (prefix) return prefix;
    }
  }

  if (typeof thread.anchorFrom === 'number' && typeof thread.anchorTo === 'number') {
    const clamped = clampCommentRange(thread.anchorFrom, thread.anchorTo, docSize);
    if (clamped) {
      return { from: Math.max(1, clamped.from), to: Math.max(2, clamped.to) };
    }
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
  peerCount = 1,
  hidden = false,
  markdownViewMode = 'doc',
  vimEnabled,
  lineWrap = false,
  authorBarsPref = 'auto',
  syncFromSource = null,
  splitCursorSync = null,
  onSplitCursorSync,
  displayFilename,
  followingPeerId = null,
  followedPeer = null,
  jumpToSelfSeq = 0,
  onStopFollowing,
  onJumpToMyCursor,
  onCopyCode,
  onToggleWrap,
  onToggleAuthorBars,
  onUploadFile,
  onSwitchToDoc,
  onSwitchToSplit,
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
  const { locale, t } = useI18n();
  const { copied, trigger: handleCopy } = useCopyFeedback(onCopyCode);
  const [wordCount, setWordCount] = useState(0);
  const [ownCursorOutOfView, setOwnCursorOutOfView] = useState(false);
  const lastJumpToSelfSeqRef = useRef(jumpToSelfSeq);
  const [docRevision, setDocRevision] = useState(0);
  const [outlineItems, setOutlineItems] = useState<MarkdownOutlineItem[]>([]);
  const [outlinePref, setOutlinePref] = useState<OutlineSidebarPref>('auto');
  const [activeHeadingIndex, setActiveHeadingIndex] = useState(0);
  const [viewportRange, setViewportRange] = useState<OutlineViewportRange>({
    startRatio: 0,
    endRatio: 1,
  });
  const [visibleHeadingRange, setVisibleHeadingRange] = useState<{
    start: number;
    end: number;
  } | null>(null);
  const [collapsedHeadingSlugs, setCollapsedHeadingSlugs] = useState<Set<string>>(() => new Set());
  const [hoveredHeadingSlug, setHoveredHeadingSlug] = useState<string | null>(null);
  const [highlightHeadingSlug, setHighlightHeadingSlug] = useState<string | null>(null);
  const [copiedHeadingSlug, setCopiedHeadingSlug] = useState<string | null>(null);
  const [headingControls, setHeadingControls] = useState<
    Array<{
      slug: string;
      text: string;
      top: number;
      collapsed: boolean;
      childCount: number;
      hidden: boolean;
    }>
  >([]);
  const [blockAttributions, setBlockAttributions] = useState<Map<number, LineAuthorAttribution>>(
    () => new Map(),
  );
  const [distinctDocAuthors, setDistinctDocAuthors] = useState(0);
  const [authorBars, setAuthorBars] = useState<
    Array<{
      blockIndex: number;
      top: number;
      height: number;
      left: number;
      primaryColor: string;
      secondaryColor?: string;
      tooltip: string;
      attribution: LineAuthorAttribution;
    }>
  >([]);
  const [hoveredAuthorBar, setHoveredAuthorBar] = useState<{
    blockIndex: number;
    anchorY: number | null;
  } | null>(null);
  const [isCompactOutline, setIsCompactOutline] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 840 : false,
  );
  const [bodyRowWidth, setBodyRowWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1200,
  );
  const [comments, setComments] = useState<CommentThread[]>(() => session.getComments());
  const [commentsPref, setCommentsPref] = useState<CommentsSidebarPref>('auto');
  const [commentsDrawerOpen, setCommentsDrawerOpen] = useState(false);
  const [commentsDrawerFilter, setCommentsDrawerFilter] = useState<'open' | 'resolved'>('open');
  const [commentAnchorTops, setCommentAnchorTops] = useState<Map<string, number>>(() => new Map());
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
  const vimExHistoryRef = useRef<string[]>(loadVimHistory('coding-pages:vim-ex-history'));
  const vimSearchHistoryRef = useRef<string[]>(loadVimHistory('coding-pages:vim-search-history'));
  const vimHistoryNavRef = useRef<VimHistoryNavigationState>({ index: -1, draft: '' });
  const syncTimerRef = useRef<number | null>(null);
  const localSourceSyncTimerRef = useRef<number | null>(null);
  const lastSerializedMdRef = useRef<string>('');
  const applyingExternalRef = useRef(false);
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const splitModeRef = useRef(markdownViewMode === 'split');
  splitModeRef.current = markdownViewMode === 'split';
  const onSplitCursorSyncRef = useRef(onSplitCursorSync);
  onSplitCursorSyncRef.current = onSplitCursorSync;
  const applyingSplitCursorRef = useRef(false);
  const splitCursorEmitRafRef = useRef<number | null>(null);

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
        HeadingSectionExtension,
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
        SplitCursorMirrorExtension,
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
          if (
            splitModeRef.current &&
            onSplitCursorSyncRef.current &&
            ed.isFocused &&
            !applyingSplitCursorRef.current
          ) {
            if (splitCursorEmitRafRef.current !== null) {
              window.cancelAnimationFrame(splitCursorEmitRafRef.current);
            }
            splitCursorEmitRafRef.current = window.requestAnimationFrame(() => {
              splitCursorEmitRafRef.current = null;
              if (!ed.isDestroyed && ed.isFocused && splitModeRef.current) {
                onSplitCursorSyncRef.current?.(anchorIdx, headIdx);
              }
            });
          }
        } catch {
          // ignore transient awareness position errors
        }
      },
      onFocus: ({ editor: ed }) => {
        if (hiddenRef.current) return;
        try {
          const existingMirror = SPLIT_CURSOR_MIRROR_PLUGIN_KEY.getState(ed.state);
          if (existingMirror?.range) {
            ed.view.dispatch(
              ed.state.tr
                .setMeta(SPLIT_CURSOR_MIRROR_PLUGIN_KEY, null)
                .setMeta('addToHistory', false),
            );
          }
          if (splitModeRef.current && onSplitCursorSyncRef.current && !applyingSplitCursorRef.current) {
            const md = session.getCode();
            const anchorIdx = mapDocPosToMarkdownOffset(ed.state.doc, ed.state.selection.anchor, md);
            const headIdx = mapDocPosToMarkdownOffset(ed.state.doc, ed.state.selection.head, md);
            onSplitCursorSyncRef.current(anchorIdx, headIdx);
          }
        } catch {
          // ignore transient focus sync errors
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
        setDocRevision((v) => v + 1);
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
                applyMinimalYTextDiff(session.yText, existing, md);
                session.yMeta.set('mdAuthoritative', 'doc');
              }, MARKDOWN_SYNC_ORIGIN);
            }
            session.markMarkdownDocSynced();
            if (
              !ed.isDestroyed &&
              splitModeRef.current &&
              ed.isFocused &&
              onSplitCursorSyncRef.current &&
              !applyingSplitCursorRef.current
            ) {
              const latestMd = session.getCode();
              const anchorIdx = mapDocPosToMarkdownOffset(ed.state.doc, ed.state.selection.anchor, latestMd);
              const headIdx = mapDocPosToMarkdownOffset(ed.state.doc, ed.state.selection.head, latestMd);
              onSplitCursorSyncRef.current(anchorIdx, headIdx);
            }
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
    onOpenCommandBar: (prefix, initialValue) => {
      vimHistoryNavRef.current = { index: -1, draft: '' };
      setVimBarPrefix(prefix);
      setVimBarValue(initialValue ?? '');
      window.requestAnimationFrame(() => {
        const input = vimBarInputRef.current;
        if (input) {
          input.focus();
          const len = input.value.length;
          input.setSelectionRange(len, len);
        }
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
  const prevVimEnabledRef = useRef(vimEnabled);
  useEffect(() => {
    const view = editor && !editor.isDestroyed ? editor.view : null;
    const vimToggled = prevVimEnabledRef.current !== vimEnabled;
    prevVimEnabledRef.current = vimEnabled;
    vimController.syncEnabled(view, vimEnabled);
    const nextMode = vimController.getPublicMode();
    setLocalVimMode(nextMode);
    if (!hidden) {
      onVimModeChange(nextMode);
      if (editor && !editor.isDestroyed) {
        onCursorChange(getCursorLineCol(editor.state.doc, editor.state.selection.head));
        // If user clicked the Vim toggle button in the toolbar, return focus to the editor
        // so typing or Vim keys work immediately without an extra click.
        if (vimToggled && !readOnly && view) {
          const active = document.activeElement;
          if (!active || active === document.body || active.tagName === 'BUTTON') {
            try {
              view.dom.focus({ preventScroll: true });
            } catch {
              view.focus();
            }
          }
        }
      }
    } else {
      session.awareness.setLocalStateField('mdSourceCursor', null);
    }
    if (!vimEnabled) {
      setVimBarPrefix(null);
      setVimBarValue('');
    }
  }, [editor, hidden, onCursorChange, onVimModeChange, readOnly, session, vimController, vimEnabled]);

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

  // Flush any debounced Doc -> Source edit immediately and capture cursor + scroll progress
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
            applyMinimalYTextDiff(session.yText, existing, md);
            session.yMeta.set('mdAuthoritative', 'doc');
          }, MARKDOWN_SYNC_ORIGIN);
        }
        session.markMarkdownDocSynced();
      } catch {
        // ignore serialization edge cases mid-transaction
      }
    }

    let sync: MarkdownViewSyncState | undefined;
    if (editor && !editor.isDestroyed) {
      try {
        const md = session.getCode();
        const { anchor, head } = editor.state.selection;
        const anchorOffset = mapDocPosToMarkdownOffset(editor.state.doc, anchor, md);
        const headOffset = mapDocPosToMarkdownOffset(editor.state.doc, head, md);

        const container = scrollContainerRef.current;
        const maxScroll = container
          ? Math.max(0, container.scrollHeight - container.clientHeight)
          : 0;
        const scrollRatio =
          container && maxScroll > 0
            ? Math.max(0, Math.min(1, container.scrollTop / maxScroll))
            : 0;

        let cursorViewportRatio: number | null = null;
        let topOffset = Math.round(scrollRatio * md.length);

        if (container) {
          const containerRect = container.getBoundingClientRect();
          if (containerRect.height > 0) {
            try {
              const coords = editor.view.coordsAtPos(head);
              if (coords.bottom >= containerRect.top && coords.top <= containerRect.bottom) {
                cursorViewportRatio = Math.max(
                  0.04,
                  Math.min(0.92, (coords.top - containerRect.top) / containerRect.height),
                );
              }
            } catch {
              // ignore transient coords error
            }

            const proseRoot = articleWrapRef.current?.querySelector('.ProseMirror');
            if (proseRoot) {
              const children = Array.from(proseRoot.children) as HTMLElement[];
              for (const child of children) {
                if (child.classList.contains('md-section-hidden')) continue;
                const rect = child.getBoundingClientRect();
                if (rect.height <= 0) continue;
                if (rect.bottom >= containerRect.top + 8) {
                  try {
                    const domPos = editor.view.posAtDOM(child, 0);
                    topOffset = mapDocPosToMarkdownOffset(editor.state.doc, domPos, md);
                  } catch {
                    // fall back to scrollRatio
                  }
                  break;
                }
              }
            }
          }
        }

        sync = {
          anchorOffset,
          headOffset,
          topOffset,
          scrollRatio,
          cursorViewportRatio,
          seq: 0,
        };
      } catch {
        // ignore mapping errors
      }
    }

    session.undoManager.stopCapturing();
    onSwitchToSource(sync);
  }, [editor, onSwitchToSource, readOnly, session]);

  const handleSubmitVimBar = useCallback(
    (e: React.SyntheticEvent) => {
      e.preventDefault();
      const prefix = vimBarPrefix;
      const query = vimBarValue;
      vimHistoryNavRef.current = { index: -1, draft: '' };
      setVimBarPrefix(null);
      setVimBarValue('');
      const view = editor && !editor.isDestroyed ? editor.view : null;
      if (!prefix) return;

      if (prefix === '/' || prefix === '?') {
        if (query) {
          vimSearchHistoryRef.current = pushVimHistory(vimSearchHistoryRef.current, query);
          saveVimHistory('coding-pages:vim-search-history', vimSearchHistoryRef.current);
          vimController.executeSearch(view, query, prefix === '/' ? 1 : -1);
        } else {
          view?.focus();
        }
        return;
      }

      if (query.trim()) {
        vimExHistoryRef.current = pushVimHistory(vimExHistoryRef.current, query);
        saveVimHistory('coding-pages:vim-ex-history', vimExHistoryRef.current);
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
        onSubstitute: (cmd) => {
          if (!editor || editor.isDestroyed) return;
          if (readOnly && !cmd.countOnly) {
            onStatusMessage('E21: Cannot make changes, document is read-only');
            return;
          }
          const sel = editor.state.selection;
          const res = computeProseMirrorSubstituteEdits(
            editor.state.doc,
            { from: sel.from, to: sel.to, head: sel.head },
            cmd,
          );
          if (!res.ok || res.matchCount === 0 || cmd.countOnly) {
            onStatusMessage(res.message);
            return;
          }
          const tr = editor.state.tr;
          for (let i = res.edits.length - 1; i >= 0; i -= 1) {
            const edit = res.edits[i];
            tr.insertText(edit.text, edit.from, edit.to);
          }
          editor.view.dispatch(tr);
          onStatusMessage(res.message);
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
                applyMinimalYTextDiff(session.yText, existing, md);
                session.yMeta.set('mdAuthoritative', 'doc');
              }, MARKDOWN_SYNC_ORIGIN);
            }
            session.markMarkdownDocSynced();
            if (
              !editor.isDestroyed &&
              splitModeRef.current &&
              editor.isFocused &&
              onSplitCursorSyncRef.current &&
              !applyingSplitCursorRef.current
            ) {
              const latestMd = session.getCode();
              const anchorIdx = mapDocPosToMarkdownOffset(
                editor.state.doc,
                editor.state.selection.anchor,
                latestMd,
              );
              const headIdx = mapDocPosToMarkdownOffset(
                editor.state.doc,
                editor.state.selection.head,
                latestMd,
              );
              onSplitCursorSyncRef.current(anchorIdx, headIdx);
            }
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
      const hadFocus = Boolean(!editor.isDestroyed && editor.view.hasFocus());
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
        if (hadFocus && !editor.isDestroyed && !editor.view.hasFocus()) {
          try {
            editor.view.dom.focus({ preventScroll: true });
          } catch {
            // ignore focus errors
          }
        }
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
      if (cancelled || readOnly || editor.isDestroyed) return;
      const isVsCodeSourceHost = session.yMeta.get('sourceHost') === 'vscode';
      if (!isVsCodeSourceHost && session.yMeta.get('mdAuthoritative') !== 'source') return;
      const canMirrorRemoteSource = isHost || isVsCodeSourceHost || editor.isEmpty;
      if (!canMirrorRemoteSource) return;
      if (remoteSourceTimer) window.clearTimeout(remoteSourceTimer);
      remoteSourceTimer = window.setTimeout(() => {
        remoteSourceTimer = null;
        if (
          !cancelled &&
          !editor.isDestroyed &&
          (session.yMeta.get('sourceHost') === 'vscode' ||
            session.yMeta.get('mdAuthoritative') === 'source')
        ) {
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
      // IndexedDB hydration already populates yMarkdown directly via Yjs CRDT; never clobber an
      // active/hydrated Doc editor unless yMarkdown is still empty or MD Source is authoritative.
      if (
        session.isIndexeddbOrigin(tr.origin) &&
        xmlFragment.length > 0 &&
        !session.isMarkdownSourceDirty()
      ) {
        return;
      }
      const md = session.getCode();
      if (
        tr.origin !== session.undoManager &&
        md === lastSerializedMdRef.current &&
        !session.isLocalMarkdownSourceDirty()
      ) {
        return;
      }
      // Undo/Redo on yText should mirror into Doc immediately (zero debounce);
      // rapid typing/backspacing in MD Source (or Split mode) debounces ~100ms for smooth streaming.
      if ((hiddenRef.current || splitModeRef.current) && tr.origin !== session.undoManager) {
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

  // When returning from Raw Source -> Preview (Doc), restore exact cursor position and scroll progress
  const lastAppliedSourceSyncSeqRef = useRef(0);
  useEffect(() => {
    if (hidden || !editor || editor.isDestroyed || !syncFromSource) return;
    if (lastAppliedSourceSyncSeqRef.current === syncFromSource.seq) return;
    lastAppliedSourceSyncSeqRef.current = syncFromSource.seq;

    let cancelled = false;
    let raf1: number | null = null;
    let raf2: number | null = null;

    const applySelectionAndScroll = () => {
      if (cancelled || editor.isDestroyed) return;
      const md = session.getCode();
      const doc = editor.state.doc;
      const maxPos = Math.max(1, doc.content.size);
      const anchorPos = Math.max(
        1,
        Math.min(mapMarkdownOffsetToDocPos(md, syncFromSource.anchorOffset, doc), maxPos),
      );
      const headPos = Math.max(
        1,
        Math.min(mapMarkdownOffsetToDocPos(md, syncFromSource.headOffset, doc), maxPos),
      );

      // Auto-expand any collapsed heading containing the synced cursor
      try {
        const $head = doc.resolve(headPos);
        if ($head.depth >= 1 && collapsedHeadingSlugs.size > 0) {
          const topBlockIdx = $head.index(0);
          const freshHeadings = extractOutlineFromDoc(doc)
            .filter((item): item is MarkdownOutlineItem & { blockIndex: number } =>
              typeof item.blockIndex === 'number',
            )
            .map((item) => ({
              id: item.id,
              slug: item.slug,
              level: item.level,
              headingIndex: item.headingIndex,
              blockIndex: item.blockIndex,
            }));
          const sections = computeHeadingSections(freshHeadings, doc.childCount);
          const toExpand = findAncestorSectionsToExpand(sections, topBlockIdx, collapsedHeadingSlugs);
          if (toExpand.length > 0) {
            setCollapsedHeadingSlugs((prev) => {
              const next = new Set(prev);
              for (const slug of toExpand) next.delete(slug);
              return next;
            });
          }
        }
      } catch {
        // ignore transient resolution errors
      }

      try {
        const sel =
          anchorPos === headPos
            ? TextSelection.near(doc.resolve(headPos))
            : TextSelection.create(doc, anchorPos, headPos);
        editor.view.dispatch(editor.state.tr.setSelection(sel));
        onCursorChange(getCursorLineCol(doc, sel.head));
        if (!readOnly) {
          try {
            editor.view.dom.focus({ preventScroll: true });
          } catch {
            editor.view.focus();
          }
        }
      } catch {
        // ignore transient selection mismatch
      }

      const alignScroll = () => {
        if (cancelled || editor.isDestroyed) return;
        const container = scrollContainerRef.current;
        if (!container) return;
        const containerRect = container.getBoundingClientRect();
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
        if (containerRect.height <= 0 || maxScroll <= 0) return;

        try {
          if (syncFromSource.cursorViewportRatio !== null) {
            const safeHead = Math.max(1, Math.min(headPos, editor.state.doc.content.size));
            const coords = editor.view.coordsAtPos(safeHead);
            const desiredTop = Math.max(
              0,
              Math.min(
                maxScroll,
                Math.round(
                  container.scrollTop +
                    (coords.top - containerRect.top) -
                    syncFromSource.cursorViewportRatio * containerRect.height,
                ),
              ),
            );
            container.scrollTop = desiredTop;
            return;
          }

          const topPos = Math.max(
            1,
            Math.min(
              mapMarkdownOffsetToDocPos(md, syncFromSource.topOffset, editor.state.doc),
              editor.state.doc.content.size,
            ),
          );
          const coords = editor.view.coordsAtPos(topPos);
          const desiredTop = Math.max(
            0,
            Math.min(
              maxScroll,
              Math.round(container.scrollTop + (coords.top - containerRect.top) - 16),
            ),
          );
          container.scrollTop = desiredTop;
        } catch {
          container.scrollTop = Math.round(syncFromSource.scrollRatio * maxScroll);
        }
      };

      // Wait two frames so unhiding (`display: none` -> visible) & any expanded sections finish layout
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(alignScroll);
      });
    };

    applySelectionAndScroll();
    return () => {
      cancelled = true;
      if (raf1 !== null) window.cancelAnimationFrame(raf1);
      if (raf2 !== null) window.cancelAnimationFrame(raf2);
    };
  }, [collapsedHeadingSlugs, editor, hidden, onCursorChange, readOnly, session, syncFromSource]);

  // Live cursor & scroll sync from Source -> Preview when Markdown is in Split mode
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (hidden || markdownViewMode !== 'split') {
      const existingMirror = SPLIT_CURSOR_MIRROR_PLUGIN_KEY.getState(editor.state);
      if (existingMirror?.range) {
        editor.view.dispatch(
          editor.state.tr
            .setMeta(SPLIT_CURSOR_MIRROR_PLUGIN_KEY, null)
            .setMeta('addToHistory', false),
        );
      }
      return;
    }
    if (!splitCursorSync || splitCursorSync.origin !== 'source') return;
    if (editor.isFocused) return;

    const md = session.getCode();
    const doc = editor.state.doc;
    const maxPos = Math.max(1, doc.content.size);
    const anchorPos = Math.max(
      1,
      Math.min(mapMarkdownOffsetToDocPos(md, splitCursorSync.anchorOffset, doc), maxPos),
    );
    const headPos = Math.max(
      1,
      Math.min(mapMarkdownOffsetToDocPos(md, splitCursorSync.headOffset, doc), maxPos),
    );

    // Auto-expand any collapsed heading containing the synced cursor
    try {
      const $head = doc.resolve(headPos);
      if ($head.depth >= 1 && collapsedHeadingSlugs.size > 0) {
        const topBlockIdx = $head.index(0);
        const freshHeadings = extractOutlineFromDoc(doc)
          .filter((item): item is MarkdownOutlineItem & { blockIndex: number } =>
            typeof item.blockIndex === 'number',
          )
          .map((item) => ({
            id: item.id,
            slug: item.slug,
            level: item.level,
            headingIndex: item.headingIndex,
            blockIndex: item.blockIndex,
          }));
        const sections = computeHeadingSections(freshHeadings, doc.childCount);
        const toExpand = findAncestorSectionsToExpand(sections, topBlockIdx, collapsedHeadingSlugs);
        if (toExpand.length > 0) {
          setCollapsedHeadingSlugs((prev) => {
            const next = new Set(prev);
            for (const slug of toExpand) next.delete(slug);
            return next;
          });
        }
      }
    } catch {
      // ignore transient resolution errors
    }

    applyingSplitCursorRef.current = true;
    try {
      const sel =
        anchorPos === headPos
          ? TextSelection.near(doc.resolve(headPos))
          : TextSelection.create(doc, anchorPos, headPos);
      editor.view.dispatch(
        editor.state.tr
          .setSelection(sel)
          .setMeta('addToHistory', false)
          .setMeta(SPLIT_CURSOR_MIRROR_PLUGIN_KEY, { anchor: sel.anchor, head: sel.head }),
      );

      // Scroll mapped position into view inside the Preview pane without stealing focus
      const container = scrollContainerRef.current;
      if (container) {
        const containerRect = container.getBoundingClientRect();
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
        if (containerRect.height > 0 && maxScroll > 0) {
          const coords = editor.view.coordsAtPos(sel.head);
          const margin = Math.min(64, containerRect.height * 0.15);
          if (coords.top < containerRect.top + margin) {
            container.scrollTop = Math.max(
              0,
              Math.round(container.scrollTop + (coords.top - containerRect.top) - margin),
            );
          } else if (coords.bottom > containerRect.bottom - margin) {
            container.scrollTop = Math.min(
              maxScroll,
              Math.round(container.scrollTop + (coords.bottom - containerRect.bottom) + margin),
            );
          }
        }
      }
    } catch {
      // ignore transient selection/coords mismatch
    } finally {
      applyingSplitCursorRef.current = false;
    }
  }, [collapsedHeadingSlugs, docRevision, editor, hidden, markdownViewMode, session, splitCursorSync]);

  useEffect(() => {
    return () => {
      if (splitCursorEmitRafRef.current !== null) {
        window.cancelAnimationFrame(splitCursorEmitRafRef.current);
      }
    };
  }, []);

  const outlineVisible = shouldShowOutlineSidebar(
    outlinePref,
    outlineItems.length,
    isCompactOutline,
  );

  const openCommentsCount = useMemo(
    () => comments.filter((c) => !c.resolved).length,
    [comments],
  );
  const isCompactComments = bodyRowWidth < (outlineVisible ? 1320 : 1110);
  // When wide enough that the centered 740px column already has >=276px of empty right margin,
  // float margin comments purely in that right whitespace so the article doesn't even shift horizontally.
  const canFloatCommentsInRightGutter = bodyRowWidth >= (outlineVisible ? 1560 : 1360);
  const hasMarginCommentItems = openCommentsCount > 0 || Boolean(pendingCommentTarget);
  const showMarginComments =
    !isCompactComments &&
    commentsPref !== 'closed' &&
    (hasMarginCommentItems || comments.length > 0);
  const showCommentsDrawer =
    commentsDrawerOpen || (isCompactComments && (commentsPref === 'open' || Boolean(pendingCommentTarget)));
  const commentsVisible = showMarginComments || showCommentsDrawer;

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

  // Resolve fallback ProseMirror inline highlight ranges for open comment threads that have
  // no `<mark>` in the document (e.g. comments inside a `codeBlock` where `marks: ""`, or
  // comments restored after switching through raw Markdown source).
  const fallbackCommentHighlights = useMemo<FallbackCommentHighlight[]>(() => {
    if (!editor || editor.isDestroyed) return [];
    const openThreads = comments.filter((c) => !c.resolved);
    if (openThreads.length === 0) return [];
    const doc = editor.state.doc;
    const markedIds = collectCommentMarkIds(doc);
    const result: FallbackCommentHighlight[] = [];
    for (const thread of openThreads) {
      if (markedIds.has(thread.id)) continue;
      const range = resolveCommentFallbackRange(doc, thread);
      if (!range) continue;
      result.push({
        id: thread.id,
        from: range.from,
        to: range.to,
        active: thread.id === activeCommentId,
      });
    }
    return result;
  }, [activeCommentId, comments, docRevision, editor, wordCount]);

  // Sync active & resolved highlight attributes onto rendered `.md-inline-comment` elements
  // (both `<mark>` schema marks and code-block inline decorations) and measure each open
  // comment anchor's vertical position for right-margin floating cards.
  useEffect(() => {
    const article = articleWrapRef.current;
    if (!article) return;

    const measureAnchorTops = () => {
      const wrapEl = articleWrapRef.current;
      if (!wrapEl) return;
      const openThreads = comments.filter((c) => !c.resolved);
      const resolvedSet = new Set(comments.filter((c) => c.resolved).map((c) => c.id));
      const elements = wrapEl.querySelectorAll('.md-inline-comment[data-comment-id]');
      const wrapRect = wrapEl.getBoundingClientRect();
      const nextTops = new Map<string, number>();

      elements.forEach((el) => {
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
          if (!nextTops.has(id)) {
            const rect = el.getBoundingClientRect();
            if (rect.height > 0) {
              nextTops.set(id, Math.max(0, Math.round(rect.top - wrapRect.top - 4)));
            }
          }
        }
      });

      // Fallback measurement via ProseMirror coordsAtPos for open comments inside code blocks
      // or nodes whose inline decoration hasn't painted yet
      if (editor && !editor.isDestroyed && openThreads.length > 0) {
        const fallbackById = new Map(fallbackCommentHighlights.map((h) => [h.id, h]));
        const docSize = editor.state.doc.content.size;
        for (const thread of openThreads) {
          if (nextTops.has(thread.id)) continue;
          const range =
            fallbackById.get(thread.id) ?? resolveCommentFallbackRange(editor.state.doc, thread);
          if (range && docSize >= 2) {
            try {
              const safeFrom = Math.max(1, Math.min(range.from, docSize));
              const coords = editor.view.coordsAtPos(safeFrom);
              nextTops.set(thread.id, Math.max(0, Math.round(coords.top - wrapRect.top - 4)));
              continue;
            } catch {
              // fall through to 0 below
            }
          }
          nextTops.set(thread.id, 0);
        }
      }

      setCommentAnchorTops((prev) => {
        if (prev.size === nextTops.size) {
          let same = true;
          for (const [k, v] of nextTops) {
            if (Math.abs((prev.get(k) ?? -999) - v) > 1) {
              same = false;
              break;
            }
          }
          if (same) return prev;
        }
        return nextTops;
      });
    };

    measureAnchorTops();

    let rafId: number | null = null;
    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measureAnchorTops();
      });
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      ro.observe(article);
    }
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [
    activeCommentId,
    collapsedHeadingSlugs,
    comments,
    docRevision,
    editor,
    fallbackCommentHighlights,
    lineWrap,
    outlineVisible,
    showMarginComments,
    wordCount,
  ]);

  const handleToggleComments = useCallback(() => {
    if (isCompactComments) {
      if (showCommentsDrawer) {
        setCommentsDrawerOpen(false);
        setCommentsPref('closed');
      } else {
        setCommentsDrawerFilter('open');
        setCommentsDrawerOpen(true);
        setCommentsPref('open');
      }
      return;
    }
    if (showMarginComments) {
      setCommentsPref('closed');
      setCommentsDrawerOpen(false);
    } else if (comments.length > 0 || pendingCommentTarget) {
      setCommentsPref('auto');
    } else {
      // No comments yet: open lightweight list drawer with instructions
      setCommentsDrawerFilter('open');
      setCommentsDrawerOpen((prev) => !prev);
    }
  }, [comments.length, isCompactComments, pendingCommentTarget, showCommentsDrawer, showMarginComments]);

  const handleSelectCommentThread = useCallback(
    (commentId: string) => {
      setActiveCommentId(commentId);
      const article = articleWrapRef.current;
      const container = scrollContainerRef.current;
      if (!article) return;
      const target = article.querySelector(
        `.md-inline-comment[data-comment-id="${CSS.escape(commentId)}"]`,
      ) as HTMLElement | null;

      let targetTop: number | null = null;
      let targetBottom: number | null = null;
      if (target) {
        const rect = target.getBoundingClientRect();
        if (rect.height > 0) {
          targetTop = rect.top;
          targetBottom = rect.bottom;
        }
      }
      if (targetTop === null && editor && !editor.isDestroyed) {
        const thread = comments.find((c) => c.id === commentId);
        const range = thread ? resolveCommentFallbackRange(editor.state.doc, thread) : null;
        if (range) {
          try {
            const safeFrom = Math.max(1, Math.min(range.from, editor.state.doc.content.size));
            const coords = editor.view.coordsAtPos(safeFrom);
            targetTop = coords.top;
            targetBottom = coords.bottom;
          } catch {
            // ignore transient coordinate failure
          }
        }
      }

      if (targetTop === null || targetBottom === null) return;
      if (container) {
        const containerRect = container.getBoundingClientRect();
        const margin = 16;
        // Only scroll if the anchored text is actually outside the current viewport
        if (
          targetTop >= containerRect.top + margin &&
          targetBottom <= containerRect.bottom - margin
        ) {
          return;
        }
        const desiredTop = Math.max(
          0,
          Math.round(
            container.scrollTop +
              (targetTop - containerRect.top) -
              containerRect.height * 0.35,
          ),
        );
        container.scrollTo({ top: desiredTop, behavior: 'smooth' });
      } else if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    },
    [comments, editor],
  );

  const handleStartPendingComment = useCallback(
    (target: PendingCommentTarget) => {
      if (readOnly) return;
      setGutterOpen(false);
      setLinkPromptOpen(false);
      // Re-measure anchor top live from the current ProseMirror position so a stale
      // hover/selection offset never places the composer card at an unexpected spot below.
      let freshTop = target.top;
      if (editor && !editor.isDestroyed && articleWrapRef.current) {
        try {
          const safeFrom = Math.max(1, Math.min(target.from, editor.state.doc.content.size));
          const coords = editor.view.coordsAtPos(safeFrom);
          const wrapRect = articleWrapRef.current.getBoundingClientRect();
          freshTop = Math.max(0, Math.round(coords.top - wrapRect.top - 4));
        } catch {
          // keep provided top
        }
      }
      setPendingCommentTarget({ ...target, top: freshTop });
      if (isCompactComments) {
        setCommentsDrawerFilter('open');
        setCommentsDrawerOpen(true);
        setCommentsPref('open');
      } else {
        setCommentsPref('auto');
      }
    },
    [editor, isCompactComments, readOnly],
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
        anchorFrom: range.from,
        anchorTo: range.to,
        author: userName,
        color: userColor,
        text,
      });
      if (!thread) return;

      // Measure anchor top synchronously BEFORE inserting the thread so the card mounts
      // immediately beside its line instead of flashing at top: 0 and sliding down.
      let initialTop = pendingCommentTarget.top ?? 0;
      if (articleWrapRef.current) {
        try {
          const safeFrom = Math.max(1, Math.min(range.from, editor.state.doc.content.size));
          const coords = editor.view.coordsAtPos(safeFrom);
          const wrapRect = articleWrapRef.current.getBoundingClientRect();
          initialTop = Math.max(0, Math.round(coords.top - wrapRect.top - 4));
        } catch {
          // keep pendingCommentTarget.top
        }
      }

      // Apply the comment mark via transaction without editor.chain().focus() so posting
      // never scrolls the viewport (codeBlock nodes safely ignore marks and use fallback highlights).
      const commentMarkType = editor.state.schema.marks.comment;
      if (commentMarkType) {
        const tr = editor.state.tr.addMark(
          range.from,
          range.to,
          commentMarkType.create({ commentId }),
        );
        editor.view.dispatch(tr);
      }

      setCommentAnchorTops((prev) => {
        const next = new Map(prev);
        next.set(commentId, initialTop);
        return next;
      });
      session.upsertComment(thread);
      setActiveCommentId(commentId);
      setCommentsPref(isCompactComments ? 'open' : 'auto');
      setPendingCommentTarget(null);
      setSelectionCommentTrigger(null);
    },
    [editor, isCompactComments, pendingCommentTarget, readOnly, session, userColor, userName],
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

  const handleDocumentClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = (e.target as HTMLElement | null)?.closest?.(
        '.md-inline-comment[data-comment-id]',
      ) as HTMLElement | null;
      if (!target) return;
      if (target.getAttribute('data-comment-resolved') === 'true') return;
      const commentId = target.getAttribute('data-comment-id');
      if (commentId) {
        setActiveCommentId(commentId);
        if (isCompactComments) {
          setCommentsDrawerFilter('open');
          setCommentsDrawerOpen(true);
          setCommentsPref('open');
        } else {
          setCommentsPref('auto');
        }
      }
    },
    [isCompactComments],
  );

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

  // Compute per-block multi-author attribution from Yjs CRDT items (shown when >1 author or >1 peer)
  useEffect(() => {
    let rafId: number | null = null;
    const recompute = () => {
      const { blocks, distinctAuthors } = computeYMarkdownBlockAttributions(
        session.yMarkdown,
        (cid) => session.resolveAuthorByClientId(cid),
        (cid, clock) => session.getItemEditOrder(cid, clock),
      );
      setBlockAttributions(blocks);
      setDistinctDocAuthors(distinctAuthors);
    };
    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        recompute();
      });
    };
    // Yield initial attribution scan so first prose frame paints immediately
    let idleId: number | null = null;
    const ric = (window as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    const cic = (window as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
    if (ric) {
      idleId = ric(() => {
        idleId = null;
        recompute();
      }, { timeout: 120 });
    } else {
      idleId = window.setTimeout(() => {
        idleId = null;
        recompute();
      }, 32);
    }
    session.yMarkdown.observeDeep(schedule);
    session.yAuthors.observe(schedule);
    session.awareness.on('change', schedule);
    return () => {
      if (idleId !== null) {
        if (ric && cic) cic(idleId);
        else window.clearTimeout(idleId);
      }
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      session.yMarkdown.unobserveDeep(schedule);
      session.yAuthors.unobserve(schedule);
      session.awareness.off('change', schedule);
    };
  }, [session]);

  const showBlockAttribution = resolveAuthorBarsVisible(
    authorBarsPref,
    distinctDocAuthors,
    peerCount,
  );

  // Sync collapsible heading sections + attributed block markers + fallback comment highlights into ProseMirror Decorations
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    try {
      const tr = editor.state.tr.setMeta(HEADING_SECTION_PLUGIN_KEY, {
        collapsedSlugs: collapsedHeadingSlugs,
        blockAttributions,
        showAttribution: showBlockAttribution,
        highlightSlug: highlightHeadingSlug,
        fallbackCommentHighlights,
      });
      tr.setMeta('addToHistory', false);
      editor.view.dispatch(tr);
    } catch {
      // ignore transient view teardown
    }
  }, [
    blockAttributions,
    collapsedHeadingSlugs,
    editor,
    fallbackCommentHighlights,
    highlightHeadingSlug,
    showBlockAttribution,
  ]);

  // Measure attributed top-level blocks and place author color bars in the outer left gutter
  // (completely outside .markdown-prose so list bullets, blockquotes, borders, and code blocks never overlap)
  useEffect(() => {
    if (!showBlockAttribution || blockAttributions.size === 0 || !editor || editor.isDestroyed) {
      setAuthorBars((prev) => (prev.length === 0 ? prev : []));
      setHoveredAuthorBar(null);
      return;
    }

    let rafId: number | null = null;
    const measureBars = () => {
      rafId = null;
      const article = articleWrapRef.current;
      if (!article) return;
      const proseEl = article.querySelector('.ProseMirror') as HTMLElement | null;
      if (!proseEl) return;
      const wrapRect = article.getBoundingClientRect();
      const proseRect = proseEl.getBoundingClientRect();
      const barLeft = Math.max(0, Math.round((proseRect.left - wrapRect.left - 9) * 10) / 10);

      const taggedEls = proseEl.querySelectorAll(':scope > [data-md-block-idx]');
      const next: Array<{
        blockIndex: number;
        top: number;
        height: number;
        left: number;
        primaryColor: string;
        secondaryColor?: string;
        tooltip: string;
        attribution: LineAuthorAttribution;
      }> = [];

      for (let i = 0; i < taggedEls.length; i += 1) {
        const el = taggedEls[i] as HTMLElement;
        if (el.classList.contains('md-section-hidden')) continue;
        const idx = Number(el.getAttribute('data-md-block-idx'));
        if (!Number.isFinite(idx)) continue;
        const attr = blockAttributions.get(idx);
        if (!attr) continue;
        const rect = el.getBoundingClientRect();
        if (rect.height <= 0) continue;
        const bottomInset = el.tagName === 'H2' ? 7 : 4;
        next.push({
          blockIndex: idx,
          top: Math.max(0, Math.round((rect.top - wrapRect.top + 2) * 10) / 10),
          height: Math.max(14, Math.round((rect.height - bottomInset) * 10) / 10),
          left: barLeft,
          primaryColor: attr.primary.color,
          secondaryColor: attr.secondary?.color,
          tooltip: formatAuthorAttributionTooltip(attr, locale),
          attribution: attr,
        });
      }

      setAuthorBars((prev) => {
        if (
          prev.length === next.length &&
          prev.every(
            (p, idx) =>
              p.blockIndex === next[idx].blockIndex &&
              p.top === next[idx].top &&
              p.height === next[idx].height &&
              p.left === next[idx].left &&
              p.primaryColor === next[idx].primaryColor &&
              p.secondaryColor === next[idx].secondaryColor &&
              p.tooltip === next[idx].tooltip &&
              p.attribution.authorCount === next[idx].attribution.authorCount &&
              p.attribution.contributors.length === next[idx].attribution.contributors.length,
          )
        ) {
          return prev;
        }
        return next;
      });
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measureBars);
    };

    schedule();
    editor.on('update', schedule);
    editor.on('transaction', schedule);
    let ro: ResizeObserver | null = null;
    const article = articleWrapRef.current;
    const proseEl = article?.querySelector('.ProseMirror') as HTMLElement | null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      if (article) ro.observe(article);
      if (proseEl) ro.observe(proseEl);
    }
    article?.addEventListener('transitionend', schedule);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      editor.off('update', schedule);
      editor.off('transaction', schedule);
      article?.removeEventListener('transitionend', schedule);
      ro?.disconnect();
    };
  }, [
    blockAttributions,
    collapsedHeadingSlugs,
    editor,
    lineWrap,
    locale,
    showBlockAttribution,
    showDocLineNumbers,
  ]);

  const computeCurrentSections = useCallback(() => {
    if (!editor || editor.isDestroyed) return [];
    const totalBlocks = editor.state.doc.childCount;
    const headings = outlineItems
      .filter((item): item is MarkdownOutlineItem & { blockIndex: number } =>
        typeof item.blockIndex === 'number',
      )
      .map((item) => ({
        id: item.id,
        slug: item.slug,
        level: item.level,
        headingIndex: item.headingIndex,
        blockIndex: item.blockIndex,
      }));
    return computeHeadingSections(headings, totalBlocks);
  }, [editor, outlineItems]);

  const flashHeadingHighlight = useCallback((slug: string) => {
    setHighlightHeadingSlug(slug);
    window.setTimeout(() => {
      setHighlightHeadingSlug((cur) => (cur === slug ? null : cur));
    }, 1500);
  }, []);

  const jumpToHeadingBySlug = useCallback(
    (slug: string, shouldFocus = false) => {
      const item = outlineItems.find((h) => h.slug === slug);
      if (!item) return;
      setActiveHeadingIndex(item.headingIndex);

      const sections = computeCurrentSections();
      let expandedCount = 0;
      if (typeof item.blockIndex === 'number') {
        const toExpand = findAncestorSectionsToExpand(
          sections,
          item.blockIndex,
          collapsedHeadingSlugs,
        );
        expandedCount = toExpand.length;
        if (toExpand.length > 0) {
          setCollapsedHeadingSlugs((prev) => {
            const next = new Set(prev);
            for (const key of toExpand) next.delete(key);
            return next;
          });
        }
      }

      // Move cursor & focus WITHOUT letting ProseMirror/browser scroll fight our smooth scroll-to-top
      if (shouldFocus && editor && !editor.isDestroyed && !readOnly && typeof item.pos === 'number') {
        try {
          const safePos = Math.max(1, Math.min(item.pos + 1, editor.state.doc.content.size));
          const sel = TextSelection.near(editor.state.doc.resolve(safePos));
          editor.view.dispatch(editor.state.tr.setSelection(sel));
          try {
            editor.view.dom.focus({ preventScroll: true });
          } catch {
            editor.view.focus();
          }
        } catch {
          // ignore transient position mismatch during concurrent edits
        }
      }

      const scrollToTarget = () => {
        const article = articleWrapRef.current;
        const container = scrollContainerRef.current;
        if (article) {
          const targetEl = article.querySelector(
            `[data-heading-slug="${CSS.escape(slug)}"]`,
          ) as HTMLElement | null;
          if (targetEl && container) {
            const containerRect = container.getBoundingClientRect();
            const targetRect = targetEl.getBoundingClientRect();
            const desiredTop = Math.max(
              0,
              Math.round(container.scrollTop + (targetRect.top - containerRect.top) - 20),
            );
            container.scrollTo({ top: desiredTop, behavior: 'smooth' });
          } else if (targetEl) {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
        flashHeadingHighlight(slug);
      };

      // Wait an extra animation frame when expanding collapsed ancestor sections so ProseMirror
      // removes `.md-section-hidden` before we measure `targetEl.getBoundingClientRect()`.
      window.requestAnimationFrame(() => {
        if (expandedCount > 0) {
          window.requestAnimationFrame(scrollToTarget);
        } else {
          scrollToTarget();
        }
      });
    },
    [
      collapsedHeadingSlugs,
      computeCurrentSections,
      editor,
      flashHeadingHighlight,
      outlineItems,
      readOnly,
    ],
  );

  // Never let the cursor get trapped inside a collapsed (display:none) heading section
  // (e.g. pressing `o` or `Enter` on a collapsed heading inserts a block inside that section).
  useEffect(() => {
    if (!editor || editor.isDestroyed || collapsedHeadingSlugs.size === 0) return;
    const ensureCursorVisible = () => {
      try {
        const { head } = editor.state.selection;
        const $head = editor.state.doc.resolve(head);
        if ($head.depth < 1) return;
        const topBlockIdx = $head.index(0);
        const sections = computeCurrentSections();
        const toExpand = findAncestorSectionsToExpand(
          sections,
          topBlockIdx,
          collapsedHeadingSlugs,
        );
        if (toExpand.length > 0) {
          setCollapsedHeadingSlugs((prev) => {
            const next = new Set(prev);
            for (const key of toExpand) next.delete(key);
            return next;
          });
        }
      } catch {
        // ignore transient doc positions
      }
    };
    editor.on('selectionUpdate', ensureCursorVisible);
    editor.on('update', ensureCursorVisible);
    return () => {
      editor.off('selectionUpdate', ensureCursorVisible);
      editor.off('update', ensureCursorVisible);
    };
  }, [collapsedHeadingSlugs, computeCurrentSections, editor]);

  const handleToggleCollapseHeading = useCallback((slug: string) => {
    setCollapsedHeadingSlugs((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) {
        next.delete(slug);
      } else {
        next.add(slug);
      }
      return next;
    });
  }, []);

  const handleCopyHeadingLink = useCallback(
    async (slug: string, title: string) => {
      const url = buildSectionLinkUrl(window.location.href, slug);
      try {
        window.history.replaceState(null, '', url);
      } catch {
        // ignore history API restriction
      }
      jumpToHeadingBySlug(slug, false);
      const ok = await copyText(url);
      if (ok) {
        setCopiedHeadingSlug(slug);
        onStatusMessage(t('heading.linkCopied', { title }));
        window.setTimeout(() => {
          setCopiedHeadingSlug((cur) => (cur === slug ? null : cur));
        }, 1600);
      }
    },
    [jumpToHeadingBySlug, onStatusMessage, t],
  );

  // Auto-jump to `#sec=<slug>` (or `&sec=<slug>`) on initial load and hash changes
  const initialHashHandledRef = useRef(false);
  useEffect(() => {
    if (outlineItems.length === 0) return;
    if (!initialHashHandledRef.current) {
      const slug = parseSectionSlugFromHash(window.location.hash);
      if (slug && outlineItems.some((item) => item.slug === slug)) {
        initialHashHandledRef.current = true;
        jumpToHeadingBySlug(slug, false);
      }
    }
    const onHashChange = () => {
      const slug = parseSectionSlugFromHash(window.location.hash);
      if (slug) {
        jumpToHeadingBySlug(slug, false);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [jumpToHeadingBySlug, outlineItems]);

  const handleJumpToOutlineItem = useCallback(
    (item: MarkdownOutlineItem) => {
      onStopFollowing?.();
      try {
        const nextUrl = buildSectionLinkUrl(window.location.href, item.slug);
        window.history.replaceState(null, '', nextUrl);
      } catch {
        // ignore history API restriction
      }
      jumpToHeadingBySlug(item.slug, true);
    },
    [jumpToHeadingBySlug, onStopFollowing],
  );

  const handleScrubToRatio = useCallback(
    (ratio: number, smooth = false) => {
      onStopFollowing?.();
      const el = scrollContainerRef.current;
      if (!el) return;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      const targetTop = Math.max(0, Math.min(maxScroll, ratio * maxScroll));
      if (smooth) {
        el.scrollTo({ top: targetTop, behavior: 'smooth' });
      } else {
        el.scrollTop = targetTop;
      }
    },
    [onStopFollowing],
  );

  // Track whether the user's own cursor has scrolled out of the visible viewport
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !editor || editor.isDestroyed || hidden) {
      setOwnCursorOutOfView(false);
      return;
    }

    let rafId: number | null = null;
    const checkOwnCursorVisibility = () => {
      rafId = null;
      if (!editor || editor.isDestroyed) return;
      if (el.scrollHeight <= el.clientHeight + 24) {
        setOwnCursorOutOfView((prev) => (prev ? false : prev));
        return;
      }
      try {
        const safePos = Math.max(1, Math.min(editor.state.selection.head, editor.state.doc.content.size));
        const coords = editor.view.coordsAtPos(safePos);
        const rect = el.getBoundingClientRect();
        const isOut = coords.bottom < rect.top + 8 || coords.top > rect.bottom - 8;
        setOwnCursorOutOfView((prev) => (prev === isOut ? prev : isOut));
      } catch {
        // ignore transient view coordinates
      }
    };

    const scheduleCheck = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(checkOwnCursorVisibility);
    };

    scheduleCheck();
    el.addEventListener('scroll', scheduleCheck, { passive: true });
    editor.on('selectionUpdate', scheduleCheck);
    editor.on('update', scheduleCheck);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      el.removeEventListener('scroll', scheduleCheck);
      editor.off('selectionUpdate', scheduleCheck);
      editor.off('update', scheduleCheck);
    };
  }, [editor, hidden, docRevision]);

  // Quick jump back to user's own cursor position
  useEffect(() => {
    if (jumpToSelfSeq === lastJumpToSelfSeqRef.current) return;
    lastJumpToSelfSeqRef.current = jumpToSelfSeq;
    if (hidden || !editor || editor.isDestroyed) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const head = Math.max(1, Math.min(editor.state.selection.head, editor.state.doc.content.size));
    let expandedCount = 0;
    if (collapsedHeadingSlugs.size > 0) {
      try {
        const $head = editor.state.doc.resolve(head);
        if ($head.depth >= 1) {
          const sections = computeCurrentSections();
          const toExpand = findAncestorSectionsToExpand(
            sections,
            $head.index(0),
            collapsedHeadingSlugs,
          );
          expandedCount = toExpand.length;
          if (toExpand.length > 0) {
            setCollapsedHeadingSlugs((prev) => {
              const next = new Set(prev);
              for (const key of toExpand) next.delete(key);
              return next;
            });
          }
        }
      } catch {
        // ignore
      }
    }

    const scrollToOwnCursor = () => {
      if (editor.isDestroyed) return;
      try {
        const safePos = Math.max(1, Math.min(editor.state.selection.head, editor.state.doc.content.size));
        const coords = editor.view.coordsAtPos(safePos);
        const rect = container.getBoundingClientRect();
        const desiredTop = Math.max(
          0,
          Math.round(container.scrollTop + (coords.top - rect.top) - rect.height * 0.36),
        );
        container.scrollTo({ top: desiredTop, behavior: 'smooth' });
        if (!readOnly) {
          try {
            editor.view.dom.focus({ preventScroll: true });
          } catch {
            editor.view.focus();
          }
        }
        setOwnCursorOutOfView(false);
      } catch {
        // ignore transient view coordinates
      }
    };

    window.requestAnimationFrame(() => {
      if (expandedCount > 0) {
        window.requestAnimationFrame(scrollToOwnCursor);
      } else {
        scrollToOwnCursor();
      }
    });
  }, [collapsedHeadingSlugs, computeCurrentSections, editor, hidden, jumpToSelfSeq, readOnly]);

  // Follow a selected collaborator's live cursor AND live drawing pointer/strokes across Doc & Source modes
  const contentMetricsRef = useRef(contentMetrics);
  contentMetricsRef.current = contentMetrics;

  useEffect(() => {
    if (followingPeerId === null || hidden || !editor || editor.isDestroyed) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const tryResolveYTextOffset = (rel: unknown): number | null => {
      if (!rel || typeof rel !== 'object') return null;
      try {
        const abs = Y.createAbsolutePositionFromRelativePosition(
          Y.createRelativePositionFromJSON(rel),
          session.doc,
        );
        if (abs && abs.type === session.yText) {
          return abs.index;
        }
      } catch {
        // ignore
      }
      return null;
    };

    const resolvePeerDocPos = (): number | null => {
      const state = session.awareness.getStates().get(followingPeerId) as
        | {
            mdSourceCursor?: { head?: unknown; anchor?: unknown } | null;
            cursor?: { head?: unknown; anchor?: unknown } | null;
          }
        | undefined;
      if (!state) return null;
      const mdOffset =
        tryResolveYTextOffset(state.mdSourceCursor?.head) ??
        tryResolveYTextOffset(state.cursor?.head);
      if (mdOffset !== null) {
        return mapMarkdownOffsetToDocPos(session.getCode(), mdOffset, editor.state.doc);
      }
      return null;
    };

    const findPeerCaretElement = (): HTMLElement | null => {
      const article = articleWrapRef.current;
      if (!article) return null;
      const peerName = followedPeer?.name;
      if (!peerName) return null;
      const carets = article.querySelectorAll('.ProseMirror .collaboration-carets__caret');
      for (let i = 0; i < carets.length; i += 1) {
        const el = carets[i] as HTMLElement;
        const label = el.querySelector('.collaboration-carets__label');
        if (label?.textContent?.trim() === peerName) {
          return el;
        }
      }
      return null;
    };

    const scrollToPeerViewportY = (targetTop: number, targetBottom: number, forceCenter: boolean) => {
      const rect = container.getBoundingClientRect();
      if (rect.height <= 0) return;
      const outOfComfortZone =
        forceCenter ||
        targetTop < rect.top + rect.height * 0.16 ||
        targetBottom > rect.bottom - rect.height * 0.2;
      if (!outOfComfortZone) return;
      const desiredTop = Math.max(
        0,
        Math.round(container.scrollTop + (targetTop - rect.top) - rect.height * 0.36),
      );
      if (Math.abs(container.scrollTop - desiredTop) > 4) {
        container.scrollTo({ top: desiredTop, behavior: 'smooth' });
      }
    };

    let rafId: number | null = null;
    const followPeerNow = (forceCenter: boolean) => {
      if (editor.isDestroyed) return;

      // 1. Prioritize live drawing cursor / active drawing stroke when peer is drawing
      const peerState = session.awareness.getStates().get(followingPeerId) as
        | Record<string, unknown>
        | undefined;
      const peerDrawing = extractPeerDrawingPoint(peerState);
      if (peerDrawing) {
        setDrawVisible(true);
        const metrics = contentMetricsRef.current;
        const contentY = metrics.originTop + mapDocYToLocalY(peerDrawing.point.y, metrics);
        const clientH = container.clientHeight;
        if (clientH > 0) {
          const outOfComfortZone =
            forceCenter ||
            contentY < container.scrollTop + clientH * 0.16 ||
            contentY > container.scrollTop + clientH * 0.82;
          if (outOfComfortZone) {
            const desiredTop = Math.max(0, Math.round(contentY - clientH * 0.4));
            if (Math.abs(container.scrollTop - desiredTop) > 4) {
              container.scrollTo({
                top: desiredTop,
                behavior: peerDrawing.isDrawing && !forceCenter ? 'auto' : 'smooth',
              });
            }
          }
        }
        return;
      }

      // 2. Otherwise follow peer's text cursor
      const docPos = resolvePeerDocPos();
      if (docPos !== null) {
        const safePos = Math.max(1, Math.min(docPos, editor.state.doc.content.size));
        if (collapsedHeadingSlugs.size > 0) {
          try {
            const $pos = editor.state.doc.resolve(safePos);
            if ($pos.depth >= 1) {
              const sections = computeCurrentSections();
              const toExpand = findAncestorSectionsToExpand(
                sections,
                $pos.index(0),
                collapsedHeadingSlugs,
              );
              if (toExpand.length > 0) {
                setCollapsedHeadingSlugs((prev) => {
                  const next = new Set(prev);
                  for (const key of toExpand) next.delete(key);
                  return next;
                });
                return;
              }
            }
          } catch {
            // ignore
          }
        }
        try {
          const coords = editor.view.coordsAtPos(safePos);
          scrollToPeerViewportY(coords.top, coords.bottom, forceCenter);
          return;
        } catch {
          // fall through to DOM caret lookup
        }
      }

      const caretEl = findPeerCaretElement();
      if (caretEl) {
        const caretRect = caretEl.getBoundingClientRect();
        if (caretRect.height > 0 || caretRect.top > 0) {
          scrollToPeerViewportY(caretRect.top, caretRect.bottom, forceCenter);
        }
      }
    };

    const scheduleFollow = (forceCenter: boolean) => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        followPeerNow(forceCenter);
      });
    };

    // Jump to the followed peer immediately on activation
    scheduleFollow(true);

    const handleAwarenessChange = (changes: {
      added: number[];
      updated: number[];
      removed: number[];
    }) => {
      if (
        changes.updated.includes(followingPeerId) ||
        changes.added.includes(followingPeerId)
      ) {
        scheduleFollow(false);
      }
    };

    const handleDocUpdate = () => {
      scheduleFollow(false);
    };

    // Stop following automatically when the user manually scrolls or clicks inside the document
    const stopOnUserInteraction = () => {
      onStopFollowing?.();
    };
    const proseEl = articleWrapRef.current?.querySelector('.ProseMirror') as HTMLElement | null;

    session.awareness.on('change', handleAwarenessChange);
    editor.on('update', handleDocUpdate);
    container.addEventListener('wheel', stopOnUserInteraction, { passive: true });
    container.addEventListener('touchstart', stopOnUserInteraction, { passive: true });
    proseEl?.addEventListener('pointerdown', stopOnUserInteraction);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      session.awareness.off('change', handleAwarenessChange);
      editor.off('update', handleDocUpdate);
      container.removeEventListener('wheel', stopOnUserInteraction);
      container.removeEventListener('touchstart', stopOnUserInteraction);
      proseEl?.removeEventListener('pointerdown', stopOnUserInteraction);
    };
  }, [
    collapsedHeadingSlugs,
    computeCurrentSections,
    editor,
    followedPeer?.name,
    followingPeerId,
    hidden,
    onStopFollowing,
    session,
  ]);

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

  // Keep scroll offset, minimap viewport range, active/visible outline headings, heading controls & article origin synchronized
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateViewportAndHeadings = () => {
      const scrollHeight = Math.max(1, el.scrollHeight);
      const startRatio = Math.max(0, Math.min(1, el.scrollTop / scrollHeight));
      const endRatio = Math.max(startRatio, Math.min(1, (el.scrollTop + el.clientHeight) / scrollHeight));
      setViewportRange((prev) =>
        Math.abs(prev.startRatio - startRatio) < 0.004 &&
        Math.abs(prev.endRatio - endRatio) < 0.004
          ? prev
          : { startRatio, endRatio },
      );

      const article = articleWrapRef.current;
      if (!article) return;
      const containerRect = el.getBoundingClientRect();
      const wrapRect = article.getBoundingClientRect();
      const headingEls = article.querySelectorAll(
        '.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6',
      );
      if (headingEls.length === 0) {
        setVisibleHeadingRange(null);
        setHeadingControls([]);
        return;
      }

      const threshold = containerRect.top + 88;
      let activeIdx = 0;
      let firstVisible: number | null = null;
      let lastVisible: number | null = null;

      const sections = computeCurrentSections();
      const { hiddenBlocks } = computeHiddenBlockIndices(sections, collapsedHeadingSlugs);
      const sectionBySlug = new Map(sections.map((s) => [s.slug, s]));
      const nextControls: Array<{
        slug: string;
        text: string;
        top: number;
        collapsed: boolean;
        childCount: number;
        hidden: boolean;
      }> = [];

      for (let i = 0; i < headingEls.length; i += 1) {
        const hEl = headingEls[i] as HTMLElement;
        const isHidden = hEl.classList.contains('md-section-hidden');
        const rect = hEl.getBoundingClientRect();
        if (!isHidden) {
          if (rect.top <= threshold) {
            activeIdx = i;
          }
          if (rect.bottom >= containerRect.top && rect.top <= containerRect.bottom) {
            if (firstVisible === null) firstVisible = i;
            lastVisible = i;
          }
        }
        const item = outlineItems[i];
        if (item) {
          const sec = sectionBySlug.get(item.slug);
          const blockHidden =
            isHidden || (typeof item.blockIndex === 'number' && hiddenBlocks.has(item.blockIndex));
          nextControls.push({
            slug: item.slug,
            text: item.text,
            top: Math.max(0, Math.round(rect.top - wrapRect.top + Math.min(rect.height / 2, 16) - 12)),
            collapsed: collapsedHeadingSlugs.has(item.slug),
            childCount: sec?.childCount ?? 0,
            hidden: blockHidden,
          });
        }
      }

      setActiveHeadingIndex((prev) => (prev === activeIdx ? prev : activeIdx));
      setVisibleHeadingRange((prev) => {
        if (firstVisible === null || lastVisible === null) {
          return prev === null ? prev : null;
        }
        if (prev && prev.start === firstVisible && prev.end === lastVisible) return prev;
        return { start: firstVisible, end: lastVisible };
      });
      setHeadingControls(nextControls);
    };

    const handleScroll = () => {
      setScrollPos({ left: el.scrollLeft, top: el.scrollTop });
      updateViewportAndHeadings();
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
      updateViewportAndHeadings();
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
  }, [collapsedHeadingSlugs, computeCurrentSections, editor, outlineItems, wordCount]);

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

  // Track hovered block in the Medium canvas to position heading controls, left-gutter `+`, and right-side comment trigger
  const handleCanvasMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (drawEnabled || !editor || !articleWrapRef.current) return;
      const proseRoot = articleWrapRef.current.querySelector('.ProseMirror');
      if (!proseRoot) return;

      const wrapRect = articleWrapRef.current.getBoundingClientRect();
      const children = Array.from(proseRoot.children) as HTMLElement[];
      let bestEl: HTMLElement | null = null;
      let bestDist = Infinity;

      for (const child of children) {
        if (child.classList.contains('md-section-hidden')) continue;
        const rect = child.getBoundingClientRect();
        if (rect.height === 0) continue;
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

      const hoveredSlug = bestEl?.getAttribute('data-heading-slug') || null;
      setHoveredHeadingSlug((prev) => (prev === hoveredSlug ? prev : hoveredSlug));

      if (readOnly || gutterOpen) return;

      if (bestEl) {
        const rect = bestEl.getBoundingClientRect();
        const top = Math.max(0, Math.round(rect.top - wrapRect.top + Math.min(rect.height / 2, 16) - 13));
        setGutterTop(top);
        try {
          const pos = editor.view.posAtDOM(bestEl, 0);
          setGutterBlockPos(pos);
          const safePos = Math.max(0, Math.min(pos, editor.state.doc.content.size));
          const $pos = editor.state.doc.resolve(safePos);
          let blockStart = 0;
          let blockEnd = 0;
          if ($pos.depth >= 1) {
            blockStart = $pos.start(1);
            blockEnd = $pos.end(1);
          } else {
            const nodeAt = editor.state.doc.nodeAt(safePos);
            if (nodeAt && nodeAt.nodeSize > 2) {
              blockStart = safePos + 1;
              blockEnd = safePos + nodeAt.nodeSize - 1;
            }
          }
          if (blockEnd > blockStart) {
            const blockQuote = editor.state.doc.textBetween(blockStart, blockEnd, ' ').trim();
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

  const activeFilename = useMemo(
    () => displayFilename || deriveMarkdownFilenameFromOutline(outlineItems),
    [displayFilename, outlineItems],
  );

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
          {/* WYSIWYG / Split / Raw Source Switch */}
          <div
            className="inline-flex h-[24px] items-center rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] p-0.5 text-[11px]"
            role="group"
            aria-label="Markdown editor mode"
          >
            <button
              type="button"
              aria-pressed={markdownViewMode === 'doc'}
              onClick={() => onSwitchToDoc?.()}
              className={`rounded-[4px] px-2 py-0.5 transition-colors ${
                markdownViewMode === 'doc'
                  ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-fg)] cursor-default'
                  : 'font-medium text-[var(--fg-muted)] hover:text-[var(--fg-default)] cursor-pointer'
              }`}
            >
              {t('editor.doc')}
            </button>
            {onSwitchToSplit && (
              <button
                type="button"
                data-testid="md-mode-split"
                aria-pressed={markdownViewMode === 'split'}
                onClick={onSwitchToSplit}
                className={`rounded-[4px] px-2 py-0.5 transition-colors ${
                  markdownViewMode === 'split'
                    ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-fg)] cursor-default'
                    : 'font-medium text-[var(--fg-muted)] hover:text-[var(--fg-default)] cursor-pointer'
                }`}
              >
                {t('editor.split')}
              </button>
            )}
            <button
              type="button"
              aria-pressed={markdownViewMode === 'source'}
              onClick={handleSwitchToSource}
              className={`rounded-[4px] px-2 py-0.5 transition-colors ${
                markdownViewMode === 'source'
                  ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-fg)] cursor-default'
                  : 'font-medium text-[var(--fg-muted)] hover:text-[var(--fg-default)] cursor-pointer'
              }`}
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

          {onToggleAuthorBars && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={showBlockAttribution ? 'toggle' : 'ghost'}
                  size="icon"
                  aria-pressed={showBlockAttribution}
                  onClick={() => onToggleAuthorBars(showBlockAttribution)}
                  aria-label={
                    showBlockAttribution ? t('author.toggleHide') : t('author.toggleShow')
                  }
                  className="h-[24px] w-[24px]"
                >
                  <AuthorBarsIcon className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {showBlockAttribution ? t('author.toggleHide') : t('author.toggleShow')}
              </TooltipContent>
            </Tooltip>
          )}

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
          viewportRange={viewportRange}
          visibleHeadingRange={visibleHeadingRange}
          onSelectItem={handleJumpToOutlineItem}
          onScrubToRatio={handleScrubToRatio}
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
            setHoveredHeadingSlug(null);
          }}
          className="h-full overflow-y-auto overflow-x-hidden px-3 sm:pl-14 sm:pr-8 py-4 sm:py-9"
        >
          <div
            className={`relative mx-auto flex items-start justify-center gap-5 ${
              showMarginComments && !canFloatCommentsInRightGutter
                ? 'max-w-[1032px]'
                : 'max-w-[740px]'
            }`}
          >
          <div
            ref={articleWrapRef}
            data-doc-line-numbers={showDocLineNumbers ? 'on' : 'off'}
            data-code-wrap={lineWrap ? 'on' : 'off'}
            className={`relative ${
              showDocLineNumbers ? 'pl-8 pr-2' : 'pl-3 pr-2'
            } sm:pl-12 sm:pr-11 ${
              showMarginComments && !canFloatCommentsInRightGutter
                ? 'w-[740px] shrink-0'
                : 'w-full max-w-[740px]'
            }`}
          >
            {/* Collaborative Multi-Author Left-Gutter Color Bars (rendered outside .markdown-prose so they never overlap bullets, borders, or text) */}
            {showBlockAttribution && authorBars.length > 0 && (() => {
              const hoveredBar =
                hoveredAuthorBar !== null
                  ? authorBars.find((b) => b.blockIndex === hoveredAuthorBar.blockIndex) ?? null
                  : null;
              const popoverTop = hoveredBar
                ? Math.max(
                    hoveredBar.top,
                    Math.min(
                      hoveredBar.top + Math.max(0, hoveredBar.height - 24),
                      hoveredAuthorBar?.anchorY ?? hoveredBar.top,
                    ),
                  )
                : 0;
              const updateHoverFromPointer = (
                blockIndex: number,
                e: React.MouseEvent<HTMLDivElement>,
              ) => {
                const wrapRect = articleWrapRef.current?.getBoundingClientRect();
                const anchorY = wrapRect
                  ? Math.max(0, Math.round(e.clientY - wrapRect.top - 14))
                  : null;
                setHoveredAuthorBar({ blockIndex, anchorY });
              };
              return (
                <>
                  <div className="pointer-events-none absolute inset-0 z-10">
                    {authorBars.map((bar) => (
                      <div
                        key={`author-bar-${bar.blockIndex}`}
                        role="button"
                        tabIndex={-1}
                        aria-label={bar.tooltip}
                        onMouseEnter={(e) => updateHoverFromPointer(bar.blockIndex, e)}
                        onMouseMove={(e) => updateHoverFromPointer(bar.blockIndex, e)}
                        onMouseLeave={() =>
                          setHoveredAuthorBar((cur) =>
                            cur?.blockIndex === bar.blockIndex ? null : cur,
                          )
                        }
                        onFocus={() =>
                          setHoveredAuthorBar({ blockIndex: bar.blockIndex, anchorY: bar.top })
                        }
                        onBlur={() =>
                          setHoveredAuthorBar((cur) =>
                            cur?.blockIndex === bar.blockIndex ? null : cur,
                          )
                        }
                        style={{
                          top: `${bar.top}px`,
                          left: `${Math.max(0, bar.left - 4)}px`,
                          height: `${bar.height}px`,
                        }}
                        className="md-author-bar-hit pointer-events-auto absolute flex w-[11px] cursor-default justify-center"
                      >
                        <span
                          className={
                            bar.secondaryColor
                              ? 'md-author-bar md-author-bar-multi'
                              : 'md-author-bar'
                          }
                          style={
                            {
                              '--author-primary': bar.primaryColor,
                              ...(bar.secondaryColor
                                ? { '--author-secondary': bar.secondaryColor }
                                : {}),
                            } as React.CSSProperties
                          }
                        />
                      </div>
                    ))}
                  </div>
                  {hoveredBar && (
                    <AuthorAttributionPopover
                      attribution={hoveredBar.attribution}
                      top={popoverTop}
                      left={hoveredBar.left + 10}
                    />
                  )}
                </>
              );
            })()}
            {/* Collapsible Heading Section Chevrons & Hover Anchor Link Buttons (placed left of `+` so `+` never disappears) */}
            {!drawEnabled &&
              headingControls.map((hc) => {
                if (hc.hidden) return null;
                const isHovered = hoveredHeadingSlug === hc.slug;
                const showFold = hc.childCount > 0 && (hc.collapsed || isHovered);
                const showLink = isHovered || copiedHeadingSlug === hc.slug;
                if (!showFold && !showLink) return null;

                return (
                  <div
                    key={`hctl-${hc.slug}`}
                    style={{ top: `${hc.top}px` }}
                    className={`pointer-events-auto absolute z-20 flex items-center gap-0.5 ${
                      readOnly ? 'left-0' : 'right-full mr-1'
                    }`}
                  >
                    {showLink && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => void handleCopyHeadingLink(hc.slug, hc.text)}
                            aria-label={t('heading.copyLink')}
                            className="inline-flex h-[24px] w-[24px] items-center justify-center rounded-[5px] border border-transparent bg-[var(--bg-canvas-default)]/90 text-[var(--fg-muted)] hover:border-[var(--border-default)] hover:bg-[var(--bg-canvas-subtle)] hover:text-[var(--accent-fg)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
                          >
                            {copiedHeadingSlug === hc.slug ? (
                              <Check className="h-3.5 w-3.5 text-[var(--success-fg)]" aria-hidden="true" />
                            ) : (
                              <LinkIcon className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top">{t('heading.copyLink')}</TooltipContent>
                      </Tooltip>
                    )}

                    {showFold && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handleToggleCollapseHeading(hc.slug)}
                            aria-label={hc.collapsed ? t('heading.expand') : t('heading.collapse')}
                            aria-expanded={!hc.collapsed}
                            className={`inline-flex h-[24px] w-[24px] items-center justify-center rounded-[5px] border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                              hc.collapsed
                                ? 'border-[var(--accent-muted)] bg-[var(--accent-subtle)] text-[var(--accent-fg)]'
                                : 'border-transparent bg-[var(--bg-canvas-default)]/90 text-[var(--fg-muted)] hover:border-[var(--border-default)] hover:text-[var(--fg-default)]'
                            }`}
                          >
                            {hc.collapsed ? (
                              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          {hc.collapsed ? t('heading.expand') : t('heading.collapse')}
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                );
              })}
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
                          top: rightCommentTrigger.top,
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
                className="absolute left-0 z-30 h-[26px] w-[26px] transition-[top] duration-100"
              >
                <button
                  type="button"
                  aria-label={gutterOpen ? t('format.closeInsertMenu') : t('format.insertBlock')}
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
                    className="absolute left-full top-1/2 ml-1.5 -translate-y-1/2 flex w-max max-w-[min(82vw,520px)] flex-wrap items-center gap-0.5 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-overlay)] px-1.5 py-1 shadow-[var(--shadow-overlay)]"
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
                          {t('format.embed')}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setGutterPrompt(null);
                            setGutterError(null);
                          }}
                          aria-label={t('comments.cancel')}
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
                          label={t('format.heading1')}
                          onClick={() =>
                            runGutterAction(() =>
                              editor.chain().focus().toggleHeading({ level: 1 }).run(),
                            )
                          }
                        >
                          <Heading1 className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label={t('format.heading2')}
                          onClick={() =>
                            runGutterAction(() =>
                              editor.chain().focus().toggleHeading({ level: 2 }).run(),
                            )
                          }
                        >
                          <Heading2 className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label={t('format.heading3')}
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
                          label={t('format.bulletList')}
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().toggleBulletList().run())
                          }
                        >
                          <List className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label={t('format.numberedList')}
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().toggleOrderedList().run())
                          }
                        >
                          <ListOrdered className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label={t('format.checklist')}
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().toggleTaskList().run())
                          }
                        >
                          <CheckSquare className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <span className="mx-0.5 h-4 w-px bg-[var(--border-muted)]" />
                        <GutterIconButton
                          label={t('format.codeBlock')}
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().toggleCodeBlock().run())
                          }
                        >
                          <Code2 className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label={t('format.mermaid')}
                          onClick={() =>
                            runGutterAction(() =>
                              editor
                                .chain()
                                .focus()
                                .insertContent({
                                  type: 'codeBlock',
                                  attrs: { language: 'mermaid' },
                                  content: [
                                    {
                                      type: 'text',
                                      text: 'flowchart LR\n  A[Start] --> B[Collaborate]\n  B --> C[Ship]',
                                    },
                                  ],
                                })
                                .run(),
                            )
                          }
                        >
                          <GitBranch className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label={t('format.quote')}
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().toggleBlockquote().run())
                          }
                        >
                          <Quote className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <GutterIconButton
                          label={t('format.divider')}
                          onClick={() =>
                            runGutterAction(() => editor.chain().focus().setHorizontalRule().run())
                          }
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </GutterIconButton>
                        <span className="mx-0.5 h-4 w-px bg-[var(--border-muted)]" />
                        <GutterIconButton
                          label={t('format.imageUrl')}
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
                          title={t('format.embedGist')}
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
                        let selTop = selectionCommentTrigger?.top;
                        if (selTop === undefined && articleWrapRef.current) {
                          try {
                            const coords = editor.view.coordsAtPos(from);
                            selTop = Math.max(
                              0,
                              Math.round(coords.top - articleWrapRef.current.getBoundingClientRect().top - 2),
                            );
                          } catch {
                            selTop = 0;
                          }
                        }
                        handleStartPendingComment({
                          from,
                          to,
                          quote: quote.slice(0, 180),
                          scope: 'selection',
                          top: selTop,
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

          {showMarginComments && (
            <div
              className={
                canFloatCommentsInRightGutter
                  ? 'absolute left-full top-0 ml-5 w-[256px]'
                  : 'shrink-0'
              }
            >
              <MarkdownMarginComments
                threads={comments}
                anchorTops={commentAnchorTops}
                activeCommentId={activeCommentId}
                pendingTarget={pendingCommentTarget}
                readOnly={readOnly}
                onSubmitPendingComment={handleSubmitPendingComment}
                onCancelPendingComment={handleCancelPendingComment}
                onSelectThread={handleSelectCommentThread}
                onReplyThread={handleReplyComment}
                onToggleResolveThread={handleToggleResolveComment}
                onDeleteThread={handleDeleteComment}
                onOpenResolvedList={() => {
                  setCommentsDrawerFilter('resolved');
                  setCommentsDrawerOpen(true);
                }}
              />
            </div>
          )}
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
        <CursorNavigationPill
          followedPeer={followedPeer}
          ownCursorOutOfView={ownCursorOutOfView}
          userColor={userColor}
          onJumpToMyCursor={onJumpToMyCursor}
          onStopFollowing={onStopFollowing}
        />
        </div>

        <MarkdownCommentsSidebar
          threads={comments}
          activeCommentId={activeCommentId}
          pendingTarget={isCompactComments ? pendingCommentTarget : null}
          visible={showCommentsDrawer}
          readOnly={readOnly}
          initialFilter={commentsDrawerFilter}
          onSubmitPendingComment={handleSubmitPendingComment}
          onCancelPendingComment={handleCancelPendingComment}
          onSelectThread={(id) => {
            handleSelectCommentThread(id);
            if (isCompactComments) setCommentsDrawerOpen(false);
          }}
          onReplyThread={handleReplyComment}
          onToggleResolveThread={handleToggleResolveComment}
          onDeleteThread={handleDeleteComment}
          onClose={() => {
            setCommentsDrawerOpen(false);
            if (isCompactComments) {
              setPendingCommentTarget(null);
              setCommentsPref('closed');
            }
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
            onChange={(e) => {
              vimHistoryNavRef.current = { index: -1, draft: '' };
              setVimBarValue(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSubmitVimBar(e);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                vimHistoryNavRef.current = { index: -1, draft: '' };
                handleCloseVimBar();
              } else if (e.key === 'Backspace' && vimBarValue === '') {
                e.preventDefault();
                vimHistoryNavRef.current = { index: -1, draft: '' };
                handleCloseVimBar();
              } else if (
                e.key === 'ArrowUp' ||
                (e.ctrlKey && (e.key === 'p' || e.key === 'P'))
              ) {
                e.preventDefault();
                const entries =
                  vimBarPrefix === ':' ? vimExHistoryRef.current : vimSearchHistoryRef.current;
                const res = navigateVimHistory(
                  entries,
                  vimHistoryNavRef.current,
                  vimBarValue,
                  'prev',
                );
                if (res.changed) {
                  vimHistoryNavRef.current = res.nav;
                  setVimBarValue(res.value);
                  window.requestAnimationFrame(() => {
                    const input = vimBarInputRef.current;
                    if (input) {
                      const len = input.value.length;
                      input.setSelectionRange(len, len);
                    }
                  });
                }
              } else if (
                e.key === 'ArrowDown' ||
                (e.ctrlKey && (e.key === 'n' || e.key === 'N'))
              ) {
                e.preventDefault();
                const entries =
                  vimBarPrefix === ':' ? vimExHistoryRef.current : vimSearchHistoryRef.current;
                const res = navigateVimHistory(
                  entries,
                  vimHistoryNavRef.current,
                  vimBarValue,
                  'next',
                );
                if (res.changed) {
                  vimHistoryNavRef.current = res.nav;
                  setVimBarValue(res.value);
                  window.requestAnimationFrame(() => {
                    const input = vimBarInputRef.current;
                    if (input) {
                      const len = input.value.length;
                      input.setSelectionRange(len, len);
                    }
                  });
                }
              }
            }}
            aria-label={vimBarPrefix === ':' ? 'Vim Ex command' : 'Vim search query'}
            placeholder={
              vimBarPrefix === ':'
                ? '%s/a/b/g | source | w | set novim | 12'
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
