import { useCallback, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Eraser,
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
import type { CollabSession } from '@/lib/collab';
import { randomId } from '@/lib/crypto';
import {
  DRAWING_COLORS,
  DRAWING_WIDTHS,
  appendPointSimplified,
  computeArrowHead,
  hitTestStroke,
  pointsToSvgPath,
} from '@/lib/drawing';
import type { DrawingPoint, DrawingStroke, DrawingTool } from '@/types';

interface DrawingOverlayProps {
  session: CollabSession;
  strokes: DrawingStroke[];
  active: boolean;
  visible: boolean;
  whiteboard: boolean;
  readOnly: boolean;
  userName: string;
  scrollOffset: { left: number; top: number };
  onToggleWhiteboard: () => void;
  onExitDrawMode: () => void;
}

function renderStrokeElement(stroke: DrawingStroke) {
  const pts = stroke.points;
  if (pts.length === 0) return null;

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
        stroke={stroke.color}
        strokeWidth={stroke.width}
        strokeLinejoin="round"
      />
    );
  }

  if (stroke.tool === 'arrow' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const head = computeArrowHead(start, end, Math.max(10, stroke.width * 3.2));
    return (
      <g key={stroke.id} stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round">
        <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} />
        <path
          d={`M ${head.left.x} ${head.left.y} L ${end.x} ${end.y} L ${head.right.x} ${head.right.y}`}
          fill="none"
          strokeLinejoin="round"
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
      stroke={stroke.color}
      strokeWidth={isHighlighter ? stroke.width * 4 : stroke.width}
      strokeOpacity={isHighlighter ? 0.32 : 0.96}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

const TOOL_ITEMS: Array<{ id: DrawingTool; label: string; icon: typeof PenTool }> = [
  { id: 'pen', label: 'Pen', icon: PenTool },
  { id: 'highlighter', label: 'Highlighter', icon: Highlighter },
  { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  { id: 'rect', label: 'Box', icon: Square },
  { id: 'eraser', label: 'Eraser (click or drag over strokes)', icon: Eraser },
];

export function DrawingOverlay({
  session,
  strokes,
  active,
  visible,
  whiteboard,
  readOnly,
  userName,
  scrollOffset,
  onToggleWhiteboard,
  onExitDrawMode,
}: DrawingOverlayProps) {
  const [tool, setTool] = useState<DrawingTool>('pen');
  const [color, setColor] = useState<string>(DRAWING_COLORS[0].hex);
  const [width, setWidth] = useState<number>(DRAWING_WIDTHS[1].value);
  const [draftStroke, setDraftStroke] = useState<DrawingStroke | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const isDrawingRef = useRef(false);
  const draftRef = useRef<DrawingStroke | null>(null);

  const toDocPoint = useCallback(
    (clientX: number, clientY: number): DrawingPoint | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      return {
        x: clientX - rect.left + scrollOffset.left,
        y: clientY - rect.top + scrollOffset.top,
      };
    },
    [scrollOffset.left, scrollOffset.top],
  );

  const eraseAtPoint = useCallback(
    (pt: DrawingPoint) => {
      for (let i = strokes.length - 1; i >= 0; i--) {
        if (hitTestStroke(strokes[i], pt)) {
          session.removeDrawingStroke(strokes[i].id);
          return;
        }
      }
    },
    [session, strokes],
  );

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!active || readOnly || e.button !== 0) return;
    const pt = toDocPoint(e.clientX, e.clientY);
    if (!pt) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;

    if (tool === 'eraser') {
      eraseAtPoint(pt);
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
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDrawingRef.current || !active || readOnly) return;
    const pt = toDocPoint(e.clientX, e.clientY);
    if (!pt) return;

    if (tool === 'eraser') {
      eraseAtPoint(pt);
      return;
    }

    const current = draftRef.current;
    if (!current) return;

    const nextPoints =
      current.tool === 'arrow' || current.tool === 'rect'
        ? [current.points[0], pt]
        : appendPointSimplified(current.points, pt);

    if (nextPoints === current.points) return;
    const updated = { ...current, points: nextPoints };
    draftRef.current = updated;
    setDraftStroke(updated);
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const finished = draftRef.current;
    draftRef.current = null;
    setDraftStroke(null);
    if (finished && finished.points.length > 0) {
      session.addDrawingStroke(finished);
    }
  };

  const showCanvas = visible || active;

  return (
    <>
      {showCanvas && (
        <div
          className={`absolute inset-0 z-10 overflow-hidden ${
            active && !readOnly ? 'pointer-events-auto' : 'pointer-events-none'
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
              active && !readOnly
                ? tool === 'eraser'
                  ? 'cursor-cell'
                  : 'cursor-crosshair'
                : 'pointer-events-none'
            }`}
            style={{ touchAction: active ? 'none' : 'auto' }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
          >
            <g transform={`translate(${-scrollOffset.left}, ${-scrollOffset.top})`}>
              {strokes.map((s) => renderStrokeElement(s))}
              {draftStroke && renderStrokeElement(draftStroke)}
            </g>
          </svg>
        </div>
      )}

      {/* Compact Primer Drawing Toolbar (visible only while Draw mode is active) */}
      {active && !readOnly && (
        <div
          role="toolbar"
          aria-label="Drawing annotation tools"
          className="absolute top-2 left-1/2 z-20 -translate-x-1/2 flex flex-wrap items-center justify-center gap-1 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-overlay)] px-2 py-1 shadow-[var(--shadow-overlay)] max-w-[calc(100%-16px)]"
        >
          {TOOL_ITEMS.map(({ id, label, icon: Icon }) => (
            <Tooltip key={id}>
              <TooltipTrigger asChild>
                <Button
                  variant="toggle"
                  size="icon"
                  aria-pressed={tool === id}
                  aria-label={label}
                  onClick={() => setTool(id)}
                  className="h-[26px] w-[26px]"
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{label}</TooltipContent>
            </Tooltip>
          ))}

          <Separator orientation="vertical" className="mx-0.5 h-4" />

          {/* Primer Color Swatches */}
          <div className="flex items-center gap-1 px-0.5" role="group" aria-label="Stroke color">
            {DRAWING_COLORS.map((swatch) => (
              <button
                key={swatch.hex}
                type="button"
                aria-label={`Color ${swatch.label}`}
                aria-pressed={color === swatch.hex}
                onClick={() => {
                  setColor(swatch.hex);
                  if (tool === 'eraser') setTool('pen');
                }}
                className={`h-4 w-4 rounded-full cursor-pointer transition-transform focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                  color === swatch.hex
                    ? 'scale-115 ring-2 ring-[var(--fg-default)] ring-offset-1 ring-offset-[var(--bg-overlay)]'
                    : 'opacity-80 hover:opacity-100'
                }`}
                style={{ backgroundColor: swatch.hex }}
              />
            ))}
          </div>

          <Separator orientation="vertical" className="mx-0.5 h-4" />

          {/* Stroke Width */}
          <div className="flex items-center gap-0.5" role="group" aria-label="Stroke width">
            {DRAWING_WIDTHS.map((w) => (
              <Button
                key={w.label}
                variant="toggle"
                size="sm"
                aria-pressed={width === w.value}
                onClick={() => setWidth(w.value)}
                className="h-[24px] w-[24px] p-0 font-mono text-[11px]"
              >
                {w.label}
              </Button>
            ))}
          </div>

          <Separator orientation="vertical" className="mx-0.5 h-4" />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="toggle"
                size="sm"
                aria-pressed={whiteboard}
                onClick={onToggleWhiteboard}
                className="h-[26px] px-2 text-[11.5px]"
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Board</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {whiteboard ? 'Switch to Draw Over Code (transparent)' : 'Switch to solid Whiteboard'}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                disabled={strokes.length === 0}
                onClick={() => session.undoLastDrawingStroke()}
                aria-label="Undo last stroke"
                className="h-[26px] w-[26px]"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Undo last drawing stroke</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                disabled={strokes.length === 0}
                onClick={() => session.clearDrawings()}
                aria-label="Clear all drawings"
                className="h-[26px] w-[26px] text-[var(--danger-fg)] hover:text-[var(--danger-fg)]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Clear all room drawings</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="default"
                size="sm"
                onClick={onExitDrawMode}
                className="h-[26px] px-2 text-[11.5px]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Done</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Exit draw mode and resume editing code</TooltipContent>
          </Tooltip>
        </div>
      )}
    </>
  );
}
