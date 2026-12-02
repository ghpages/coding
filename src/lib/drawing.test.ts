import { describe, expect, it } from 'vitest';
import {
  appendPointSimplified,
  computeArrowHead,
  hitTestStroke,
  pointsToSvgPath,
  sanitizeDrawingStroke,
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
});
