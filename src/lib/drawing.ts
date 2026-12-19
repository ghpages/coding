import { sanitizeDisplayName, sanitizeHexColor } from './defaults';
import type { DrawingPoint, DrawingStroke, DrawingStrokeKind } from '@/types';

export const MAX_DRAWING_STROKES = 500;
export const MAX_POINTS_PER_STROKE = 600;

/**
 * Canonical monospace grid cell used to normalize code-anchored drawing coordinates
 * across browsers, OS fonts (JetBrains Mono / SF Mono / Menlo / Consolas), zoom levels,
 * and differing line-number gutter widths (`:set nu` vs `:set nonu`).
 */
export const CANONICAL_CODE_CHAR_WIDTH = 8.1;
export const CANONICAL_CODE_LINE_HEIGHT = 22.275;

export interface DrawingContentMetrics {
  originLeft: number;
  originTop: number;
  scaleX: number;
  scaleY: number;
  /**
   * Optional cumulative vertical offsets (relative to `originTop`) of each logical line
   * `[line1Top, line2Top, ..., lastLineBottom]` for CodeMirror editors so soft-wrapped lines
   * (`Wrap: on`) never push drawings off by 1+ lines between Host and Audience.
   */
  lineTops?: readonly number[];
}

export const DEFAULT_CONTENT_METRICS: DrawingContentMetrics = {
  originLeft: 0,
  originTop: 0,
  scaleX: 1,
  scaleY: 1,
};

export function mapLocalYToDocY(
  localY: number,
  metrics: DrawingContentMetrics = DEFAULT_CONTENT_METRICS,
): number {
  const sy = metrics.scaleY > 0.1 && Number.isFinite(metrics.scaleY) ? metrics.scaleY : 1;
  const tops = metrics.lineTops;
  if (!tops || tops.length < 2) {
    return localY / sy;
  }
  const lineCount = tops.length - 1;
  const firstTop = tops[0];
  const lastBottom = tops[lineCount];
  if (localY < firstTop) {
    return (localY - firstTop) / sy;
  }
  if (localY >= lastBottom) {
    return lineCount * CANONICAL_CODE_LINE_HEIGHT + (localY - lastBottom) / sy;
  }
  // Binary search for logical line index `lo` where tops[lo] <= localY < tops[lo + 1]
  let lo = 0;
  let hi = lineCount - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (tops[mid] <= localY) lo = mid;
    else hi = mid - 1;
  }
  const segHeight = Math.max(1, tops[lo + 1] - tops[lo]);
  const frac = (localY - tops[lo]) / segHeight;
  return (lo + frac) * CANONICAL_CODE_LINE_HEIGHT;
}

export function mapDocYToLocalY(
  docY: number,
  metrics: DrawingContentMetrics = DEFAULT_CONTENT_METRICS,
): number {
  const sy = metrics.scaleY > 0.1 && Number.isFinite(metrics.scaleY) ? metrics.scaleY : 1;
  const tops = metrics.lineTops;
  if (!tops || tops.length < 2) {
    return docY * sy;
  }
  const lineCount = tops.length - 1;
  const firstTop = tops[0];
  const lastBottom = tops[lineCount];
  if (docY < 0) {
    return firstTop + docY * sy;
  }
  const lineFloat = docY / CANONICAL_CODE_LINE_HEIGHT;
  const lineIdx = Math.floor(lineFloat);
  if (lineIdx >= lineCount) {
    return lastBottom + (docY - lineCount * CANONICAL_CODE_LINE_HEIGHT) * sy;
  }
  const frac = lineFloat - lineIdx;
  return tops[lineIdx] + frac * (tops[lineIdx + 1] - tops[lineIdx]);
}

export function projectDocPointToLocal(
  docPoint: DrawingPoint,
  metrics: DrawingContentMetrics = DEFAULT_CONTENT_METRICS,
): DrawingPoint {
  const sx = metrics.scaleX > 0.1 && Number.isFinite(metrics.scaleX) ? metrics.scaleX : 1;
  return {
    x: roundCoord(docPoint.x * sx),
    y: roundCoord(mapDocYToLocalY(docPoint.y, metrics)),
  };
}

/**
 * Extracts a remote peer's live drawing position (in canonical document coordinates) from
 * their Yjs Awareness state, prioritizing an active in-progress stroke over an idle pen cursor.
 */
