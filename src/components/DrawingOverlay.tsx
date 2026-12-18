import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Eraser,
  Hand,
  Highlighter,
  LayoutGrid,
  PenTool,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/hooks/useI18n';
import type { CollabSession } from '@/lib/collab';
import type { TranslationKey } from '@/lib/i18n';
import { randomId } from '@/lib/crypto';
import { sanitizeDisplayName, sanitizeHexColor } from '@/lib/defaults';
import {
  AUTHOR_LABEL_AUTO_HIDE_MS,
  DEFAULT_CONTENT_METRICS,
  DRAWING_WIDTHS,
  appendPointSimplified,
  buildColorPalette,
  computeArrowHead,
  encodeCompactDrawingDraft,
  findAuthorLabelAtPoint,
  getAuthorLabelRemainingMs,
  getStrokeLabelAnchor,
  hitTestStroke,
  hitTestStrokeSegment,
  pointsToSvgPath,
  projectDocPointToLocal,
  resolveStrokeSeenAt,
  sanitizeDrawingStroke,
  selectStrokeAuthorLabels,
  viewportToDocPoint,
  type DrawingContentMetrics,
} from '@/lib/drawing';
import type { DrawingPoint, DrawingStroke, DrawingTool } from '@/types';

export type DrawingToolMode = DrawingTool | 'pan';

export interface DrawingToolState {
  palette: ReturnType<typeof buildColorPalette>;
  tool: DrawingToolMode;
  lastDrawTool: DrawingTool;
  setTool: (next: DrawingToolMode) => void;
  color: string;
  selectColor: (hex: string, isUserColor: boolean) => void;
  width: number;
  setWidth: (w: number) => void;
  toolbarCollapsed: boolean;
  setToolbarCollapsed: (collapsed: boolean) => void;
}

export function useDrawingToolState(userColor: string, active: boolean): DrawingToolState {
  const palette = useMemo(() => buildColorPalette(userColor), [userColor]);
  const [tool, setToolState] = useState<DrawingToolMode>('pen');
  const [lastDrawTool, setLastDrawTool] = useState<DrawingTool>('pen');
  const [color, setColor] = useState<string>(() => sanitizeHexColor(userColor).toLowerCase());
  const [customColorPicked, setCustomColorPicked] = useState(false);
  const [width, setWidth] = useState<number>(DRAWING_WIDTHS[1].value);
  const [toolbarCollapsed, setToolbarCollapsed] = useState(false);

  // Follow userColor by default unless the user explicitly picked another swatch
  useEffect(() => {
    if (!customColorPicked) {
      setColor(sanitizeHexColor(userColor).toLowerCase());
    }
  }, [customColorPicked, userColor]);

  // Reset collapsed/pan state when freshly entering Draw mode so user can draw right away
  const prevActiveRef = useRef(active);
  useEffect(() => {
    if (active && !prevActiveRef.current) {
      setToolbarCollapsed(false);
      setToolState((cur) => (cur === 'pan' ? lastDrawTool : cur));
    }
    prevActiveRef.current = active;
  }, [active, lastDrawTool]);

  const setTool = useCallback((next: DrawingToolMode) => {
    setToolState(next);
    if (next !== 'pan') {
      setLastDrawTool(next);
    }
  }, []);

  const selectColor = useCallback(
    (hex: string, isUserColor: boolean) => {
      setColor(hex);
      setCustomColorPicked(!isUserColor);
      setToolState((cur) => (cur === 'eraser' || cur === 'pan' ? 'pen' : cur));
      setLastDrawTool((cur) => (cur === 'eraser' ? 'pen' : cur));
    },
    [],
  );

  return {
    palette,
    tool,
    lastDrawTool,
    setTool,
    color,
    selectColor,
    width,
    setWidth,
    toolbarCollapsed,
    setToolbarCollapsed,
  };
}

interface DrawingToolbarProps {
  session: CollabSession;
  strokesCount: number;
  active: boolean;
  whiteboard: boolean;
  readOnly: boolean;
  toolState: DrawingToolState;
  onToggleWhiteboard: () => void;
  onExitDrawMode: () => void;
}

interface DrawingOverlayProps {
  session: CollabSession;
  strokes: DrawingStroke[];
  active: boolean;
  visible: boolean;
  whiteboard: boolean;
  readOnly: boolean;
  userName: string;
  userColor: string;
  scrollOffset: { left: number; top: number };
  contentMetrics?: DrawingContentMetrics;
  toolState?: DrawingToolState;
  onScrollCanvas?: (deltaX: number, deltaY: number) => void;
  onToggleWhiteboard: () => void;
  onExitDrawMode: () => void;
}

interface RemoteDrawingCursor {
  clientId: number;
  name: string;
  color: string;
  x: number;
  y: number;
  active: boolean;
}

