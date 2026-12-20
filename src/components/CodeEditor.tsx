import { useEffect, useRef, useState } from 'react';
import {
  Annotation,
  Compartment,
  EditorState,
  Prec,
  RangeSet,
  StateEffect,
  StateField,
  type Extension,
  type Range,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
  crosshairCursor,
  drawSelection,
  dropCursor,
  gutter,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import {
  HighlightStyle,
  StreamLanguage,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { cpp, dart, kotlin } from '@codemirror/legacy-modes/mode/clike';
import { go } from '@codemirror/legacy-modes/mode/go';
import { rust } from '@codemirror/legacy-modes/mode/rust';
import { swift } from '@codemirror/legacy-modes/mode/swift';
import { tags as t } from '@lezer/highlight';
import { getCM, vim } from '@replit/codemirror-vim';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  PenTool,
  Redo2,
  Trash2,
  Undo2,
  Upload,
  WrapText,
} from 'lucide-react';
import {
  AuthorAttributionPopover,
  AuthorBarsIcon,
} from '@/components/AuthorAttributionPopover';
import { DrawingOverlay, DrawingToolbar, useDrawingToolState } from '@/components/DrawingOverlay';
import { CursorNavigationPill } from '@/components/CursorNavigationPill';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { useI18n } from '@/hooks/useI18n';
import {
  computeYTextLineAttributions,
  formatAuthorAttributionTooltip,
  resolveAuthorBarsVisible,
  type AuthorBarsPref,
  type LineAuthorAttribution,
} from '@/lib/authorAttribution';
import { LANGUAGE_META, sanitizeDisplayName, sanitizeHexColor } from '@/lib/defaults';
import type { AppLocale } from '@/lib/i18n';
import {
  CANONICAL_CODE_CHAR_WIDTH,
  CANONICAL_CODE_LINE_HEIGHT,
  DEFAULT_CONTENT_METRICS,
  extractPeerDrawingPoint,
  mapDocYToLocalY,
  type DrawingContentMetrics,
} from '@/lib/drawing';
import { deriveMarkdownFilenameFromSource } from '@/lib/markdownOutline';
import type { MarkdownSplitCursorSync, MarkdownViewSyncState } from '@/lib/markdownCursorMap';
import type { CollabSession } from '@/lib/collab';
import type {
  CursorPosition,
  DrawingStroke,
  EditorSettings,
  Language,
  PeerUser,
  ThemeMode,
  VimMode,
} from '@/types';

interface CodeEditorProps {
  session: CollabSession;
  language: Language;
  settings: EditorSettings;
  drawings: DrawingStroke[];
  userName: string;
  userColor: string;
  readOnly?: boolean;
  peerCount?: number;
  authorBarsPref?: AuthorBarsPref;
  initialMarkdownSync?: MarkdownViewSyncState | null;
  splitCursorSync?: MarkdownSplitCursorSync | null;
  onSplitCursorSync?: (anchorOffset: number, headOffset: number) => void;
  displayFilename?: string | null;
  followingPeerId?: number | null;
  followedPeer?: PeerUser | null;
  jumpToSelfSeq?: number;
  onStopFollowing?: () => void;
  onJumpToMyCursor?: () => void;
  onUploadFile?: () => void;
  onRun: () => void;
  onClear: () => void;
  onCopyCode: () => Promise<boolean>;
  onToggleWrap?: () => void;
  onToggleAuthorBars?: (currentlyVisible: boolean) => void;
  markdownViewMode?: 'doc' | 'split' | 'source';
  onSwitchToMarkdownDoc?: (sync?: MarkdownViewSyncState) => void;
  onSwitchToMarkdownSplit?: () => void;
  onVimModeChange: (mode: VimMode) => void;
  onCursorChange: (pos: CursorPosition) => void;
}

/**
 * GitHub Primer Dark Default & Primer Light Default CodeMirror 6 theme.
 * All surface/accent colors flow through semantic CSS variables defined in src/index.css.
 */
function createPrimerEditorTheme(mode: ThemeMode): Extension {
  const isDark = mode === 'dark';

  const editorTheme = EditorView.theme(
    {
      '&': {
        height: '100%',
        backgroundColor: 'var(--bg-canvas-default)',
        color: 'var(--fg-default)',
        fontFamily: 'var(--font-mono)',
        fontSize: '13.5px',
        lineHeight: '1.65',
      },
      '.cm-scroller': {
        fontFamily: 'var(--font-mono)',
        overflow: 'auto',
      },
      '.cm-content': {
        caretColor: 'var(--accent-fg)',
        padding: '22px 0 64px',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: 'var(--accent-fg)',
        borderLeftWidth: '2px',
      },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
        backgroundColor: 'var(--editor-selection)',
      },
      '.cm-activeLine': {
        backgroundColor: 'var(--editor-active-line)',
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'var(--editor-active-line-gutter)',
        color: 'var(--fg-default)',
        fontWeight: '600',
      },
      '.cm-gutters': {
        backgroundColor: 'var(--bg-canvas-default)',
        color: 'var(--fg-subtle)',
        borderRight: '1px solid var(--border-muted)',
        userSelect: 'none',
        fontVariantNumeric: 'tabular-nums',
      },
      '.cm-lineNumbers .cm-gutterElement': {
        padding: '0 5px 0 8px',
        minWidth: '28px',
        fontSize: '11.5px',
      },
      '.cm-foldGutter .cm-gutterElement': {
        padding: '0 3px 0 0',
        fontSize: '11px',
      },
      '.cm-matchingBracket, .cm-nonmatchingBracket': {
        backgroundColor: 'var(--editor-bracket-bg)',
        outline: '1px solid var(--editor-bracket-outline)',
        borderRadius: '2px',
      },
      '.cm-selectionMatch': {
        backgroundColor: 'var(--editor-match-bg)',
      },
      '.cm-panels': {
        backgroundColor: 'var(--bg-canvas-subtle)',
        color: 'var(--fg-default)',
        borderTop: '1px solid var(--border-default)',
      },
      '.cm-vim-panel': {
        padding: '6px 12px',
        fontFamily: 'var(--font-mono)',
        fontSize: '12.5px',
        backgroundColor: 'var(--bg-canvas-subtle)',
        color: 'var(--fg-default)',
      },
      '.cm-vim-panel input': {
        color: 'var(--fg-default)',
        backgroundColor: 'transparent',
        outline: 'none',
        fontFamily: 'var(--font-mono)',
        fontSize: '12.5px',
      },
      '.cm-fat-cursor': {
        backgroundColor: 'var(--editor-fat-cursor) !important',
        color: 'var(--fg-on-emphasis) !important',
      },
      '&:not(.cm-focused) .cm-fat-cursor': {
        backgroundColor: 'transparent !important',
        outline: '1px solid var(--editor-fat-cursor-outline) !important',
      },
      '.cm-ySelectionCaret': {
        borderLeftWidth: '2px',
        borderRightWidth: '0px',
        marginLeft: '-1px',
        marginRight: '-1px',
      },
      '.cm-ySelectionCaretDot': {
        width: '6px',
        height: '6px',
        top: '-3px',
        left: '-4px',
      },
      '.cm-ySelectionInfo': {
        fontFamily: 'var(--font-sans)',
        fontSize: '11px',
        fontWeight: '600',
        lineHeight: '1.35',
        padding: '1px 6px',
        borderRadius: '4px 4px 4px 0',
        opacity: '0.96',
        top: 'auto',
        bottom: 'calc(100% - 1px)',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
      },
      '.cm-tooltip': {
        backgroundColor: 'var(--bg-overlay)',
        border: '1px solid var(--border-default)',
        borderRadius: '6px',
        boxShadow: 'var(--shadow-overlay)',
      },
      '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
        backgroundColor: 'var(--accent-subtle)',
        color: 'var(--fg-default)',
      },
    },
    { dark: isDark },
  );

  // Authentic GitHub Dark Default & GitHub Light Default syntax tokens
  const highlightStyle = HighlightStyle.define(
    isDark
      ? [
          { tag: [t.keyword, t.operatorKeyword, t.modifier], color: '#ff7b72' },
          { tag: [t.name, t.deleted, t.character, t.macroName], color: '#e6edf3' },
          { tag: [t.propertyName], color: '#79c0ff' },
          { tag: [t.function(t.variableName), t.labelName], color: '#d2a8ff' },
          { tag: [t.color, t.constant(t.name), t.standard(t.name), t.number, t.bool], color: '#79c0ff' },
          { tag: [t.definition(t.name), t.separator], color: '#e6edf3' },
          { tag: [t.typeName, t.className, t.changed, t.annotation, t.self, t.namespace], color: '#ffa657' },
          { tag: [t.operator, t.url, t.escape, t.regexp, t.link, t.special(t.string)], color: '#79c0ff' },
          { tag: [t.meta, t.comment], color: '#8b949e', fontStyle: 'italic' },
          { tag: t.strong, fontWeight: 'bold' },
          { tag: t.emphasis, fontStyle: 'italic' },
          { tag: [t.atom, t.special(t.variableName)], color: '#79c0ff' },
          { tag: [t.processingInstruction, t.string, t.inserted], color: '#a5d6ff' },
          { tag: t.invalid, color: '#ffa198' },
        ]
      : [
          { tag: [t.keyword, t.operatorKeyword, t.modifier], color: '#cf222e' },
          { tag: [t.name, t.deleted, t.character, t.macroName], color: '#1f2328' },
          { tag: [t.propertyName], color: '#0550ae' },
          { tag: [t.function(t.variableName), t.labelName], color: '#8250df' },
          { tag: [t.color, t.constant(t.name), t.standard(t.name), t.number, t.bool], color: '#0550ae' },
          { tag: [t.definition(t.name), t.separator], color: '#1f2328' },
          { tag: [t.typeName, t.className, t.changed, t.annotation, t.self, t.namespace], color: '#953800' },
          { tag: [t.operator, t.url, t.escape, t.regexp, t.link, t.special(t.string)], color: '#0550ae' },
          { tag: [t.meta, t.comment], color: '#6e7781', fontStyle: 'italic' },
          { tag: t.strong, fontWeight: 'bold' },
          { tag: t.emphasis, fontStyle: 'italic' },
          { tag: [t.atom, t.special(t.variableName)], color: '#0550ae' },
          { tag: [t.processingInstruction, t.string, t.inserted], color: '#0a3069' },
          { tag: t.invalid, color: '#82071e' },
        ],
  );

  return [editorTheme, syntaxHighlighting(highlightStyle)];
}