export function extractPeerDrawingPoint(
  state: Record<string, unknown> | undefined,
): { point: DrawingPoint; isDrawing: boolean } | null {
  if (!state) return null;
  const draft = state.drawingDraft as
    | { points?: Array<{ x?: unknown; y?: unknown }> }
    | null
    | undefined;
  if (draft && Array.isArray(draft.points) && draft.points.length > 0) {
    const last = draft.points[draft.points.length - 1];
    if (
      last &&
      typeof last.x === 'number' &&
      typeof last.y === 'number' &&
      Number.isFinite(last.x) &&
      Number.isFinite(last.y)
    ) {
      return { point: { x: last.x, y: last.y }, isDrawing: true };
    }
  }
  const dc = state.drawingCursor as
    | { x?: unknown; y?: unknown; active?: unknown }
    | null
    | undefined;
  if (
    dc &&
    typeof dc.x === 'number' &&
    typeof dc.y === 'number' &&
    Number.isFinite(dc.x) &&
    Number.isFinite(dc.y)
  ) {
    return { point: { x: dc.x, y: dc.y }, isDrawing: Boolean(dc.active) };
  }
  return null;
}

export function viewportToDocPoint(
  viewportX: number,
  viewportY: number,
  scrollOffset: { left: number; top: number },
  metrics: DrawingContentMetrics = DEFAULT_CONTENT_METRICS,
): DrawingPoint {
  const sx = metrics.scaleX > 0.1 && Number.isFinite(metrics.scaleX) ? metrics.scaleX : 1;
  const localX = viewportX + scrollOffset.left - metrics.originLeft;
  const localY = viewportY + scrollOffset.top - metrics.originTop;
  return {
    x: localX / sx,
    y: mapLocalYToDocY(localY, metrics),
  };
}

export function docToViewportPoint(
  docPoint: DrawingPoint,
  scrollOffset: { left: number; top: number },
  metrics: DrawingContentMetrics = DEFAULT_CONTENT_METRICS,
): DrawingPoint {
  const local = projectDocPointToLocal(docPoint, metrics);
  return {
    x: metrics.originLeft - scrollOffset.left + local.x,
    y: metrics.originTop - scrollOffset.top + local.y,
  };
}

export const DRAWING_COLORS = [
  { label: 'Blue', hex: '#2f81f7' },
  { label: 'Green', hex: '#3fb950' },
  { label: 'Amber', hex: '#d29922' },
  { label: 'Red', hex: '#f85149' },
  { label: 'Purple', hex: '#a371f7' },
  { label: 'Pink', hex: '#db61a2' },
  { label: 'Coral', hex: '#f78166' },
  { label: 'Teal', hex: '#39c5cf' },
  { label: 'Orange', hex: '#f0883e' },
] as const;

export interface DrawingColorOption {
  label: string;
  hex: string;
  isUserColor?: boolean;
}

/**
 * Returns the drawing color palette with the participant's own color placed first
 * so the default pen color matches their avatar/cursor color.
 */
export function buildColorPalette(userColor: string): DrawingColorOption[] {
  const safeUserHex = sanitizeHexColor(userColor).toLowerCase();
  const matched = DRAWING_COLORS.find((c) => c.hex.toLowerCase() === safeUserHex);
  const rest = DRAWING_COLORS.filter((c) => c.hex.toLowerCase() !== safeUserHex).slice(0, 5);
  return [
    {
      label: matched ? `${matched.label} (Your color)` : 'Your color',
      hex: safeUserHex,
      isUserColor: true,
    },
    ...rest,
  ];
}

export const AUTHOR_LABEL_AUTO_HIDE_MS = 3000;
const RECENT_STROKE_WINDOW_MS = 60_000;

export interface StrokeAuthorLabel {
  id: string;
  x: number;
  y: number;
  authorName: string;
  color: string;
  createdAt: number;
  /** All stroke IDs belonging to this spatial cluster so hovering any stroke reveals this badge */
  strokeIds: string[];
}

export function getStrokeLabelAnchor(stroke: DrawingStroke): DrawingPoint {
  const pts = stroke.points;
  if (pts.length === 0) return { x: 0, y: 0 };
  if (stroke.tool === 'rect' && pts.length >= 2) {
    return {
      x: Math.min(pts[0].x, pts[pts.length - 1].x),
      y: Math.min(pts[0].y, pts[pts.length - 1].y),
    };
  }
  return pts[pts.length - 1];
}

