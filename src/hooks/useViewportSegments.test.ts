import { describe, expect, it } from 'vitest';
import { computeViewportSegmentsLayout } from './useViewportSegments';

describe('computeViewportSegmentsLayout (Duo, phone, tablet, desktop)', () => {
  it('detects Surface Duo dual-portrait (vertical fold) and computes exact hinge gap', () => {
    // Surface Duo 1 dual-portrait: two 540x720 screens with a 34px physical hinge
    const layout = computeViewportSegmentsLayout(
      [
        { left: 0, top: 0, width: 540, height: 720, right: 540, bottom: 720 },
        { left: 574, top: 0, width: 540, height: 720, right: 1114, bottom: 720 },
      ],
      1114,
      720,
    );
    expect(layout).toEqual({
      foldMode: 'vertical-fold',
      formFactor: 'duo',
      pane1Size: 540,
      hingeSize: 34,
      pane2Size: 540,
    });
  });

  it('detects Surface Duo dual-landscape (horizontal fold) and computes exact hinge height', () => {
    // Surface Duo 1 dual-landscape: two 720x540 stacked screens with a 34px horizontal hinge
    const layout = computeViewportSegmentsLayout(
      [
        { left: 0, top: 0, width: 720, height: 540, right: 720, bottom: 540 },
        { left: 0, top: 574, width: 720, height: 540, right: 720, bottom: 1114 },
      ],
      720,
      1114,
    );
    expect(layout).toEqual({
      foldMode: 'horizontal-fold',
      formFactor: 'duo',
      pane1Size: 540,
      hingeSize: 34,
      pane2Size: 540,
    });
  });

  it('classifies standard phone, tablet, and desktop form factors accurately', () => {
    expect(computeViewportSegmentsLayout(null, 390, 844).formFactor).toBe('phone');
    expect(computeViewportSegmentsLayout(null, 768, 1024).formFactor).toBe('tablet');
    expect(computeViewportSegmentsLayout(null, 1024, 768).formFactor).toBe('tablet');
    expect(computeViewportSegmentsLayout(null, 1440, 900).formFactor).toBe('desktop');
  });

  it('falls back to CSS media query hints when window.viewport.segments is absent', () => {
    const hint = computeViewportSegmentsLayout(null, 1114, 720, { horizontal2: true });
    expect(hint.foldMode).toBe('vertical-fold');
    expect(hint.formFactor).toBe('duo');
  });
});