const docMirrorCursorAnnotation = Annotation.define<boolean>();

class DocMirrorCaretWidget extends WidgetType {
  constructor(
    readonly color: string,
    readonly name: string,
  ) {
    super();
  }

  eq(other: DocMirrorCaretWidget): boolean {
    return other.color === this.color && other.name === this.name;
  }

  toDOM(): HTMLElement {
    const caret = document.createElement('span');
    caret.className = 'cm-ySelectionCaret';
    caret.style.backgroundColor = this.color;
    caret.style.borderColor = this.color;
    caret.appendChild(document.createTextNode('\u2060'));
    const dot = document.createElement('div');
    dot.className = 'cm-ySelectionCaretDot';
    caret.appendChild(dot);
    caret.appendChild(document.createTextNode('\u2060'));
    const info = document.createElement('div');
    info.className = 'cm-ySelectionInfo';
    info.textContent = this.name;
    caret.appendChild(info);
    caret.appendChild(document.createTextNode('\u2060'));
    return caret;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function createDocMirrorSelectionsExtension(session: CollabSession): Extension {
  const buildDecorations = (view: EditorView): DecorationSet => {
    const ranges: Array<Range<Decoration>> = [];
    const docLen = view.state.doc.length;

    session.awareness.getStates().forEach((rawState, clientId) => {
      if (clientId === session.doc.clientID) return;
      const aw = rawState as {
        user?: { name?: string; color?: string };
        cursor?: { anchor?: unknown; head?: unknown } | null;
        mdSourceCursor?: { anchor?: unknown; head?: unknown } | null;
      };
      if (!aw?.mdSourceCursor?.anchor || !aw?.mdSourceCursor?.head) return;

      // Skip if this peer already has a live yText cursor rendered by y-codemirror
      if (aw.cursor?.anchor && aw.cursor?.head) {
        try {
          const nativeAnchor = Y.createAbsolutePositionFromRelativePosition(
            Y.createRelativePositionFromJSON(aw.cursor.anchor),
            session.doc,
          );
          if (nativeAnchor?.type === session.yText) return;
        } catch {
          // ignore
        }
      }

      let anchorAbs: Y.AbsolutePosition | null = null;
      let headAbs: Y.AbsolutePosition | null = null;
      try {
        anchorAbs = Y.createAbsolutePositionFromRelativePosition(
          Y.createRelativePositionFromJSON(aw.mdSourceCursor.anchor),
          session.doc,
        );
        headAbs = Y.createAbsolutePositionFromRelativePosition(
          Y.createRelativePositionFromJSON(aw.mdSourceCursor.head),
          session.doc,
        );
      } catch {
        return;
      }
      if (!anchorAbs || !headAbs || anchorAbs.type !== session.yText || headAbs.type !== session.yText) {
        return;
      }

      const color = sanitizeHexColor(aw.user?.color, '#2f81f7');
      const name = sanitizeDisplayName(aw.user?.name, `Peer ${clientId}`);
      const start = Math.max(0, Math.min(Math.min(anchorAbs.index, headAbs.index), docLen));
      const end = Math.max(0, Math.min(Math.max(anchorAbs.index, headAbs.index), docLen));
      const head = Math.max(0, Math.min(headAbs.index, docLen));

      if (start < end) {
        ranges.push(
          Decoration.mark({
            attributes: { style: `background-color: ${color}33` },
            class: 'cm-ySelection',
          }).range(start, end),
        );
      }
      ranges.push(
        Decoration.widget({
          side: head >= anchorAbs.index ? 1 : -1,
          widget: new DocMirrorCaretWidget(color, name),
        }).range(head),
      );
    });

    return Decoration.set(ranges, true);
  };

  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      private readonly onAwarenessChange: (changes: {
        added: number[];
        updated: number[];
        removed: number[];
      }) => void;

      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
        this.onAwarenessChange = ({ added, updated, removed }) => {
          const changed = added.concat(updated, removed);
          if (changed.some((id) => id !== session.doc.clientID)) {
            view.dispatch({ annotations: [docMirrorCursorAnnotation.of(true)] });
          }
        };
        session.awareness.on('change', this.onAwarenessChange);
      }

      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.transactions.some((tr) => tr.annotation(docMirrorCursorAnnotation))
        ) {
          this.decorations = buildDecorations(update.view);
        }
      }

      destroy() {
        session.awareness.off('change', this.onAwarenessChange);
        this.decorations = RangeSet.of([]);
      }
    },
    { decorations: (v) => v.decorations },
  );
}