/**
 * Selects non-overlapping author name badges for strokes: newest stroke in each
 * spatial cluster per author displays a compact name pill so collaborators always
 * know who annotated what without cluttering multi-stroke sketches.
 */
export function selectStrokeAuthorLabels(
  strokes: readonly DrawingStroke[],
  minClusterDistance = 120,
): StrokeAuthorLabel[] {
  const placed: StrokeAuthorLabel[] = [];
  const minDistSq = minClusterDistance * minClusterDistance;

  for (let i = strokes.length - 1; i >= 0; i--) {
    const s = strokes[i];
    if (!s.authorName || s.points.length === 0) continue;
    const anchor = getStrokeLabelAnchor(s);
    const existing = placed.find((candidate) => {
      if (candidate.authorName !== s.authorName) return false;
      const dx = candidate.x - anchor.x;
      const dy = candidate.y - anchor.y;
      return dx * dx + dy * dy < minDistSq;
    });
    if (existing) {
      existing.strokeIds.push(s.id);
      if (s.createdAt > existing.createdAt) {
        existing.createdAt = s.createdAt;
      }
    } else {
      placed.push({
        id: s.id,
        x: anchor.x,
        y: anchor.y,
        authorName: s.authorName,
        color: s.color,
        createdAt: s.createdAt,
        strokeIds: [s.id],
      });
    }
  }

  return placed.reverse();
}

/**
 * Returns the initial local "seenAt" timestamp for a newly observed stroke.
 * Recent strokes (drawn locally or remotely within 60s, tolerating clock skew)
 * start a fresh auto-hide countdown; older historical strokes loaded from
 * persistence start hidden (0) until hovered.
 */
export function resolveStrokeSeenAt(strokeCreatedAt: number, now: number): number {
  if (strokeCreatedAt > 0 && now - strokeCreatedAt > RECENT_STROKE_WINDOW_MS) {
    return 0;
  }
  return now;
}

/**
 * Computes remaining milliseconds before an author label auto-hides (0 = hidden).
 */
export function getAuthorLabelRemainingMs(
  label: StrokeAuthorLabel,
  strokeSeenAt: ReadonlyMap<string, number>,
  now: number,
  autoHideMs = AUTHOR_LABEL_AUTO_HIDE_MS,
): number {
  let latestSeenAt = 0;
  for (const id of label.strokeIds) {
    const seen = strokeSeenAt.get(id);
    if (seen !== undefined && seen > latestSeenAt) {
      latestSeenAt = seen;
    }
  }
  if (latestSeenAt === 0) {
    if (label.createdAt > 0 && now - label.createdAt < autoHideMs) {
      latestSeenAt = label.createdAt;
    } else {
      return 0;
    }
  }
  return Math.max(0, latestSeenAt + autoHideMs - now);
}

/**
 * Finds the author label ID whose stroke is currently hovered at `docPoint`.
 */
export function findAuthorLabelAtPoint(
  strokes: readonly DrawingStroke[],
  labels: readonly StrokeAuthorLabel[],
  docPoint: DrawingPoint,
  tolerance = 10,
): string | null {
  if (strokes.length === 0 || labels.length === 0) return null;
  for (let i = strokes.length - 1; i >= 0; i--) {
    const stroke = strokes[i];
    if (!hitTestStroke(stroke, docPoint, tolerance)) continue;
    const direct = labels.find((lbl) => lbl.strokeIds.includes(stroke.id));
    if (direct) return direct.id;
    // Fallback to nearest label by same author
    let bestId: string | null = null;
    let bestDistSq = Infinity;
    for (const lbl of labels) {
      if (lbl.authorName !== stroke.authorName) continue;
      const dx = lbl.x - docPoint.x;
      const dy = lbl.y - docPoint.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestId = lbl.id;
      }
    }
    if (bestId) return bestId;
  }
  return null;
}

export const DRAWING_WIDTHS = [
  { label: 'S', value: 2 },
  { label: 'M', value: 4 },
  { label: 'L', value: 8 },
] as const;

const VALID_KINDS: ReadonlySet<string> = new Set(['pen', 'highlighter', 'arrow', 'rect']);