function renderStrokeElement(
  stroke: DrawingStroke,
  metrics: DrawingContentMetrics,
  isEraseTarget = false,
) {
  const rawPts = stroke.points;
  if (rawPts.length === 0) return null;
  const pts = rawPts.map((pt) => projectDocPointToLocal(pt, metrics));

  const strokeColor = isEraseTarget ? 'var(--danger-fg)' : stroke.color;

  if (stroke.tool === 'rect' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);
    return (
      <rect
        key={stroke.id}
        x={x}
        y={y}
        width={w}
        height={h}
        rx={3}
        fill="none"
        stroke={strokeColor}
        strokeWidth={isEraseTarget ? stroke.width + 1.5 : stroke.width}
        strokeOpacity={isEraseTarget ? 0.65 : 0.96}
        strokeDasharray={isEraseTarget ? '6 4' : undefined}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      >
        <title>{stroke.authorName}</title>
      </rect>
    );
  }

  if (stroke.tool === 'arrow' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const head = computeArrowHead(start, end, Math.max(10, stroke.width * 3.2));
    return (
      <g
        key={stroke.id}
        stroke={strokeColor}
        strokeWidth={isEraseTarget ? stroke.width + 1.5 : stroke.width}
        strokeOpacity={isEraseTarget ? 0.65 : 0.96}
        strokeDasharray={isEraseTarget ? '6 4' : undefined}
        strokeLinecap="round"
      >
        <title>{stroke.authorName}</title>
        <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} vectorEffect="non-scaling-stroke" />
        <path
          d={`M ${head.left.x} ${head.left.y} L ${end.x} ${end.y} L ${head.right.x} ${head.right.y}`}
          fill="none"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </g>
    );
  }

  const isHighlighter = stroke.tool === 'highlighter';
  const d = pointsToSvgPath(pts);
  return (
    <path
      key={stroke.id}
      d={d}
      fill="none"
      stroke={strokeColor}
      strokeWidth={
        isHighlighter
          ? stroke.width * 4
          : isEraseTarget
            ? stroke.width + 1.5
            : stroke.width
      }
      strokeOpacity={isEraseTarget ? 0.55 : isHighlighter ? 0.32 : 0.96}
      strokeDasharray={isEraseTarget ? '6 4' : undefined}
      strokeLinecap="round"
      strokeLinejoin="round"
      vectorEffect="non-scaling-stroke"
    >
      <title>{stroke.authorName}</title>
    </path>
  );
}

function getAuthorPillGeometry(x: number, y: number, name: string, canDelete: boolean) {
  const label = name.slice(0, 18);
  const pillWidth = Math.max(38, label.length * 6.5 + 14) + (canDelete ? 16 : 0);
  const pillHeight = 18;
  const offsetX = x + 8;
  const offsetY = Math.max(4, y - 22);
  return { label, pillWidth, pillHeight, offsetX, offsetY };
}

/**
 * Compact Primer-styled author name tag rendered inside the SVG drawing layer.
 * Auto-hides after a few seconds and reappears on stroke hover (hiding on unhover).
 * Displays a clickable `×` to delete all strokes by that author when editable.
 */
function renderAuthorPill(params: {
  key: string;
  x: number;
  y: number;
  name: string;
  color: string;
  visible?: boolean;
  showCursorDot?: boolean;
  onDeleteAuthor?: () => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}) {
  const isVisible = params.visible ?? true;
  const canDelete = Boolean(params.onDeleteAuthor);
  const { label, pillWidth, pillHeight, offsetX, offsetY } = getAuthorPillGeometry(
    params.x,
    params.y,
    params.name,
    canDelete,
  );
  const interactive = isVisible && (canDelete || Boolean(params.onPointerEnter));

  return (
    <g
      key={params.key}
      className={interactive ? 'pointer-events-auto select-none' : 'pointer-events-none select-none'}
      style={{ opacity: isVisible ? 1 : 0, transition: 'opacity 160ms ease' }}
      aria-hidden={!isVisible || undefined}
      data-drawing-author={label}
      data-visible={isVisible ? 'true' : 'false'}
      onPointerEnter={isVisible ? params.onPointerEnter : undefined}
      onPointerLeave={isVisible ? params.onPointerLeave : undefined}
    >
      {params.showCursorDot && (
        <circle
          cx={params.x}
          cy={params.y}
          r={4}
          fill={params.color}
          stroke="var(--fg-on-emphasis)"
          strokeWidth={1.5}
        />
      )}
      <rect
        x={offsetX}
        y={offsetY}
        width={pillWidth}
        height={pillHeight}
        rx={4}
        fill={params.color}
        fillOpacity={0.94}
      />
      <text
        x={offsetX + 7}
        y={offsetY + 12.5}
        fill="#ffffff"
        fontSize={11}
        fontWeight={600}
        fontFamily="var(--font-sans)"
        className="pointer-events-none"
      >
        {label}
      </text>
      {canDelete && (
        <g
          role="button"
          tabIndex={isVisible ? 0 : -1}
          aria-label={`Delete all drawings by ${label}`}
          data-delete-drawing-author={label}
          className="cursor-pointer"
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onClick={(e) => {
            e.stopPropagation();
            params.onDeleteAuthor?.();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              params.onDeleteAuthor?.();
            }
          }}
        >
          <title>{`Delete all drawings by ${label}`}</title>
          <rect
            x={offsetX + pillWidth - 18}
            y={offsetY}
            width={18}
            height={pillHeight}
            rx={4}
            fill="transparent"
          />
          <text
            x={offsetX + pillWidth - 12}
            y={offsetY + 13}
            fill="#ffffff"
            fillOpacity={0.9}
            fontSize={12}
            fontWeight={700}
            fontFamily="var(--font-sans)"
          >
            ×
          </text>
        </g>
      )}
    </g>
  );
}