function getLanguageExtension(lang: Language): Extension {
  switch (lang) {
    case 'javascript':
      return javascript({ jsx: true });
    case 'typescript':
      return javascript({ typescript: true, jsx: true });
    case 'python':
      return python();
    case 'kotlin':
      return StreamLanguage.define(kotlin);
    case 'dart':
    case 'flutter':
      return StreamLanguage.define(dart);
    case 'swift':
      return StreamLanguage.define(swift);
    case 'go':
      return StreamLanguage.define(go);
    case 'rust':
      return StreamLanguage.define(rust);
    case 'cpp':
      return StreamLanguage.define(cpp);
    case 'markdown':
      return [];
  }
}

function buildGutterExtension(lineNumbersEnabled: boolean, relative: boolean): Extension {
  if (!lineNumbersEnabled) return [];
  if (!relative) return lineNumbers();
  return lineNumbers({
    formatNumber: (lineNo, state) => {
      const activeLine = state.doc.lineAt(state.selection.main.head).number;
      if (lineNo === activeLine) return String(lineNo);
      return String(Math.abs(lineNo - activeLine));
    },
  });
}

function parseVimMode(mode?: string, subMode?: string): VimMode {
  if (mode === 'insert') return 'INSERT';
  if (mode === 'replace') return 'REPLACE';
  if (mode === 'visual') {
    if (subMode === 'linewise') return 'V-LINE';
    if (subMode === 'blockwise') return 'V-BLOCK';
    return 'VISUAL';
  }
  return 'NORMAL';
}

interface AuthorGutterState {
  lines: ReadonlyMap<number, LineAuthorAttribution>;
  visible: boolean;
  locale: AppLocale;
}

const setAuthorGutterEffect = StateEffect.define<AuthorGutterState>();

const authorGutterField = StateField.define<AuthorGutterState>({
  create: () => ({ lines: new Map(), visible: false, locale: 'en' }),
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setAuthorGutterEffect)) {
        return effect.value;
      }
    }
    return value;
  },
});

class AuthorBarMarker extends GutterMarker {
  readonly lineNo: number;
  readonly primaryColor: string;
  readonly secondaryColor: string | null;
  readonly tooltip: string;

  constructor(
    lineNo: number,
    primaryColor: string,
    secondaryColor: string | null,
    tooltip: string,
  ) {
    super();
    this.lineNo = lineNo;
    this.primaryColor = primaryColor;
    this.secondaryColor = secondaryColor;
    this.tooltip = tooltip;
  }

  eq(other: GutterMarker): boolean {
    return (
      other instanceof AuthorBarMarker &&
      other.lineNo === this.lineNo &&
      other.primaryColor === this.primaryColor &&
      other.secondaryColor === this.secondaryColor &&
      other.tooltip === this.tooltip
    );
  }

  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = this.secondaryColor ? 'cm-author-bar cm-author-bar-multi' : 'cm-author-bar';
    el.style.setProperty('--author-primary', this.primaryColor);
    if (this.secondaryColor) {
      el.style.setProperty('--author-secondary', this.secondaryColor);
    }
    el.dataset.authorLine = String(this.lineNo);
    el.setAttribute('aria-label', this.tooltip);
    return el;
  }
}

function createAuthorAttributionGutter(): Extension {
  return [
    authorGutterField,
    gutter({
      class: 'cm-author-gutter',
      lineMarker(view, line) {
        const st = view.state.field(authorGutterField);
        if (!st.visible) return null;
        const lineNo = view.state.doc.lineAt(line.from).number;
        const attr = st.lines.get(lineNo);
        if (!attr) return null;
        return new AuthorBarMarker(
          lineNo,
          attr.primary.color,
          attr.secondary?.color ?? null,
          formatAuthorAttributionTooltip(attr, st.locale),
        );
      },
      lineMarkerChange(update) {
        return update.transactions.some((tr) =>
          tr.effects.some((e) => e.is(setAuthorGutterEffect)),
        );
      },
    }),
  ];
}

