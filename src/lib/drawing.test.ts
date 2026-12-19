import { describe, expect, it } from 'vitest';
import {
  AUTHOR_LABEL_AUTO_HIDE_MS,
  CANONICAL_CODE_CHAR_WIDTH,
  CANONICAL_CODE_LINE_HEIGHT,
  appendPointSimplified,
  buildColorPalette,
  computeArrowHead,
  docToViewportPoint,
  extractPeerDrawingPoint,
  findAuthorLabelAtPoint,
  getAuthorLabelRemainingMs,
  hitTestStroke,
  hitTestStrokeSegment,
  pointsToSvgPath,
  resolveStrokeSeenAt,
  sanitizeDrawingStroke,
  selectStrokeAuthorLabels,
  viewportToDocPoint,
} from './drawing';
import type { DrawingStroke } from '@/types';

describe('drawing geometry, hit-testing & sanitization', () => {
  it('simplifies close points and builds smooth SVG paths', () => {
    let pts = appendPointSimplified([], { x: 10, y: 10 });
    pts = appendPointSimplified(pts, { x: 11, y: 11 }, 3); // skipped
    pts = appendPointSimplified(pts, { x: 20, y: 15 }, 3);
    pts = appendPointSimplified(pts, { x: 35, y: 30 }, 3);

    expect(pts).toHaveLength(3);
    const path = pointsToSvgPath(pts);
    expect(path.startsWith('M 10 10 Q 20 15')).toBe(true);
    expect(path.endsWith('L 35 30')).toBe(true);
  });

  it('computes arrowhead geometry and hit-tests pen, arrow, and rect strokes for eraser', () => {
    const head = computeArrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 10);
    expect(head.left.x).toBeLessThan(100);
    expect(head.right.x).toBeLessThan(100);
    expect(head.left.y).toBeGreaterThan(0);
    expect(head.right.y).toBeLessThan(0);
    expect(head.left.y).toBe(-head.right.y);

    const penStroke: DrawingStroke = {
      id: 's1',
      tool: 'pen',
      color: '#2f81f7',
      width: 3,
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      authorId: 1,
      authorName: 'Alice',
      createdAt: 1000,
    };
    expect(hitTestStroke(penStroke, { x: 50, y: 4 })).toBe(true);
    expect(hitTestStroke(penStroke, { x: 50, y: 40 })).toBe(false);

    const rectStroke: DrawingStroke = {
      ...penStroke,
      id: 's2',
      tool: 'rect',
      points: [
        { x: 10, y: 10 },
        { x: 110, y: 110 },
      ],
    };
    expect(hitTestStroke(rectStroke, { x: 10, y: 60 })).toBe(true);
    expect(hitTestStroke(rectStroke, { x: 60, y: 60 })).toBe(false);

    // Fast eraser swipe crossing a thin horizontal line from above to below
    expect(hitTestStrokeSegment(penStroke, { x: 50, y: -40 }, { x: 50, y: 40 })).toBe(true);
    expect(hitTestStrokeSegment(penStroke, { x: 150, y: -40 }, { x: 150, y: 40 })).toBe(false);
  });

  it('sanitizes untrusted remote stroke objects safely', () => {
    const clean = sanitizeDrawingStroke(
      {
        id: 'ok-1',
        tool: 'highlighter',
        color: 'javascript:alert(1)',
        width: 999,
        points: [{ x: 12.345, y: 45.678 }, { x: NaN, y: 10 }],
        authorId: 7,
        authorName: 'Bob\x00',
        createdAt: 123,
      },
      0,
    );
    expect(clean).toEqual({
      id: 'ok-1',
      tool: 'highlighter',
      color: '#2f81f7',
      width: 32,
      points: [{ x: 12.3, y: 45.7 }],
      authorId: 7,
      authorName: 'Bob',
      createdAt: 123,
    });
    expect(sanitizeDrawingStroke({ points: [] }, 0)).toBeNull();
  });

  it('places user color first in palette and de-clutters stroke author labels per cluster', () => {
    const palette = buildColorPalette('#39c5cf');
    expect(palette[0].hex).toBe('#39c5cf');
    expect(palette[0].isUserColor).toBe(true);
    expect(palette.filter((p) => p.hex === '#39c5cf')).toHaveLength(1);

    const strokes: DrawingStroke[] = [
      {
        id: 'a1',
        tool: 'pen',
        color: '#2f81f7',
        width: 3,
        points: [{ x: 10, y: 10 }, { x: 40, y: 20 }],
        authorId: 1,
        authorName: 'Alice',
        createdAt: 1,
      },
      {
        id: 'a2',
        tool: 'pen',
        color: '#2f81f7',
        width: 3,
        points: [{ x: 45, y: 25 }, { x: 60, y: 30 }],
        authorId: 1,
        authorName: 'Alice',
        createdAt: 2,
      },
      {
        id: 'b1',
        tool: 'arrow',
        color: '#3fb950',
        width: 3,
        points: [{ x: 20, y: 20 }, { x: 55, y: 28 }],
        authorId: 2,
        authorName: 'Bob',
        createdAt: 3,
      },
      {
        id: 'a3',
        tool: 'rect',
        color: '#2f81f7',
        width: 3,
        points: [{ x: 300, y: 260 }, { x: 380, y: 310 }],
        authorId: 1,
        authorName: 'Alice',
        createdAt: 4,
      },
    ];

    const labels = selectStrokeAuthorLabels(strokes, 120);
    // a1 & a2 are close (Alice keeps newest a2); b1 is Bob (kept); a3 is far away (Alice gets second label)
    expect(labels.map((l) => l.id)).toEqual(['a2', 'b1', 'a3']);
  });

  it('aligns drawing coordinates across different gutter widths, viewport margins, and monospace font metrics', () => {
    // Host: line numbers ON (originLeft = 56px), JetBrains Mono 8.1px char width, 22.275px line height
    const hostMetrics = {
      originLeft: 56,
      originTop: 12,
      scaleX: 8.1 / CANONICAL_CODE_CHAR_WIDTH,
      scaleY: 22.275 / CANONICAL_CODE_LINE_HEIGHT,
    };
    // Host clicks right on column 6 ("n" in "const nums") on line 8 (index 7)
    const hostScreenX = hostMetrics.originLeft + 6 * 8.1;
    const hostScreenY = hostMetrics.originTop + 7 * 22.275;
    const docPt = viewportToDocPoint(hostScreenX, hostScreenY, { left: 0, top: 0 }, hostMetrics);

    // Audience: line numbers OFF (originLeft = 10px), Windows Consolas 7.4px char width, 21px line height
    const audienceMetrics = {
      originLeft: 10,
      originTop: 12,
      scaleX: 7.4 / CANONICAL_CODE_CHAR_WIDTH,
      scaleY: 21 / CANONICAL_CODE_LINE_HEIGHT,
    };
    const audienceScreen = docToViewportPoint(docPt, { left: 0, top: 0 }, audienceMetrics);

    // Audience renders at EXACTLY column 6 (10 + 6 * 7.4) and line 8 (12 + 7 * 21)!
    expect(audienceScreen.x).toBeCloseTo(10 + 6 * 7.4, 1);
    expect(audienceScreen.y).toBeCloseTo(12 + 7 * 21, 1);

    // Soft-wrapped lines (`Wrap: on` on narrow Audience): Line 1 & Line 4 each wrap into 2 visual lines,
    // pushing Line 8 (`const nums`) down by 2 visual lines (+44.55px). Stroke MUST still land on Line 8!
    const lh = 22.275;
    const hostLineTops = [0, lh, 2 * lh, 3 * lh, 4 * lh, 5 * lh, 6 * lh, 7 * lh, 8 * lh];
    // On Audience: line 1 takes 2*lh, line 4 takes 2*lh -> line 8 starts at 9*lh instead of 7*lh!
    const wrappedLineTops = [0, 2 * lh, 3 * lh, 4 * lh, 6 * lh, 7 * lh, 8 * lh, 9 * lh, 10 * lh];
    const hostWrappedPt = viewportToDocPoint(
      56 + 6 * 8.1,
      12 + 7.5 * lh,
      { left: 0, top: 0 },
      { ...hostMetrics, lineTops: hostLineTops },
    );
    const audienceWrappedScreen = docToViewportPoint(
      hostWrappedPt,
      { left: 0, top: 0 },
      { originLeft: 46, originTop: 12, scaleX: 1, scaleY: 1, lineTops: wrappedLineTops },
    );
    // Lands dead-center on Audience's wrapped Line 8 (`12 + 9.5 * lh`), NOT 2 lines too high!
    expect(audienceWrappedScreen.y).toBeCloseTo(12 + 9.5 * lh, 1);
  });

  it('auto-hides author labels after timeout and reveals the owning cluster label on hover', () => {
    const now = 1_700_000_000_000;
    const strokes: DrawingStroke[] = [
      {
        id: 'old-1',
        tool: 'pen',
        color: '#2f81f7',
        width: 3,
        points: [
          { x: 10, y: 10 },
          { x: 50, y: 10 },
        ],
        authorId: 1,
        authorName: 'Alice',
        createdAt: now - 120_000, // 2 minutes old (historical)
      },
      {
        id: 'fresh-1',
        tool: 'pen',
        color: '#2f81f7',
        width: 3,
        points: [
          { x: 60, y: 15 },
          { x: 90, y: 15 },
        ],
        authorId: 1,
        authorName: 'Alice',
        createdAt: now - 500, // fresh stroke in same spatial cluster as old-1
      },
      {
        id: 'bob-1',
        tool: 'arrow',
        color: '#3fb950',
        width: 3,
        points: [
          { x: 300, y: 200 },
          { x: 380, y: 200 },
        ],
        authorId: 2,
        authorName: 'Bob',
        createdAt: now - 300_000, // 5 minutes old
      },
    ];

    const labels = selectStrokeAuthorLabels(strokes, 120);
    expect(labels.map((l) => l.id)).toEqual(['fresh-1', 'bob-1']);
    expect(labels[0].strokeIds).toEqual(['fresh-1', 'old-1']);

    const seenAt = new Map<string, number>();
    for (const s of strokes) {
      seenAt.set(s.id, resolveStrokeSeenAt(s.createdAt, now));
    }
    expect(seenAt.get('old-1')).toBe(0);
    expect(seenAt.get('fresh-1')).toBe(now);
    expect(seenAt.get('bob-1')).toBe(0);

    // Alice's cluster has a fresh stroke -> visible immediately, auto-hides after AUTHOR_LABEL_AUTO_HIDE_MS
    expect(getAuthorLabelRemainingMs(labels[0], seenAt, now)).toBe(AUTHOR_LABEL_AUTO_HIDE_MS);
    expect(getAuthorLabelRemainingMs(labels[0], seenAt, now + AUTHOR_LABEL_AUTO_HIDE_MS)).toBe(0);
    // Bob's old stroke starts hidden immediately
    expect(getAuthorLabelRemainingMs(labels[1], seenAt, now)).toBe(0);

    // Hovering ANY stroke in Alice's cluster (even old-1) reveals Alice's label; unhover returns null
    expect(findAuthorLabelAtPoint(strokes, labels, { x: 30, y: 12 })).toBe('fresh-1');
    expect(findAuthorLabelAtPoint(strokes, labels, { x: 340, y: 202 })).toBe('bob-1');
    expect(findAuthorLabelAtPoint(strokes, labels, { x: 500, y: 500 })).toBeNull();
  });

  it('extracts remote peer drawing position prioritizing live stroke over idle drawing cursor', () => {
    expect(extractPeerDrawingPoint(undefined)).toBeNull();
    expect(extractPeerDrawingPoint({})).toBeNull();
    expect(
      extractPeerDrawingPoint({
        drawingCursor: { x: 120, y: 840, active: false },
      }),
    ).toEqual({ point: { x: 120, y: 840 }, isDrawing: false });
    expect(
      extractPeerDrawingPoint({
        drawingCursor: { x: 10, y: 20, active: false },
        drawingDraft: {
          points: [
            { x: 50, y: 100 },
            { x: 180, y: 1420 },
          ],
        },
      }),
    ).toEqual({ point: { x: 180, y: 1420 }, isDrawing: true });
  });
});
