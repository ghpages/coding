import { describe, expect, it } from 'vitest';
import {
  MERMAID_MAX_ZOOM,
  MERMAID_MIN_ZOOM,
  clampMermaidZoom,
  computeScaledSvgDimensions,
  formatZoomPercent,
  parseSvgIntrinsicSize,
  stepMermaidZoom,
  zoomFromWheelDelta,
} from './mermaidZoom';

describe('mermaidZoom', () => {
  it('clamps and rounds zoom scale safely', () => {
    expect(clampMermaidZoom(1)).toBe(1);
    expect(clampMermaidZoom(0.05)).toBe(MERMAID_MIN_ZOOM);
    expect(clampMermaidZoom(9)).toBe(MERMAID_MAX_ZOOM);
    expect(clampMermaidZoom(1.336)).toBe(1.34);
    expect(clampMermaidZoom(Number.NaN)).toBe(1);
    expect(clampMermaidZoom(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('steps zoom cleanly to 25% increments from both exact and intermediate scales', () => {
    expect(stepMermaidZoom(1, 1)).toBe(1.25);
    expect(stepMermaidZoom(1, -1)).toBe(0.75);
    expect(stepMermaidZoom(1.12, 1)).toBe(1.25);
    expect(stepMermaidZoom(1.12, -1)).toBe(1);
    expect(stepMermaidZoom(MERMAID_MAX_ZOOM, 1)).toBe(MERMAID_MAX_ZOOM);
    expect(stepMermaidZoom(MERMAID_MIN_ZOOM, -1)).toBe(MERMAID_MIN_ZOOM);
  });

  it('computes smooth wheel zoom within bounds', () => {
    expect(zoomFromWheelDelta(1, -100)).toBeGreaterThan(1);
    expect(zoomFromWheelDelta(1, 100)).toBeLessThan(1);
    expect(zoomFromWheelDelta(1, 0)).toBe(1);
    expect(zoomFromWheelDelta(MERMAID_MAX_ZOOM, -500)).toBe(MERMAID_MAX_ZOOM);
    expect(zoomFromWheelDelta(MERMAID_MIN_ZOOM, 500)).toBe(MERMAID_MIN_ZOOM);
  });

  it('formats zoom percentages cleanly', () => {
    expect(formatZoomPercent(1)).toBe('100%');
    expect(formatZoomPercent(1.25)).toBe('125%');
    expect(formatZoomPercent(0.5)).toBe('50%');
  });

  it('parses intrinsic SVG dimensions from viewBox and falls back to numeric width/height', () => {
    expect(
      parseSvgIntrinsicSize(
        '<svg id="m1" width="100%" viewBox="0 0 420.5 190.2" style="max-width:420.5px"></svg>',
      ),
    ).toEqual({ width: 420.5, height: 190.2 });

    expect(
      parseSvgIntrinsicSize('<svg viewBox="-8, -8, 640, 320"></svg>'),
    ).toEqual({ width: 640, height: 320 });

    expect(
      parseSvgIntrinsicSize('<svg width="300px" height="150px"></svg>'),
    ).toEqual({ width: 300, height: 150 });

    expect(parseSvgIntrinsicSize('<svg width="100%" height="auto"></svg>')).toBeNull();
    expect(parseSvgIntrinsicSize('')).toBeNull();
  });

  it('computes scaled dimensions respecting container fit-to-width baseline', () => {
    // Narrower than container: 100% = intrinsic width
    expect(computeScaledSvgDimensions({ width: 400, height: 200 }, 720, 1)).toEqual({
      width: 400,
      height: 200,
    });
    expect(computeScaledSvgDimensions({ width: 400, height: 200 }, 720, 1.5)).toEqual({
      width: 600,
      height: 300,
    });
    expect(computeScaledSvgDimensions({ width: 400, height: 200 }, 720, 0.5)).toEqual({
      width: 200,
      height: 100,
    });

    // Wider than container: 100% fits container, 125% grows visibly larger than 100%
    expect(computeScaledSvgDimensions({ width: 1400, height: 700 }, 700, 1)).toEqual({
      width: 700,
      height: 350,
    });
    expect(computeScaledSvgDimensions({ width: 1400, height: 700 }, 700, 1.5)).toEqual({
      width: 1050,
      height: 525,
    });

    expect(computeScaledSvgDimensions(null, 700, 1.5)).toBeNull();
  });
});