class SplitSyncedCaretWidget extends WidgetType {
  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-split-synced-caret';
    el.setAttribute('aria-hidden', 'true');
    el.dataset.testid = 'cm-split-synced-caret';
    return el;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const setSplitSyncedCursorEffect = StateEffect.define<{ anchor: number; head: number } | null>();

const splitSyncedCursorField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    let next = tr.docChanged ? decorations.map(tr.changes) : decorations;
    for (const effect of tr.effects) {
      if (effect.is(setSplitSyncedCursorEffect)) {
        const range = effect.value;
        if (!range) {
          next = Decoration.none;
          continue;
        }
        const docLen = tr.state.doc.length;
        const anchor = Math.max(0, Math.min(range.anchor, docLen));
        const head = Math.max(0, Math.min(range.head, docLen));
        const from = Math.min(anchor, head);
        const to = Math.max(anchor, head);
        const items: Range<Decoration>[] = [];
        if (from < to) {
          items.push(
            Decoration.mark({ class: 'cm-split-synced-selection' }).range(from, to),
          );
        }
        items.push(
          Decoration.widget({
            widget: new SplitSyncedCaretWidget(),
            side: 1,
          }).range(head),
        );
        next = Decoration.set(items, true);
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function CodeEditor({
  session,
  language,
  settings,
  drawings,
  userName,
  userColor,
  readOnly = false,
  peerCount = 1,
  authorBarsPref = 'auto',
  initialMarkdownSync = null,
  splitCursorSync = null,
  onSplitCursorSync,
  displayFilename,
  onUploadFile,
  onRun,
  onClear,
  onCopyCode,
  onToggleWrap,
  onToggleAuthorBars,
  markdownViewMode,
  onSwitchToMarkdownDoc,
  onSwitchToMarkdownSplit,
  onVimModeChange,
  onCursorChange,
  followingPeerId = null,
  followedPeer = null,
  jumpToSelfSeq = 0,
  onStopFollowing,
  onJumpToMyCursor,
}: CodeEditorProps) {
  const { locale, t } = useI18n();
  const editorBodyRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [lineCount, setLineCount] = useState(1);
  const [byteCount, setByteCount] = useState(0);
  const [ownCursorOutOfView, setOwnCursorOutOfView] = useState(false);
  const lastJumpToSelfSeqRef = useRef(jumpToSelfSeq);
  const [derivedMdFilename, setDerivedMdFilename] = useState(() =>
    language === 'markdown' ? deriveMarkdownFilenameFromSource(session.getCode()) : '',
  );
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const [showDrawings, setShowDrawings] = useState(true);
  const [whiteboardMode, setWhiteboardMode] = useState(false);
  const [scrollOffset, setScrollOffset] = useState({ left: 0, top: 0 });
  const [contentMetrics, setContentMetrics] = useState<DrawingContentMetrics>(DEFAULT_CONTENT_METRICS);
  const [distinctCodeAuthors, setDistinctCodeAuthors] = useState(0);
  const latestAuthorLinesRef = useRef<Map<number, LineAuthorAttribution>>(new Map());
  const [hoveredAuthorLine, setHoveredAuthorLine] = useState<{
    lineNo: number;
    top: number;
    left: number;
    attribution: LineAuthorAttribution;
  } | null>(null);
  const drawingToolState = useDrawingToolState(userColor, drawMode && !readOnly);
  const showAuthorGutter = resolveAuthorBarsVisible(authorBarsPref, distinctCodeAuthors, peerCount);
  const initialMarkdownSyncRef = useRef(initialMarkdownSync);
  initialMarkdownSyncRef.current = initialMarkdownSync;

  const measureContentMetrics = () => {
    const wrapper = editorBodyRef.current;
    const view = viewRef.current;
    if (!wrapper || !view) return;
    const wrapperRect = wrapper.getBoundingClientRect();
    const contentEl = view.contentDOM;
    const contentRect = contentEl.getBoundingClientRect();
    const firstLine = contentEl.querySelector('.cm-line') as HTMLElement | null;
    const linePadLeft = firstLine
      ? Number.parseFloat(window.getComputedStyle(firstLine).paddingLeft) || 0
      : 0;
    const originLeft =
      Math.round(
        (contentRect.left - wrapperRect.left + view.scrollDOM.scrollLeft + linePadLeft) * 10,
      ) / 10;
    const originTop =
      Math.round((view.documentTop - wrapperRect.top + view.scrollDOM.scrollTop) * 10) / 10;
    const charW = view.defaultCharacterWidth;
    const lineH = view.defaultLineHeight;
    const scaleX =
      charW > 2 && Number.isFinite(charW) ? charW / CANONICAL_CODE_CHAR_WIDTH : 1;
    const scaleY =
      lineH > 6 && Number.isFinite(lineH) ? lineH / CANONICAL_CODE_LINE_HEIGHT : 1;

    // Track exact logical line vertical blocks so soft-wrapped lines (`Wrap: on`) align 1:1
    const doc = view.state.doc;
    const trackedLines = Math.min(doc.lines, 2000);
    const lineTops: number[] = [];
    let lastBottom = 0;
    for (let i = 1; i <= trackedLines; i += 1) {
      const block = view.lineBlockAt(doc.line(i).from);
      lineTops.push(Math.round(block.top * 10) / 10);
      lastBottom = Math.round(block.bottom * 10) / 10;
    }
    lineTops.push(lastBottom);

    setContentMetrics((prev) => {
      const sameBasics =
        Math.abs(prev.originLeft - originLeft) <= 0.2 &&
        Math.abs(prev.originTop - originTop) <= 0.2 &&
        Math.abs(prev.scaleX - scaleX) <= 0.002 &&
        Math.abs(prev.scaleY - scaleY) <= 0.002;
      const sameLines =
        Boolean(prev.lineTops) &&
        prev.lineTops!.length === lineTops.length &&
        prev.lineTops!.every((v, idx) => Math.abs(v - lineTops[idx]) <= 0.2);
      if (sameBasics && sameLines) {
        return prev;
      }
      return { originLeft, originTop, scaleX, scaleY, lineTops };
    });
  };
  const measureContentMetricsRef = useRef(measureContentMetrics);
  measureContentMetricsRef.current = measureContentMetrics;

  const { copied: codeCopied, trigger: handleCopy } = useCopyFeedback(onCopyCode);

  const onRunRef = useRef(onRun);
  const onClearRef = useRef(onClear);
  const onVimModeChangeRef = useRef(onVimModeChange);
  const onCursorChangeRef = useRef(onCursorChange);
  const onSplitCursorSyncRef = useRef(onSplitCursorSync);
  const markdownViewModeRef = useRef(markdownViewMode);
  const applyingSplitCursorRef = useRef(false);
  const splitCursorEmitRafRef = useRef<number | null>(null);
  const relativeRef = useRef(settings.relativeLineNumbers);
  const lineNumbersRef = useRef(settings.lineNumbers);

  onRunRef.current = onRun;
  onClearRef.current = onClear;
  onVimModeChangeRef.current = onVimModeChange;
  onCursorChangeRef.current = onCursorChange;
  onSplitCursorSyncRef.current = onSplitCursorSync;
  markdownViewModeRef.current = markdownViewMode;
  relativeRef.current = settings.relativeLineNumbers;
  lineNumbersRef.current = settings.lineNumbers;

  const compartmentsRef = useRef({
    vim: new Compartment(),
    lang: new Compartment(),
    theme: new Compartment(),
    gutter: new Compartment(),
    wrap: new Compartment(),
    tabSize: new Compartment(),
    readOnly: new Compartment(),
  });

  // Track Y.UndoManager stack state for visible Undo/Redo controls
  useEffect(() => {
    session.ensureUndoManagerActive();
    const um = session.undoManager;
    const syncStacks = () => {
      setCanUndo(um.undoStack.length > 0);
      setCanRedo(um.redoStack.length > 0);
    };
    syncStacks();
    um.on('stack-item-added', syncStacks);
    um.on('stack-item-popped', syncStacks);
    um.on('stack-cleared', syncStacks);
    return () => {
      um.off('stack-item-added', syncStacks);
      um.off('stack-item-popped', syncStacks);
      um.off('stack-cleared', syncStacks);
    };
  }, [session]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const c = compartmentsRef.current;
    let lastActiveLine = 1;

    const initialDoc = session.yText.toString();
    setLineCount(Math.max(1, initialDoc.split('\n').length));
    setByteCount(new TextEncoder().encode(initialDoc).byteLength);
    if (language === 'markdown') {
      setDerivedMdFilename(deriveMarkdownFilenameFromSource(initialDoc));
    }

    const state = EditorState.create({
      doc: initialDoc,
      extensions: [
        c.vim.of(settings.vimEnabled ? vim() : []),
        createAuthorAttributionGutter(),
        c.gutter.of(buildGutterExtension(settings.lineNumbers, settings.relativeLineNumbers)),
        foldGutter(),
        highlightSpecialChars(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        highlightSelectionMatches(),
        Prec.high(
          keymap.of([
            {
              key: 'Mod-Enter',
              run: () => {
                onRunRef.current();
                return true;
              },
            },
            {
              key: 'Mod-k',
              run: () => {
                onClearRef.current();
                return true;
              },
            },
            ...yUndoManagerKeymap,
          ]),
        ),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...foldKeymap,
          ...completionKeymap,
          indentWithTab,
        ]),
        c.lang.of(getLanguageExtension(language)),
        c.theme.of(createPrimerEditorTheme(settings.theme)),
        c.wrap.of(settings.lineWrap ? EditorView.lineWrapping : []),
        c.tabSize.of([
          EditorState.tabSize.of(settings.tabSize),
          indentUnit.of(' '.repeat(settings.tabSize)),
        ]),
        c.readOnly.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
        yCollab(session.yText, session.awareness, {
          undoManager: session.undoManager,
        }),
        createDocMirrorSelectionsExtension(session),
        splitSyncedCursorField,
        EditorView.updateListener.of((update) => {
          if (update.geometryChanged || update.docChanged) {
            measureContentMetricsRef.current();
          }
          if (update.docChanged) {
            const text = update.state.doc.toString();
            setLineCount(update.state.doc.lines);
            setByteCount(new TextEncoder().encode(text).byteLength);
            if (language === 'markdown') {
              setDerivedMdFilename(deriveMarkdownFilenameFromSource(text));
            }
          }
          if (update.focusChanged && update.view.hasFocus) {
            queueMicrotask(() => {
              const currentView = viewRef.current;
              if (currentView && currentView.state.field(splitSyncedCursorField).size > 0) {
                currentView.dispatch({
                  effects: setSplitSyncedCursorEffect.of(null),
                });
              }
            });
            if (
              markdownViewModeRef.current === 'split' &&
              onSplitCursorSyncRef.current &&
              !applyingSplitCursorRef.current
            ) {
              const sel = update.state.selection.main;
              onSplitCursorSyncRef.current(sel.anchor, sel.head);
            }
          }
          if (update.selectionSet || update.docChanged) {
            const sel = update.state.selection.main;
            const head = sel.head;
            const line = update.state.doc.lineAt(head);
            onCursorChangeRef.current({
              line: line.number,
              col: head - line.from + 1,
            });
            if (
              markdownViewModeRef.current === 'split' &&
              onSplitCursorSyncRef.current &&
              update.view.hasFocus &&
              !applyingSplitCursorRef.current
            ) {
              const anchorOffset = sel.anchor;
              const headOffset = sel.head;
              if (splitCursorEmitRafRef.current !== null) {
                window.cancelAnimationFrame(splitCursorEmitRafRef.current);
              }
              splitCursorEmitRafRef.current = window.requestAnimationFrame(() => {
                splitCursorEmitRafRef.current = null;
                const currentView = viewRef.current;
                if (
                  currentView &&
                  currentView.hasFocus &&
                  markdownViewModeRef.current === 'split'
                ) {
                  onSplitCursorSyncRef.current?.(anchorOffset, headOffset);
                }
              });
            }
            try {
              const scrollerEl = update.view.scrollDOM;
              if (scrollerEl.scrollHeight <= scrollerEl.clientHeight + 24) {
                setOwnCursorOutOfView((prev) => (prev ? false : prev));
              } else {
                const block = update.view.lineBlockAt(head);
                const isOut =
                  block.bottom < scrollerEl.scrollTop + 8 ||
                  block.top > scrollerEl.scrollTop + scrollerEl.clientHeight - 8;
                setOwnCursorOutOfView((prev) => (prev === isOut ? prev : isOut));
              }
            } catch {
              // ignore transient geometry
            }
            const anchorPos = Y.createRelativePositionFromTypeIndex(session.yText, sel.anchor);
            const headPos = Y.createRelativePositionFromTypeIndex(session.yText, sel.head);
            const prevCursor = session.awareness.getLocalState()?.cursor as
              | { anchor?: Y.RelativePosition; head?: Y.RelativePosition }
              | undefined;
            const prevAnchor = prevCursor?.anchor
              ? Y.createRelativePositionFromJSON(prevCursor.anchor)
              : null;
            const prevHead = prevCursor?.head
              ? Y.createRelativePositionFromJSON(prevCursor.head)
              : null;
            if (
              !prevAnchor ||
              !prevHead ||
              !Y.compareRelativePositions(prevAnchor, anchorPos) ||
              !Y.compareRelativePositions(prevHead, headPos)
            ) {
              session.awareness.setLocalStateField('cursor', {
                anchor: anchorPos,
                head: headPos,
              });
            }
            if (
              relativeRef.current &&
              lineNumbersRef.current &&
              line.number !== lastActiveLine
            ) {
              lastActiveLine = line.number;
              queueMicrotask(() => {
                viewRef.current?.dispatch({
                  effects: c.gutter.reconfigure(buildGutterExtension(true, true)),
                });
              });
            } else {
              lastActiveLine = line.number;
            }
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: container });
    viewRef.current = view;

    const mdSync = initialMarkdownSyncRef.current;
    let initialAnchorIdx = 0;
    let initialHeadIdx = 0;
    let syncRaf1: number | null = null;
    let syncRaf2: number | null = null;

    if (mdSync && view.state.doc.length > 0) {
      const docLen = view.state.doc.length;
      initialAnchorIdx = Math.max(0, Math.min(mdSync.anchorOffset, docLen));
      initialHeadIdx = Math.max(0, Math.min(mdSync.headOffset, docLen));
      view.dispatch({
        selection: { anchor: initialAnchorIdx, head: initialHeadIdx },
      });
      const syncedLine = view.state.doc.lineAt(initialHeadIdx);
      onCursorChangeRef.current({
        line: syncedLine.number,
        col: initialHeadIdx - syncedLine.from + 1,
      });
      if (!readOnly) {
        view.focus();
      }
      syncRaf1 = window.requestAnimationFrame(() => {
        syncRaf2 = window.requestAnimationFrame(() => {
          const scrollerEl = view.scrollDOM;
          const clientH = scrollerEl.clientHeight;
          const maxScroll = Math.max(0, scrollerEl.scrollHeight - clientH);
          if (clientH <= 0 || maxScroll <= 0) return;
          try {
            if (mdSync.cursorViewportRatio !== null) {
              const block = view.lineBlockAt(Math.min(initialHeadIdx, view.state.doc.length));
              scrollerEl.scrollTop = Math.max(
                0,
                Math.min(maxScroll, Math.round(block.top - mdSync.cursorViewportRatio * clientH)),
              );
            } else {
              const topPos = Math.max(0, Math.min(mdSync.topOffset, view.state.doc.length));
              const block = view.lineBlockAt(topPos);
              scrollerEl.scrollTop = Math.max(0, Math.min(maxScroll, Math.round(block.top)));
            }
          } catch {
            scrollerEl.scrollTop = Math.round(mdSync.scrollRatio * maxScroll);
          }
        });
      });
    }

    const initialAnchorRel = Y.createRelativePositionFromTypeIndex(session.yText, initialAnchorIdx);
    const initialHeadRel = Y.createRelativePositionFromTypeIndex(session.yText, initialHeadIdx);
    session.awareness.setLocalStateField('cursor', {
      anchor: initialAnchorRel,
      head: initialHeadRel,
    });

    const scroller = view.scrollDOM;
    const handleScroll = () => {
      setScrollOffset({ left: scroller.scrollLeft, top: scroller.scrollTop });
    };
    scroller.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();

    const rafId = window.requestAnimationFrame(() => measureContentMetricsRef.current());
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => measureContentMetricsRef.current());
      if (editorBodyRef.current) resizeObserver.observe(editorBodyRef.current);
      resizeObserver.observe(view.contentDOM);
      const gutters = view.dom.querySelector('.cm-gutters');
      if (gutters) resizeObserver.observe(gutters);
    }
    let fontsCancelled = false;
    void document.fonts?.ready.then(() => {
      if (!fontsCancelled) measureContentMetricsRef.current();
    });

    view.focus();

    return () => {
      fontsCancelled = true;
      if (splitCursorEmitRafRef.current !== null) {
        window.cancelAnimationFrame(splitCursorEmitRafRef.current);
        splitCursorEmitRafRef.current = null;
      }
      if (syncRaf1 !== null) window.cancelAnimationFrame(syncRaf1);
      if (syncRaf2 !== null) window.cancelAnimationFrame(syncRaf2);
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      scroller.removeEventListener('scroll', handleScroll);
      const prevCursor = session.awareness.getLocalState()?.cursor as
        | { anchor?: unknown }
        | null
        | undefined;
      if (prevCursor?.anchor) {
        try {
          const abs = Y.createAbsolutePositionFromRelativePosition(
            Y.createRelativePositionFromJSON(prevCursor.anchor),
            session.doc,
          );
          if (abs?.type === session.yText) {
            session.awareness.setLocalStateField('cursor', null);
          }
        } catch {
          // ignore
        }
      }
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.lang.reconfigure(getLanguageExtension(language)),
    });
  }, [language]);

  // Live cursor & scroll sync from Preview -> Source when Markdown is in Split mode
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (language !== 'markdown' || markdownViewMode !== 'split') {
      if (view.state.field(splitSyncedCursorField).size > 0) {
        view.dispatch({
          effects: setSplitSyncedCursorEffect.of(null),
        });
      }
      return;
    }
    if (!splitCursorSync || splitCursorSync.origin !== 'doc') return;
    if (view.hasFocus) return;

    const docLen = view.state.doc.length;
    const anchor = Math.max(0, Math.min(splitCursorSync.anchorOffset, docLen));
    const head = Math.max(0, Math.min(splitCursorSync.headOffset, docLen));

    applyingSplitCursorRef.current = true;
    try {
      view.dispatch({
        selection: { anchor, head },
        effects: [
          setSplitSyncedCursorEffect.of({ anchor, head }),
          EditorView.scrollIntoView(head, { y: 'nearest', yMargin: 48 }),
        ],
      });
    } finally {
      applyingSplitCursorRef.current = false;
    }
  }, [language, markdownViewMode, splitCursorSync]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.theme.reconfigure(createPrimerEditorTheme(settings.theme)),
    });
  }, [settings.theme]);

  // Single deduplicated Vim mode effect (handles both mount and toggles)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.vim.reconfigure(settings.vimEnabled ? vim() : []),
    });

    if (!settings.vimEnabled) {
      onVimModeChangeRef.current('OFF');
      return;
    }

    const cm = getCM(view);
    if (!cm) {
      onVimModeChangeRef.current('NORMAL');
      return;
    }
    const handler = (event: { mode?: string; subMode?: string }) => {
      // Seal Y.UndoManager capture group on Vim mode transitions so each
      // Insert session (`i...<Esc>`) undoes cleanly as a single atomic `u` step.
      session.undoManager.stopCapturing();
      onVimModeChangeRef.current(parseVimMode(event.mode, event.subMode));
    };
    cm.on('vim-mode-change', handler);
    onVimModeChangeRef.current('NORMAL');
    return () => {
      cm.off('vim-mode-change', handler);
    };
  }, [session, settings.vimEnabled]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.gutter.reconfigure(
        buildGutterExtension(settings.lineNumbers, settings.relativeLineNumbers),
      ),
    });
    const rafId = window.requestAnimationFrame(() => measureContentMetricsRef.current());
    return () => window.cancelAnimationFrame(rafId);
  }, [settings.lineNumbers, settings.relativeLineNumbers]);

  // Live-sync multi-author per-line color bars in CodeMirror gutter
  useEffect(() => {
    let rafId: number | null = null;
    const syncAuthorGutter = () => {
      const view = viewRef.current;
      if (!view) return;
      const { lines, distinctAuthors } = computeYTextLineAttributions(
        session.yText,
        (cid) => session.resolveAuthorByClientId(cid),
        (cid, clock) => session.getItemEditOrder(cid, clock),
      );
      latestAuthorLinesRef.current = lines;
      setDistinctCodeAuthors(distinctAuthors);
      const visible = resolveAuthorBarsVisible(authorBarsPref, distinctAuthors, peerCount);
      if (!visible) {
        setHoveredAuthorLine(null);
      }
      view.dispatch({
        effects: setAuthorGutterEffect.of({ lines, visible, locale }),
      });
    };
    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        syncAuthorGutter();
      });
    };
    schedule();
    session.yText.observe(schedule);
    session.yAuthors.observe(schedule);
    session.awareness.on('change', schedule);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      session.yText.unobserve(schedule);
      session.yAuthors.unobserve(schedule);
      session.awareness.off('change', schedule);
    };
  }, [authorBarsPref, locale, peerCount, session]);

  // Show rich multi-author popover when hovering a CodeMirror gutter color bar
  useEffect(() => {
    const body = editorBodyRef.current;
    if (!body || !showAuthorGutter) {
      setHoveredAuthorLine(null);
      return;
    }
    const handlePointerOver = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('.cm-author-bar[data-author-line]');
      if (!target) {
        setHoveredAuthorLine(null);
        return;
      }
      const lineNo = Number(target.dataset.authorLine);
      if (!Number.isFinite(lineNo)) return;
      const attr = latestAuthorLinesRef.current.get(lineNo);
      if (!attr) return;
      const bodyRect = body.getBoundingClientRect();
      const barRect = target.getBoundingClientRect();
      setHoveredAuthorLine({
        lineNo,
        top: Math.max(4, Math.min(bodyRect.height - 76, Math.round(barRect.top - bodyRect.top))),
        left: Math.round(barRect.right - bodyRect.left + 8),
        attribution: attr,
      });
    };
    const handlePointerLeave = () => {
      setHoveredAuthorLine(null);
    };
    body.addEventListener('pointerover', handlePointerOver);
    body.addEventListener('pointerleave', handlePointerLeave);
    return () => {
      body.removeEventListener('pointerover', handlePointerOver);
      body.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, [showAuthorGutter]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.wrap.reconfigure(
        settings.lineWrap ? EditorView.lineWrapping : [],
      ),
    });
    const rafId = window.requestAnimationFrame(() => measureContentMetricsRef.current());
    return () => window.cancelAnimationFrame(rafId);
  }, [settings.lineWrap]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.tabSize.reconfigure([
        EditorState.tabSize.of(settings.tabSize),
        indentUnit.of(' '.repeat(settings.tabSize)),
      ]),
    });
  }, [settings.tabSize]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.readOnly.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [readOnly]);

  // Track whether own cursor is scrolled out of view in CodeMirror
  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      setOwnCursorOutOfView(false);
      return;
    }
    const scroller = view.scrollDOM;
    if (scroller.scrollHeight <= scroller.clientHeight + 24) {
      setOwnCursorOutOfView((prev) => (prev ? false : prev));
      return;
    }
    try {
      const head = Math.min(view.state.selection.main.head, view.state.doc.length);
      const block = view.lineBlockAt(head);
      const isOut =
        block.bottom < scroller.scrollTop + 8 ||
        block.top > scroller.scrollTop + scroller.clientHeight - 8;
      setOwnCursorOutOfView((prev) => (prev === isOut ? prev : isOut));
    } catch {
      // ignore
    }
  }, [scrollOffset, lineCount]);

  // Quick jump back to user's own cursor position in CodeMirror
  useEffect(() => {
    if (jumpToSelfSeq === lastJumpToSelfSeqRef.current) return;
    lastJumpToSelfSeqRef.current = jumpToSelfSeq;
    const view = viewRef.current;
    if (!view) return;
    const head = Math.min(view.state.selection.main.head, view.state.doc.length);
    view.dispatch({
      effects: EditorView.scrollIntoView(head, { y: 'center' }),
    });
    if (!readOnly) {
      view.focus();
    }
    setOwnCursorOutOfView(false);
  }, [jumpToSelfSeq, readOnly]);

  // Follow a selected collaborator's live cursor AND live drawing pointer/strokes in Code / Raw Source mode
  const contentMetricsRef = useRef(contentMetrics);
  contentMetricsRef.current = contentMetrics;

  useEffect(() => {
    if (followingPeerId === null) return;
    const view = viewRef.current;
    if (!view) return;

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

    const resolvePeerOffset = (): number | null => {
      const state = session.awareness.getStates().get(followingPeerId) as
        | {
            cursor?: { head?: unknown } | null;
            mdSourceCursor?: { head?: unknown } | null;
          }
        | undefined;
      if (!state) return null;
      const offset =
        tryResolveYTextOffset(state.cursor?.head) ??
        tryResolveYTextOffset(state.mdSourceCursor?.head);
      if (offset === null) return null;
      return Math.max(0, Math.min(offset, view.state.doc.length));
    };

    let rafId: number | null = null;
    const followPeerNow = (forceCenter: boolean) => {
      // 1. Prioritize live drawing cursor / active drawing stroke when peer is drawing
      const peerState = session.awareness.getStates().get(followingPeerId) as
        | Record<string, unknown>
        | undefined;
      const peerDrawing = extractPeerDrawingPoint(peerState);
      if (peerDrawing) {
        setShowDrawings(true);
        const scroller = view.scrollDOM;
        const metrics = contentMetricsRef.current;
        const contentY = metrics.originTop + mapDocYToLocalY(peerDrawing.point.y, metrics);
        const clientH = scroller.clientHeight;
        if (clientH > 0) {
          const outOfComfortZone =
            forceCenter ||
            contentY < scroller.scrollTop + clientH * 0.16 ||
            contentY > scroller.scrollTop + clientH * 0.82;
          if (outOfComfortZone) {
            const desiredTop = Math.max(0, Math.round(contentY - clientH * 0.4));
            if (Math.abs(scroller.scrollTop - desiredTop) > 4) {
              scroller.scrollTo({
                top: desiredTop,
                behavior: peerDrawing.isDrawing && !forceCenter ? 'auto' : 'smooth',
              });
            }
          }
        }
        return;
      }

      // 2. Otherwise follow peer's text cursor
      const offset = resolvePeerOffset();
      if (offset === null) return;
      try {
        const scroller = view.scrollDOM;
        const block = view.lineBlockAt(offset);
        const outOfComfortZone =
          forceCenter ||
          block.top < scroller.scrollTop + scroller.clientHeight * 0.16 ||
          block.bottom > scroller.scrollTop + scroller.clientHeight * 0.82;
        if (outOfComfortZone) {
          view.dispatch({
            effects: EditorView.scrollIntoView(offset, { y: 'center' }),
          });
        }
      } catch {
        // ignore transient view geometry
      }
    };

    const scheduleFollow = (forceCenter: boolean) => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        followPeerNow(forceCenter);
      });
    };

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

    const stopOnUserInteraction = () => {
      onStopFollowing?.();
    };
    const scroller = view.scrollDOM;
    const contentDom = view.contentDOM;

    session.awareness.on('change', handleAwarenessChange);
    scroller.addEventListener('wheel', stopOnUserInteraction, { passive: true });
    scroller.addEventListener('touchstart', stopOnUserInteraction, { passive: true });
    contentDom.addEventListener('pointerdown', stopOnUserInteraction);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      session.awareness.off('change', handleAwarenessChange);
      scroller.removeEventListener('wheel', stopOnUserInteraction);
      scroller.removeEventListener('touchstart', stopOnUserInteraction);
      contentDom.removeEventListener('pointerdown', stopOnUserInteraction);
    };
  }, [followingPeerId, onStopFollowing, session]);

  const handleUndo = () => {
    if (readOnly || !canUndo) return;
    session.undoManager.undo();
    viewRef.current?.focus();
  };

  const handleRedo = () => {
    if (readOnly || !canRedo) return;
    session.undoManager.redo();
    viewRef.current?.focus();
  };

  const activeFilename =
    displayFilename ||
    (language === 'markdown'
      ? derivedMdFilename || deriveMarkdownFilenameFromSource(session.getCode())
      : LANGUAGE_META[language].filename);

  const handleDownloadCode = () => {
    const content = session.getCode();
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFilename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const formattedSize =
    byteCount < 1024 ? `${byteCount} B` : `${(byteCount / 1024).toFixed(1)} KB`;

  return (
    <div className="flex flex-1 min-h-0 flex-col">
      {/* GitHub Primer Blob Header (40px — aligns seamlessly with right pane UnderlineNav) */}
      <div className="flex h-[40px] shrink-0 items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3">
        <div className="flex items-center gap-2 min-w-0 text-[12.5px]">
          <FileCode2
            className="h-4 w-4 shrink-0 text-[var(--fg-muted)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="font-mono font-semibold text-[var(--fg-default)] truncate">
            {activeFilename}
          </span>
          <span className="hidden @[360px]:inline text-[var(--fg-subtle)]" aria-hidden="true">
            ·
          </span>
          <span className="hidden @[360px]:inline text-[12px] text-[var(--fg-muted)] tabular-nums whitespace-nowrap">
            {lineCount} {lineCount === 1 ? 'line' : 'lines'}
          </span>
          <span className="hidden @[460px]:inline text-[var(--fg-subtle)]" aria-hidden="true">
            ·
          </span>
          <span className="hidden @[460px]:inline text-[12px] text-[var(--fg-muted)] tabular-nums whitespace-nowrap">
            {formattedSize}
          </span>
          {readOnly && (
            <Badge variant="attention" className="ml-1">
              <Eye className="h-3 w-3" aria-hidden="true" />
              <span>{t('editor.readOnly')}</span>
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {language === 'markdown' && onSwitchToMarkdownDoc && markdownViewMode !== 'split' && (
            <div
              className="inline-flex h-[24px] items-center rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] p-0.5 text-[11px]"
              role="group"
              aria-label="Markdown editor mode"
            >
              <button
                type="button"
                aria-pressed="false"
                onClick={() => {
                  let sync: MarkdownViewSyncState | undefined;
                  const view = viewRef.current;
                  if (view) {
                    try {
                      const sel = view.state.selection.main;
                      const scroller = view.scrollDOM;
                      const clientH = scroller.clientHeight;
                      const maxScroll = Math.max(0, scroller.scrollHeight - clientH);
                      const scrollRatio =
                        maxScroll > 0
                          ? Math.max(0, Math.min(1, scroller.scrollTop / maxScroll))
                          : 0;
                      let cursorViewportRatio: number | null = null;
                      const headBlock = view.lineBlockAt(sel.head);
                      if (
                        clientH > 0 &&
                        headBlock.bottom >= scroller.scrollTop &&
                        headBlock.top <= scroller.scrollTop + clientH
                      ) {
                        cursorViewportRatio = Math.max(
                          0.04,
                          Math.min(0.92, (headBlock.top - scroller.scrollTop) / clientH),
                        );
                      }
                      const topOffset = view.lineBlockAtHeight(scroller.scrollTop).from;
                      sync = {
                        anchorOffset: sel.anchor,
                        headOffset: sel.head,
                        topOffset,
                        scrollRatio,
                        cursorViewportRatio,
                        seq: 0,
                      };
                    } catch {
                      // ignore transient view geometry errors
                    }
                  }
                  session.undoManager.stopCapturing();
                  onSwitchToMarkdownDoc(sync);
                }}
                className="rounded-[4px] px-2 py-0.5 font-medium text-[var(--fg-muted)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
              >
                {t('editor.doc')}
              </button>
              {onSwitchToMarkdownSplit && (
                <button
                  type="button"
                  data-testid="md-mode-split"
                  aria-pressed="false"
                  onClick={onSwitchToMarkdownSplit}
                  className="rounded-[4px] px-2 py-0.5 font-medium text-[var(--fg-muted)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
                >
                  {t('editor.split')}
                </button>
              )}
              <button
                type="button"
                aria-pressed="true"
                className="rounded-[4px] bg-[var(--accent-subtle)] px-2 py-0.5 font-semibold text-[var(--accent-fg)] cursor-default"
              >
                {t('editor.source')}
              </button>
            </div>
          )}
          {!readOnly && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="toggle"
                    size="sm"
                    aria-pressed={drawMode}
                    onClick={() => {
                      setDrawMode((prev) => {
                        const next = !prev;
                        if (next) setShowDrawings(true);
                        return next;
                      });
                    }}
                    className="h-[26px] px-2 text-[12px]"
                  >
                    <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">{t('editor.draw')}</span>
                    {drawings.length > 0 && (
                      <Badge variant="counter" className="tabular-nums">
                        {drawings.length}
                      </Badge>
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('editor.drawCodeTooltip')}</TooltipContent>
              </Tooltip>

              {drawings.length > 0 && !drawMode && (
                <>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setShowDrawings((v) => !v)}
                        aria-label={
                          showDrawings ? t('editor.hideAnnotations') : t('editor.showAnnotations')
                        }
                      >
                        {showDrawings ? (
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5 text-[var(--fg-subtle)]" aria-hidden="true" />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {showDrawings ? t('editor.hideAnnotations') : t('editor.showAnnotations')}
                    </TooltipContent>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => session.clearDrawings()}
                        aria-label={t('draw.clear')}
                        className="text-[var(--danger-fg)] hover:text-[var(--danger-fg)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t('draw.clear')}</TooltipContent>
                  </Tooltip>
                </>
              )}

              <Separator orientation="vertical" className="mx-0.5 h-4" />

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleUndo}
                    disabled={!canUndo}
                    aria-label={t('editor.undo')}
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
                    onClick={handleRedo}
                    disabled={!canRedo}
                    aria-label={t('editor.redo')}
                  >
                    <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('editor.redo')}</TooltipContent>
              </Tooltip>

              <Separator orientation="vertical" className="mx-0.5 h-4" />
            </>
          )}

          {readOnly && drawings.length > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowDrawings((v) => !v)}
                  aria-label={
                    showDrawings ? t('editor.hideAnnotations') : t('editor.showAnnotations')
                  }
                >
                  {showDrawings ? (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-[var(--fg-subtle)]" aria-hidden="true" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {showDrawings ? t('editor.hideAnnotations') : t('editor.showAnnotations')}
              </TooltipContent>
            </Tooltip>
          )}

          {onToggleAuthorBars && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={showAuthorGutter ? 'toggle' : 'ghost'}
                  size="icon"
                  aria-pressed={showAuthorGutter}
                  onClick={() => onToggleAuthorBars(showAuthorGutter)}
                  aria-label={showAuthorGutter ? t('author.toggleHide') : t('author.toggleShow')}
                  className="h-[26px] w-[26px]"
                >
                  <AuthorBarsIcon className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {showAuthorGutter ? t('author.toggleHide') : t('author.toggleShow')}
              </TooltipContent>
            </Tooltip>
          )}

          {onToggleWrap && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="toggle"
                  size="icon"
                  aria-pressed={settings.lineWrap}
                  onClick={onToggleWrap}
                  aria-label={
                    settings.lineWrap ? t('editor.softWrapOnTooltip') : t('editor.softWrapOffTooltip')
                  }
                  className="h-[26px] w-[26px]"
                >
                  <WrapText className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {settings.lineWrap ? t('editor.softWrapOnTooltip') : t('editor.softWrapOffTooltip')}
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
                onClick={handleDownloadCode}
                aria-label={t('editor.download', { filename: activeFilename })}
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
                aria-label={t('editor.copyCode')}
              >
                {codeCopied ? (
                  <Check className="h-3.5 w-3.5 text-[var(--success-fg)]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('editor.copyCode')}</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <DrawingToolbar
        session={session}
        strokesCount={drawings.length}
        active={drawMode && !readOnly}
        whiteboard={whiteboardMode}
        readOnly={readOnly}
        toolState={drawingToolState}
        onToggleWhiteboard={() => setWhiteboardMode((v) => !v)}
        onExitDrawMode={() => {
          setDrawMode(false);
          setWhiteboardMode(false);
          viewRef.current?.focus();
        }}
      />

      <div ref={editorBodyRef} className="relative flex-1 min-h-0 w-full overflow-hidden">
        <div
          className="h-full w-full overflow-hidden"
          ref={containerRef}
          aria-label="Collaborative code editor"
        />
        {hoveredAuthorLine && showAuthorGutter && (
          <AuthorAttributionPopover
            attribution={hoveredAuthorLine.attribution}
            top={hoveredAuthorLine.top}
            left={hoveredAuthorLine.left}
          />
        )}
        <DrawingOverlay
          session={session}
          strokes={drawings}
          active={drawMode && !readOnly}
          visible={showDrawings}
          whiteboard={whiteboardMode}
          readOnly={readOnly}
          userName={userName}
          userColor={userColor}
          scrollOffset={scrollOffset}
          contentMetrics={contentMetrics}
          toolState={drawingToolState}
          onScrollCanvas={(dx, dy) => {
            viewRef.current?.scrollDOM.scrollBy({ left: dx, top: dy });
          }}
          onToggleWhiteboard={() => setWhiteboardMode((v) => !v)}
          onExitDrawMode={() => {
            setDrawMode(false);
            setWhiteboardMode(false);
            viewRef.current?.focus();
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
    </div>
  );
}