function roundCoord(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Appends a point only if it moved at least `minDistance` px from the previous point
 * (keeps Yjs CRDT payloads compact while preserving smooth curves).
 */
export function appendPointSimplified(
  points: DrawingPoint[],
  next: DrawingPoint,
  minDistance = 2.5,
): DrawingPoint[] {
  const clean: DrawingPoint = { x: roundCoord(next.x), y: roundCoord(next.y) };
  if (points.length === 0) return [clean];
  if (points.length >= MAX_POINTS_PER_STROKE) return points;
  const last = points[points.length - 1];
  const dx = clean.x - last.x;
  const dy = clean.y - last.y;
  if (dx * dx + dy * dy < minDistance * minDistance) {
    return points;
  }
  return [...points, clean];
}

/**
 * Converts freehand points into a smooth SVG quadratic Bezier path string.
 */
export function pointsToSvgPath(points: readonly DrawingPoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x} ${p.y} L ${p.x + 0.1} ${p.y + 0.1}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = roundCoord((points[i].x + points[i + 1].x) / 2);
    const midY = roundCoord((points[i].y + points[i + 1].y) / 2);
    d += ` Q ${points[i].x} ${points[i].y} ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

/**
 * Computes arrowhead wing coordinates for an arrow from `start` to `end`.
 */
export function computeArrowHead(
  start: DrawingPoint,
  end: DrawingPoint,
  headLength = 12,
): { left: DrawingPoint; right: DrawingPoint } {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const spread = Math.PI / 6;
  return {
    left: {
      x: roundCoord(end.x - headLength * Math.cos(angle - spread)),
      y: roundCoord(end.y - headLength * Math.sin(angle - spread)),
    },
    right: {
      x: roundCoord(end.x - headLength * Math.cos(angle + spread)),
      y: roundCoord(end.y - headLength * Math.sin(angle + spread)),
    },
  };
}

function pointToSegmentDistance(p: DrawingPoint, a: DrawingPoint, b: DrawingPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

function segmentsIntersect(
  a: DrawingPoint,
  b: DrawingPoint,
  c: DrawingPoint,
  d: DrawingPoint,
): boolean {
  const cross = (p: DrawingPoint, q: DrawingPoint, r: DrawingPoint) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function segmentToSegmentDistance(
  a: DrawingPoint,
  b: DrawingPoint,
  c: DrawingPoint,
  d: DrawingPoint,
): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointToSegmentDistance(a, c, d),
    pointToSegmentDistance(b, c, d),
    pointToSegmentDistance(c, a, b),
    pointToSegmentDistance(d, a, b),
  );
}

function getStrokeHitSegments(stroke: DrawingStroke): Array<[DrawingPoint, DrawingPoint]> {
  const pts = stroke.points;
  if (pts.length === 0) return [];
  if (stroke.tool === 'rect' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const minX = Math.min(start.x, end.x);
    const maxX = Math.max(start.x, end.x);
    const minY = Math.min(start.y, end.y);
    const maxY = Math.max(start.y, end.y);
    return [
      [{ x: minX, y: minY }, { x: maxX, y: minY }],
      [{ x: maxX, y: minY }, { x: maxX, y: maxY }],
      [{ x: maxX, y: maxY }, { x: minX, y: maxY }],
      [{ x: minX, y: maxY }, { x: minX, y: minY }],
    ];
  }
  if (stroke.tool === 'arrow' && pts.length >= 2) {
    return [[pts[0], pts[pts.length - 1]]];
  }
  if (pts.length === 1) {
    return [[pts[0], pts[0]]];
  }
  const segments: Array<[DrawingPoint, DrawingPoint]> = [];
  for (let i = 0; i < pts.length - 1; i++) {
    segments.push([pts[i], pts[i + 1]]);
  }
  return segments;
}

function getStrokeHitThreshold(stroke: DrawingStroke, tolerance: number): number {
  const visualRadius = stroke.tool === 'highlighter' ? stroke.width * 2.5 : stroke.width * 1.5;
  return Math.max(tolerance, visualRadius);
}

/**
 * Hit-tests whether a point `(x, y)` intersects a given stroke (used by the Eraser tool).
 */
export function hitTestStroke(
  stroke: DrawingStroke,
  point: DrawingPoint,
  tolerance = 14,
): boolean {
  const segments = getStrokeHitSegments(stroke);
  if (segments.length === 0) return false;
  const threshold = getStrokeHitThreshold(stroke, tolerance);
  return segments.some(([a, b]) => pointToSegmentDistance(point, a, b) <= threshold);
}

/**
 * Hit-tests whether a drag swipe from `from` to `to` intersects a stroke so fast
 * eraser movements never skip over thin strokes.
 */
export function hitTestStrokeSegment(
  stroke: DrawingStroke,
  from: DrawingPoint,
  to: DrawingPoint,
  tolerance = 14,
): boolean {
  const segments = getStrokeHitSegments(stroke);
  if (segments.length === 0) return false;
  const threshold = getStrokeHitThreshold(stroke, tolerance);
  return segments.some(([a, b]) => segmentToSegmentDistance(from, to, a, b) <= threshold);
}

export interface CompactDrawingDraft {
  id: string;
  tool: DrawingStrokeKind;
  color: string;
  width: number;
  pts: number[];
  authorId: number;
  authorName: string;
  createdAt: number;
}

/**
 * Encodes an in-progress drawing stroke using a flat `[x0, y0, x1, y1, ...]` coordinate
 * array to cut live Awareness MQTT payload size by more than half.
 */
export function encodeCompactDrawingDraft(stroke: DrawingStroke): CompactDrawingDraft {
  const pts: number[] = [];
  const limit = Math.min(stroke.points.length, MAX_POINTS_PER_STROKE);
  for (let i = 0; i < limit; i++) {
    pts.push(roundCoord(stroke.points[i].x), roundCoord(stroke.points[i].y));
  }
  return {
    id: stroke.id.slice(0, 64),
    tool: stroke.tool,
    color: sanitizeHexColor(stroke.color),
    width: Math.max(1, Math.min(32, stroke.width)),
    pts,
    authorId: stroke.authorId,
    authorName: sanitizeDisplayName(stroke.authorName),
    createdAt: stroke.createdAt,
  };
}

/**
 * Sanitizes a stroke loaded from Yjs or live Awareness (supports both standard
 * `{ points: [{x, y}] }` and compact `{ pts: [x0, y0, ...] }` wire formats).
 */
export function sanitizeDrawingStroke(raw: unknown, idx: number): DrawingStroke | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<DrawingStroke> & { pts?: unknown };

  const tool: DrawingStrokeKind =
    typeof s.tool === 'string' && VALID_KINDS.has(s.tool)
      ? (s.tool as DrawingStrokeKind)
      : 'pen';

  const cleanPoints: DrawingPoint[] = [];
  if (Array.isArray(s.points)) {
    for (let i = 0; i < Math.min(s.points.length, MAX_POINTS_PER_STROKE); i++) {
      const pt = s.points[i] as Partial<DrawingPoint> | undefined;
      if (
        pt &&
        typeof pt.x === 'number' &&
        typeof pt.y === 'number' &&
        Number.isFinite(pt.x) &&
        Number.isFinite(pt.y)
      ) {
        cleanPoints.push({ x: roundCoord(pt.x), y: roundCoord(pt.y) });
      }
    }
  } else if (Array.isArray(s.pts)) {
    const maxCoords = Math.min(s.pts.length - (s.pts.length % 2), MAX_POINTS_PER_STROKE * 2);
    for (let i = 0; i < maxCoords; i += 2) {
      const x = s.pts[i];
      const y = s.pts[i + 1];
      if (
        typeof x === 'number' &&
        typeof y === 'number' &&
        Number.isFinite(x) &&
        Number.isFinite(y)
      ) {
        cleanPoints.push({ x: roundCoord(x), y: roundCoord(y) });
      }
    }
  }
  if (cleanPoints.length === 0) return null;

  const width =
    typeof s.width === 'number' && Number.isFinite(s.width)
      ? Math.max(1, Math.min(32, s.width))
      : 3;

  return {
    id: typeof s.id === 'string' && s.id.length > 0 ? s.id.slice(0, 64) : `stroke-${idx}`,
    tool,
    color: sanitizeHexColor(s.color),
    width,
    points: cleanPoints,
    authorId: typeof s.authorId === 'number' ? s.authorId : 0,
    authorName: sanitizeDisplayName(s.authorName),
    createdAt: typeof s.createdAt === 'number' ? s.createdAt : 0,
  };
}