const TOOL_ITEMS: Array<{ id: DrawingToolMode; labelKey: TranslationKey; icon: typeof PenTool }> = [
  { id: 'pan', labelKey: 'draw.pan', icon: Hand },
  { id: 'pen', labelKey: 'draw.pen', icon: PenTool },
  { id: 'highlighter', labelKey: 'draw.highlighter', icon: Highlighter },
  { id: 'arrow', labelKey: 'draw.arrow', icon: ArrowUpRight },
  { id: 'rect', labelKey: 'draw.rect', icon: Square },
  { id: 'eraser', labelKey: 'draw.eraser', icon: Eraser },
];

/**
 * Non-overlapping docked single-row Drawing Toolbar rendered above the editor canvas.
 * Horizontally scrollable on narrow mobile screens and collapsible so it never blocks
 * editor content or gets in the way while drawing/scrolling.
 */
export function DrawingToolbar({
  session,
  strokesCount,
  active,
  whiteboard,
  readOnly,
  toolState,
  onToggleWhiteboard,
  onExitDrawMode,
}: DrawingToolbarProps) {
  const { t } = useI18n();
  if (!active || readOnly || toolState.toolbarCollapsed) return null;

  const { palette, tool, setTool, color, selectColor, width, setWidth, setToolbarCollapsed } =
    toolState;

  return (
    <div
      role="toolbar"
      aria-label="Drawing annotation tools"
      className="flex shrink-0 items-center justify-between gap-1 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-2 py-1"
    >
      <div className="min-w-0 flex-1 overflow-x-auto">
        <div className="flex min-w-max items-center gap-1">
          {TOOL_ITEMS.map(({ id, labelKey, icon: Icon }) => {
            const label = t(labelKey);
            return (
              <Tooltip key={id}>
                <TooltipTrigger asChild>
                  <Button
                    variant="toggle"
                    size="icon"
                    aria-pressed={tool === id}
                    aria-label={label}
                    onClick={() => setTool(id)}
                    className="h-[28px] w-[28px] sm:h-[26px] sm:w-[26px]"
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{label}</TooltipContent>
              </Tooltip>
            );
          })}

        <Separator orientation="vertical" className="mx-0.5 h-4 shrink-0" />

        {/* Primer Color Swatches (first swatch automatically matches userColor) */}
        <div className="flex items-center gap-1.5 px-1" role="group" aria-label="Stroke color">
          {palette.map((swatch) => (
            <Tooltip key={swatch.hex}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={`Color ${swatch.label}`}
                  aria-pressed={color === swatch.hex}
                  onClick={() => selectColor(swatch.hex, Boolean(swatch.isUserColor))}
                  className={`h-4 w-4 rounded-full cursor-pointer transition-transform focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                    color === swatch.hex
                      ? 'scale-115 ring-2 ring-[var(--fg-default)] ring-offset-1 ring-offset-[var(--bg-canvas-subtle)]'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              </TooltipTrigger>
              <TooltipContent>{swatch.label}</TooltipContent>
            </Tooltip>
          ))}
        </div>

        <Separator orientation="vertical" className="mx-0.5 h-4 shrink-0" />

        {/* Stroke Width */}
        <div className="flex items-center gap-0.5" role="group" aria-label="Stroke width">
          {DRAWING_WIDTHS.map((w) => (
            <Button
              key={w.label}
              variant="toggle"
              size="sm"
              aria-pressed={width === w.value}
              onClick={() => setWidth(w.value)}
              className="h-[26px] w-[26px] sm:h-[24px] sm:w-[24px] p-0 font-mono text-[11px]"
            >
              {w.label}
            </Button>
          ))}
        </div>

        <Separator orientation="vertical" className="mx-0.5 h-4 shrink-0" />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="toggle"
              size="sm"
              aria-pressed={whiteboard}
              onClick={onToggleWhiteboard}
              className="h-[28px] sm:h-[26px] px-2 text-[11.5px]"
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t('draw.board')}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {whiteboard ? t('draw.boardToOverlay') : t('draw.boardToWhiteboard')}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              disabled={strokesCount === 0}
              onClick={() => session.undoLastDrawingStroke()}
              aria-label={t('draw.undo')}
              className="h-[28px] w-[28px] sm:h-[26px] sm:w-[26px]"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('draw.undo')}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              disabled={strokesCount === 0}
              onClick={() => session.clearDrawings()}
              aria-label={t('draw.clear')}
              className="h-[28px] w-[28px] sm:h-[26px] sm:w-[26px] text-[var(--danger-fg)] hover:text-[var(--danger-fg)]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('draw.clear')}</TooltipContent>
        </Tooltip>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 border-l border-[var(--border-muted)] pl-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setToolbarCollapsed(true)}
              aria-label={t('draw.hideToolbar')}
              className="h-[28px] w-[28px] sm:h-[26px] sm:w-[26px]"
            >
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('draw.hideToolbar')}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="default"
              size="sm"
              onClick={onExitDrawMode}
              aria-label={t('draw.exitTooltip')}
              className="h-[28px] sm:h-[26px] px-2 text-[11.5px]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t('draw.done')}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('draw.exitTooltip')}</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

export function DrawingOverlay({
  session,
  strokes,
  active,
  visible,
  whiteboard,
  readOnly,
  userName,
  userColor,
  scrollOffset,
  contentMetrics = DEFAULT_CONTENT_METRICS,
  toolState: externalToolState,
  onScrollCanvas,
  onExitDrawMode,
}: DrawingOverlayProps) {
  const { t } = useI18n();
  const internalToolState = useDrawingToolState(userColor, active);
  const toolState = externalToolState ?? internalToolState;
  const { tool, lastDrawTool, setTool, color, width, toolbarCollapsed, setToolbarCollapsed } =
    toolState;
  const isPanMode = tool === 'pan';
  const isDrawingInteractive = active && !readOnly && !isPanMode;

  const [draftStroke, setDraftStroke] = useState<DrawingStroke | null>(null);
  const [hoveredEraseId, setHoveredEraseId] = useState<string | null>(null);
  const [hoveredStrokeLabelId, setHoveredStrokeLabelId] = useState<string | null>(null);
  const [hoveredPillLabelId, setHoveredPillLabelId] = useState<string | null>(null);
  const [labelClockMs, setLabelClockMs] = useState<number>(() => Date.now());
  const [remoteCursors, setRemoteCursors] = useState<RemoteDrawingCursor[]>([]);
  const [remoteDrafts, setRemoteDrafts] = useState<DrawingStroke[]>([]);
  const [graceDrafts, setGraceDrafts] = useState<Array<{ stroke: DrawingStroke; expiresAt: number }>>([]);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const strokeSeenAtRef = useRef<Map<string, number>>(new Map());
  const hoveredStrokeLabelIdRef = useRef<string | null>(null);
  hoveredStrokeLabelIdRef.current = hoveredStrokeLabelId;
  const isDrawingRef = useRef(false);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const twoFingerMidRef = useRef<{ x: number; y: number } | null>(null);
  const draftRef = useRef<DrawingStroke | null>(null);
  const lastPresenceSentRef = useRef(0);
  const lastPointerPtRef = useRef<DrawingPoint | null>(null);
  const lastErasePtRef = useRef<DrawingPoint | null>(null);
  const presenceFlushTimerRef = useRef<number | null>(null);
  const clearDraftTimerRef = useRef<number | null>(null);
  const holdingDraftRef = useRef<DrawingStroke | null>(null);
  const prevRemoteDraftsRef = useRef<Map<number, DrawingStroke>>(new Map());
  const committedIdsRef = useRef<Set<string>>(new Set());
  const pendingPresenceRef = useRef<{
    pt: DrawingPoint | null;
    draft: DrawingStroke | null;
    isStrokeActive: boolean;
  } | null>(null);

  const committedIds = useMemo(() => new Set(strokes.map((s) => s.id)), [strokes]);
  committedIdsRef.current = committedIds;

  // Prune any held grace drafts as soon as their committed CRDT stroke arrives (or expires)
  useEffect(() => {
    setGraceDrafts((prev) => {
      if (prev.length === 0) return prev;
      const now = Date.now();
      const next = prev.filter((item) => !committedIds.has(item.stroke.id) && item.expiresAt > now);
      return next.length === prev.length ? prev : next;
    });
  }, [committedIds]);

  // Subscribe to remote peers' live drawing cursors AND live in-progress strokes via Awareness
  useEffect(() => {
    const graceTimers = new Set<number>();

    const syncRemoteDrawingState = () => {
      const nextCursors: RemoteDrawingCursor[] = [];
      const nextDrafts: DrawingStroke[] = [];
      const nextDraftByClient = new Map<number, DrawingStroke>();

      session.awareness.getStates().forEach((state, clientId) => {
        if (clientId === session.doc.clientID) return;
        const dc = state?.drawingCursor as
          | { x?: number; y?: number; color?: string; active?: boolean }
          | undefined;
        const user = state?.user as { name?: string; color?: string } | undefined;
        if (
          dc &&
          typeof dc.x === 'number' &&
          typeof dc.y === 'number' &&
          Number.isFinite(dc.x) &&
          Number.isFinite(dc.y)
        ) {
          nextCursors.push({
            clientId,
            name: sanitizeDisplayName(user?.name, 'Peer'),
            color: sanitizeHexColor(dc.color ?? user?.color),
            x: dc.x,
            y: dc.y,
            active: Boolean(dc.active),
          });
        }
        if (state?.drawingDraft) {
          const cleanDraft = sanitizeDrawingStroke(state.drawingDraft, clientId);
          if (cleanDraft) {
            nextDrafts.push(cleanDraft);
            nextDraftByClient.set(clientId, cleanDraft);
          }
        }
      });

      // Keep recently finished remote drafts visible briefly while their Yjs CRDT commit
      // is in flight so a stroke never flickers or disappears on mouse release.
      const newlyFinished: DrawingStroke[] = [];
      prevRemoteDraftsRef.current.forEach((prevDraft, clientId) => {
        const currDraft = nextDraftByClient.get(clientId);
        if (
          (!currDraft || currDraft.id !== prevDraft.id) &&
          !committedIdsRef.current.has(prevDraft.id)
        ) {
          newlyFinished.push(prevDraft);
        }
      });
      prevRemoteDraftsRef.current = nextDraftByClient;

      if (newlyFinished.length > 0) {
        const expiresAt = Date.now() + 4500;
        setGraceDrafts((prev) => {
          const byId = new Map<string, { stroke: DrawingStroke; expiresAt: number }>();
          const now = Date.now();
          for (const item of prev) {
            if (!committedIdsRef.current.has(item.stroke.id) && item.expiresAt > now) {
              byId.set(item.stroke.id, item);
            }
          }
          for (const s of newlyFinished) {
            byId.set(s.id, { stroke: s, expiresAt });
          }
          return Array.from(byId.values());
        });
        const t = window.setTimeout(() => {
          graceTimers.delete(t);
          const now = Date.now();
          setGraceDrafts((prev) =>
            prev.filter((item) => !committedIdsRef.current.has(item.stroke.id) && item.expiresAt > now),
          );
        }, 4600);
        graceTimers.add(t);
      }

      setRemoteCursors(nextCursors);
      setRemoteDrafts(nextDrafts);
    };

    syncRemoteDrawingState();
    session.awareness.on('change', syncRemoteDrawingState);
    return () => {
      session.awareness.off('change', syncRemoteDrawingState);
      for (const t of graceTimers) {
        window.clearTimeout(t);
      }
      graceTimers.clear();
    };
  }, [session]);

  // Clear local drawing cursor & live draft broadcast whenever Draw mode turns off or unmounts
  useEffect(() => {
    const clearPresence = () => {
      if (presenceFlushTimerRef.current !== null) {
        window.clearTimeout(presenceFlushTimerRef.current);
        presenceFlushTimerRef.current = null;
      }
      if (clearDraftTimerRef.current !== null) {
        window.clearTimeout(clearDraftTimerRef.current);
        clearDraftTimerRef.current = null;
      }
      holdingDraftRef.current = null;
      pendingPresenceRef.current = null;
      const prev = session.awareness.getLocalState();
      if (prev && (prev.drawingCursor != null || prev.drawingDraft != null)) {
        session.awareness.setLocalState({
          ...prev,
          drawingCursor: null,
          drawingDraft: null,
        });
      }
    };
    if (!active || readOnly) {
      clearPresence();
    }
    return clearPresence;
  }, [active, readOnly, session]);

  /**
   * Publishes local pen cursor and live in-progress stroke together in a single
   * compact Awareness update (leading + trailing 80ms throttle, ~12.5 fps) so
   * remote peers see live ink without releasing the mouse while staying safely
   * under public MQTT broker publish rate limits.
   */
  const publishDrawingPresence = useCallback(
    (
      pt: DrawingPoint | null,
      draft: DrawingStroke | null,
      isStrokeActive: boolean,
      force = false,
    ) => {
      const sendNow = (
        nextPt: DrawingPoint | null,
        nextDraft: DrawingStroke | null,
        nextActive: boolean,
      ) => {
        lastPresenceSentRef.current = performance.now();
        const prev = session.awareness.getLocalState() ?? {};
        session.awareness.setLocalState({
          ...prev,
          drawingCursor: nextPt
            ? {
                x: Math.round(nextPt.x * 10) / 10,
                y: Math.round(nextPt.y * 10) / 10,
                color,
                active: nextActive,
              }
            : null,
          drawingDraft: nextDraft ? encodeCompactDrawingDraft(nextDraft) : null,
        });
      };

      const elapsed = performance.now() - lastPresenceSentRef.current;
      if (force || elapsed >= 80) {
        if (presenceFlushTimerRef.current !== null) {
          window.clearTimeout(presenceFlushTimerRef.current);
          presenceFlushTimerRef.current = null;
        }
        pendingPresenceRef.current = null;
        sendNow(pt, draft, isStrokeActive);
        return;
      }

      pendingPresenceRef.current = { pt, draft, isStrokeActive };
      if (presenceFlushTimerRef.current === null) {
        presenceFlushTimerRef.current = window.setTimeout(() => {
          presenceFlushTimerRef.current = null;
          const queued = pendingPresenceRef.current;
          pendingPresenceRef.current = null;
          if (queued) {
            sendNow(queued.pt, queued.draft, queued.isStrokeActive);
          }
        }, Math.max(15, 80 - elapsed));
      }
    },
    [color, session],
  );

  const toDocPoint = useCallback(
    (clientX: number, clientY: number): DrawingPoint | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      return viewportToDocPoint(clientX - rect.left, clientY - rect.top, scrollOffset, contentMetrics);
    },
    [contentMetrics, scrollOffset],
  );

  // Clear hover highlight whenever leaving eraser tool or draw mode
  useEffect(() => {
    if (!active || readOnly || tool !== 'eraser') {
      setHoveredEraseId(null);
      lastErasePtRef.current = null;
    }
  }, [active, readOnly, tool]);

  const eraseAlongSegment = useCallback(
    (from: DrawingPoint, to: DrawingPoint) => {
      const hitIds: string[] = [];
      for (let i = strokes.length - 1; i >= 0; i--) {
        if (hitTestStrokeSegment(strokes[i], from, to)) {
          hitIds.push(strokes[i].id);
        }
      }
      if (hitIds.length > 0) {
        session.removeDrawingStrokes(hitIds);
      }
    },
    [session, strokes],
  );

  const findTopStrokeAtPoint = useCallback(
    (pt: DrawingPoint): string | null => {
      for (let i = strokes.length - 1; i >= 0; i--) {
        if (hitTestStroke(strokes[i], pt)) {
          return strokes[i].id;
        }
      }
      return null;
    },
    [strokes],
  );

  const cancelCurrentDraft = useCallback(() => {
    isDrawingRef.current = false;
    lastErasePtRef.current = null;
    draftRef.current = null;
    setDraftStroke(null);
    publishDrawingPresence(null, null, false, true);
  }, [publishDrawingPresence]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDrawingInteractive || e.button !== 0) return;

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Two-finger gesture on touch screens: cancel any accidental dot and scroll smoothly instead
    if (activePointersRef.current.size >= 2) {
      if (isDrawingRef.current) {
        cancelCurrentDraft();
      }
      const pts = Array.from(activePointersRef.current.values());
      twoFingerMidRef.current = {
        x: (pts[0].x + pts[1].x) / 2,
        y: (pts[0].y + pts[1].y) / 2,
      };
      e.preventDefault();
      return;
    }

    const pt = toDocPoint(e.clientX, e.clientY);
    if (!pt) return;

    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic or unsupported pointer capture
    }
    if (clearDraftTimerRef.current !== null) {
      window.clearTimeout(clearDraftTimerRef.current);
      clearDraftTimerRef.current = null;
    }
    holdingDraftRef.current = null;

    isDrawingRef.current = true;
    lastPointerPtRef.current = pt;

    if (tool === 'eraser') {
      lastErasePtRef.current = pt;
      setHoveredEraseId(null);
      publishDrawingPresence(pt, null, true, true);
      eraseAlongSegment(pt, pt);
      return;
    }

    const nextDraft: DrawingStroke = {
      id: `drw-${randomId(7)}`,
      tool,
      color,
      width,
      points: [pt],
      authorId: session.doc.clientID,
      authorName: userName,
      createdAt: Date.now(),
    };
    draftRef.current = nextDraft;
    setDraftStroke(nextDraft);
    publishDrawingPresence(pt, nextDraft, true, true);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDrawingInteractive) return;

    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    // Two-finger pan scrolls the underlying editor without exiting Draw mode
    if (activePointersRef.current.size >= 2) {
      const pts = Array.from(activePointersRef.current.values());
      const nextMid = {
        x: (pts[0].x + pts[1].x) / 2,
        y: (pts[0].y + pts[1].y) / 2,
      };
      if (twoFingerMidRef.current && onScrollCanvas) {
        onScrollCanvas(
          twoFingerMidRef.current.x - nextMid.x,
          twoFingerMidRef.current.y - nextMid.y,
        );
      }
      twoFingerMidRef.current = nextMid;
      return;
    }

    const pt = toDocPoint(e.clientX, e.clientY);
    if (!pt) return;
    lastPointerPtRef.current = pt;

    if (!isDrawingRef.current) {
      if (tool === 'eraser') {
        setHoveredEraseId(findTopStrokeAtPoint(pt));
      }
      publishDrawingPresence(pt, holdingDraftRef.current, false);
      return;
    }

    if (tool === 'eraser') {
      const prevPt = lastErasePtRef.current ?? pt;
      lastErasePtRef.current = pt;
      publishDrawingPresence(pt, null, true);
      eraseAlongSegment(prevPt, pt);
      return;
    }

    const current = draftRef.current;
    if (!current) {
      publishDrawingPresence(pt, null, true);
      return;
    }

    const nextPoints =
      current.tool === 'arrow' || current.tool === 'rect'
        ? [current.points[0], pt]
        : appendPointSimplified(current.points, pt);

    const updated = nextPoints === current.points ? current : { ...current, points: nextPoints };
    if (updated !== current) {
      draftRef.current = updated;
      setDraftStroke(updated);
    }
    publishDrawingPresence(pt, updated, true);
  };

  const finishStroke = (e?: React.PointerEvent<SVGSVGElement>) => {
    if (e) {
      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size < 2) {
        twoFingerMidRef.current = null;
      }
    } else {
      activePointersRef.current.clear();
      twoFingerMidRef.current = null;
    }
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastErasePtRef.current = null;
    if (presenceFlushTimerRef.current !== null) {
      window.clearTimeout(presenceFlushTimerRef.current);
      presenceFlushTimerRef.current = null;
    }
    pendingPresenceRef.current = null;

    const finished = draftRef.current;
    draftRef.current = null;
    setDraftStroke(null);

    // 1. Commit to Yjs CRDT first (with 350ms idempotent reliability retry in CollabSession).
    if (finished && finished.points.length > 0) {
      session.addDrawingStroke(finished);
      // 2. Keep the finalized draft in Awareness briefly (300ms) instead of firing a
      //    back-to-back clear packet that could race ahead of or collide with the CRDT commit.
      holdingDraftRef.current = finished;
      if (clearDraftTimerRef.current !== null) {
        window.clearTimeout(clearDraftTimerRef.current);
      }
      clearDraftTimerRef.current = window.setTimeout(() => {
        clearDraftTimerRef.current = null;
        if (holdingDraftRef.current?.id === finished.id) {
          holdingDraftRef.current = null;
          if (!isDrawingRef.current) {
            publishDrawingPresence(lastPointerPtRef.current, null, false, true);
          }
        }
      }, 300);
      return;
    }

    publishDrawingPresence(lastPointerPtRef.current, null, false, true);
  };

  const handlePointerLeave = () => {
    setHoveredEraseId(null);
    if (!isDrawingRef.current) {
      lastPointerPtRef.current = null;
      publishDrawingPresence(null, holdingDraftRef.current, false, true);
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    if (!isDrawingInteractive || !onScrollCanvas) return;
    onScrollCanvas(e.deltaX, e.deltaY);
  };

  const liveRemoteDrafts = useMemo(() => {
    const byId = new Map<string, DrawingStroke>();
    for (const item of graceDrafts) {
      if (!committedIds.has(item.stroke.id)) {
        byId.set(item.stroke.id, item.stroke);
      }
    }
    for (const d of remoteDrafts) {
      if (!committedIds.has(d.id)) {
        byId.set(d.id, d);
      }
    }
    return Array.from(byId.values());
  }, [committedIds, graceDrafts, remoteDrafts]);

  const authorLabels = useMemo(() => selectStrokeAuthorLabels(strokes), [strokes]);
  const draftAnchor = draftStroke ? getStrokeLabelAnchor(draftStroke) : null;
  const showCanvas = visible || active;

  // Stamp local arrival timestamps for newly seen strokes so author badges auto-hide
  // reliably after AUTHOR_LABEL_AUTO_HIDE_MS regardless of peer clock skew.
  useEffect(() => {
    const now = Date.now();
    const seenMap = strokeSeenAtRef.current;
    let added = false;
    const activeIds = new Set<string>();
    for (const s of strokes) {
      activeIds.add(s.id);
      if (!seenMap.has(s.id)) {
        seenMap.set(s.id, resolveStrokeSeenAt(s.createdAt, now));
        added = true;
      }
    }
    for (const id of seenMap.keys()) {
      if (!activeIds.has(id)) {
        seenMap.delete(id);
      }
    }
    if (added) {
      setLabelClockMs(now);
    }
  }, [strokes]);

  // Schedule a single timer for the earliest upcoming author label auto-hide expiration
  useEffect(() => {
    if (!showCanvas || authorLabels.length === 0) return;
    let minRemaining = Infinity;
    for (const lbl of authorLabels) {
      const remaining = getAuthorLabelRemainingMs(
        lbl,
        strokeSeenAtRef.current,
        labelClockMs,
        AUTHOR_LABEL_AUTO_HIDE_MS,
      );
      if (remaining > 0 && remaining < minRemaining) {
        minRemaining = remaining;
      }
    }
    if (!Number.isFinite(minRemaining)) return;
    const timer = window.setTimeout(() => {
      setLabelClockMs(Date.now());
    }, minRemaining + 20);
    return () => window.clearTimeout(timer);
  }, [authorLabels, labelClockMs, showCanvas]);

  // Clear hover state if canvas hides or the hovered label was deleted
  useEffect(() => {
    if (!showCanvas) {
      setHoveredStrokeLabelId(null);
      setHoveredPillLabelId(null);
      return;
    }
    const labelIds = new Set(authorLabels.map((l) => l.id));
    setHoveredStrokeLabelId((cur) => (cur && labelIds.has(cur) ? cur : null));
    setHoveredPillLabelId((cur) => (cur && labelIds.has(cur) ? cur : null));
  }, [authorLabels, showCanvas]);

  // Passive hover detection on the editor container so hovering any stroke reveals
  // its author badge (and unhovering hides it) in BOTH Draw mode AND normal View/Edit mode
  // without blocking clicks or text selection in the editor underneath.
  useEffect(() => {
    if (!showCanvas || strokes.length === 0) {
      setHoveredStrokeLabelId(null);
      return;
    }
    const svg = svgRef.current;
    const host = svg?.parentElement?.parentElement ?? svg?.parentElement;
    if (!svg || !host) return;

    const handleHostPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const rect = svg.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        setHoveredStrokeLabelId(null);
        return;
      }

      const docPt = viewportToDocPoint(
        e.clientX - rect.left,
        e.clientY - rect.top,
        scrollOffset,
        contentMetrics,
      );
      const hitLabelId = findAuthorLabelAtPoint(strokes, authorLabels, docPt, 12);
      if (hitLabelId) {
        setHoveredStrokeLabelId(hitLabelId);
        return;
      }

      // Keep the currently revealed badge open while moving smoothly from stroke -> pill `×`
      const currentHoverId = hoveredStrokeLabelIdRef.current;
      if (currentHoverId) {
        const currentLabel = authorLabels.find((l) => l.id === currentHoverId);
        if (currentLabel) {
          const localX = e.clientX - rect.left - (contentMetrics.originLeft - scrollOffset.left);
          const localY = e.clientY - rect.top - (contentMetrics.originTop - scrollOffset.top);
          const pos = projectDocPointToLocal({ x: currentLabel.x, y: currentLabel.y }, contentMetrics);
          const { pillWidth, pillHeight, offsetX, offsetY } = getAuthorPillGeometry(
            pos.x,
            pos.y,
            currentLabel.authorName,
            !readOnly,
          );
          const minX = Math.min(pos.x, offsetX) - 8;
          const maxX = Math.max(pos.x, offsetX + pillWidth) + 8;
          const minY = Math.min(pos.y, offsetY) - 8;
          const maxY = Math.max(pos.y, offsetY + pillHeight) + 8;
          if (localX >= minX && localX <= maxX && localY >= minY && localY <= maxY) {
            return;
          }
        }
      }

      setHoveredStrokeLabelId(null);
    };

    const handleHostPointerLeave = () => {
      setHoveredStrokeLabelId(null);
      setHoveredPillLabelId(null);
    };

    host.addEventListener('pointermove', handleHostPointerMove, { passive: true });
    host.addEventListener('pointerleave', handleHostPointerLeave, { passive: true });
    window.addEventListener('blur', handleHostPointerLeave);
    return () => {
      host.removeEventListener('pointermove', handleHostPointerMove);
      host.removeEventListener('pointerleave', handleHostPointerLeave);
      window.removeEventListener('blur', handleHostPointerLeave);
    };
  }, [authorLabels, contentMetrics, readOnly, scrollOffset, showCanvas, strokes]);

  return (
    <>
      {showCanvas && (
        <div
          className={`absolute inset-0 z-10 overflow-hidden ${
            isDrawingInteractive ? 'pointer-events-auto' : 'pointer-events-none'
          } ${whiteboard && active ? 'bg-[var(--bg-canvas-default)]' : 'bg-transparent'}`}
          style={
            whiteboard && active
              ? {
                  backgroundImage:
                    'radial-gradient(circle, var(--border-default) 1px, transparent 1px)',
                  backgroundSize: '20px 20px',
                }
              : undefined
          }
        >
          <svg
            ref={svgRef}
            aria-label="Collaborative drawing canvas"
            className={`h-full w-full select-none ${
              isDrawingInteractive
                ? tool === 'eraser'
                  ? 'cursor-cell'
                  : 'cursor-crosshair'
                : 'pointer-events-none'
            }`}
            style={{ touchAction: isDrawingInteractive ? 'none' : 'auto' }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            onLostPointerCapture={finishStroke}
            onPointerLeave={handlePointerLeave}
            onWheel={handleWheel}
          >
            <g
              transform={`translate(${contentMetrics.originLeft - scrollOffset.left}, ${contentMetrics.originTop - scrollOffset.top})`}
            >
              {strokes.map((s) =>
                renderStrokeElement(s, contentMetrics, tool === 'eraser' && hoveredEraseId === s.id),
              )}
              {liveRemoteDrafts.map((s) => renderStrokeElement(s, contentMetrics))}
              {draftStroke && renderStrokeElement(draftStroke, contentMetrics)}

              {/* Author name badges anchored to stroke clusters (auto-hide after 3s, reveal on hover) */}
              {authorLabels.map((lbl) => {
                const pos = projectDocPointToLocal({ x: lbl.x, y: lbl.y }, contentMetrics);
                const isLabelVisible =
                  hoveredStrokeLabelId === lbl.id ||
                  hoveredPillLabelId === lbl.id ||
                  getAuthorLabelRemainingMs(
                    lbl,
                    strokeSeenAtRef.current,
                    labelClockMs,
                    AUTHOR_LABEL_AUTO_HIDE_MS,
                  ) > 0;
                return renderAuthorPill({
                  key: `lbl-${lbl.id}`,
                  x: pos.x,
                  y: pos.y,
                  name: lbl.authorName,
                  color: lbl.color,
                  visible: isLabelVisible,
                  onPointerEnter: () => setHoveredPillLabelId(lbl.id),
                  onPointerLeave: () =>
                    setHoveredPillLabelId((cur) => (cur === lbl.id ? null : cur)),
                  onDeleteAuthor: !readOnly
                    ? () => {
                        session.clearDrawingsByAuthor(lbl.authorName);
                      }
                    : undefined,
                });
              })}

              {/* Live local author pill while actively drawing */}
              {draftStroke &&
                draftAnchor &&
                (() => {
                  const pos = projectDocPointToLocal(draftAnchor, contentMetrics);
                  return renderAuthorPill({
                    key: 'lbl-local-draft',
                    x: pos.x,
                    y: pos.y,
                    name: draftStroke.authorName,
                    color: draftStroke.color,
                    showCursorDot: true,
                  });
                })()}

              {/* Live remote peer pen cursors + user name tags */}
              {remoteCursors.map((rc) => {
                const pos = projectDocPointToLocal({ x: rc.x, y: rc.y }, contentMetrics);
                return renderAuthorPill({
                  key: `rc-${rc.clientId}`,
                  x: pos.x,
                  y: pos.y,
                  name: rc.name,
                  color: rc.color,
                  showCursorDot: true,
                });
              })}
            </g>
          </svg>
        </div>
      )}

      {/* Compact unobtrusive bottom-right restore pill when DrawingToolbar is collapsed */}
      {active && !readOnly && toolbarCollapsed && (
        <div
          role="toolbar"
          aria-label="Collapsed drawing controls"
          className="absolute bottom-3 right-3 z-20 flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-overlay)]/95 px-2 py-1 shadow-[var(--shadow-overlay)] backdrop-blur-[4px]"
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="toggle"
                size="sm"
                aria-pressed={!isPanMode}
                onClick={() => setTool(isPanMode ? lastDrawTool : 'pan')}
                aria-label={isPanMode ? 'Switch back to drawing' : 'Switch to scroll / pan'}
                className="h-[26px] rounded-full px-2 text-[11.5px]"
              >
                {isPanMode ? (
                  <>
                    <Hand className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('draw.scrollPill')}</span>
                  </>
                ) : (
                  <>
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                    <span>{t('draw.drawPill')}</span>
                  </>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {isPanMode ? t('draw.tapToDraw') : t('draw.tapToScroll')}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setToolbarCollapsed(false)}
                aria-label={t('draw.expandToolbar')}
                className="h-[26px] w-[26px] rounded-full"
              >
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('draw.expandToolbar')}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={onExitDrawMode}
                aria-label={t('draw.exitTooltip')}
                className="h-[26px] w-[26px] rounded-full"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('draw.exitTooltip')}</TooltipContent>
          </Tooltip>
        </div>
      )}
    </>
  );
}
