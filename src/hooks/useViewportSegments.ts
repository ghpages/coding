import { useEffect, useState } from 'react';

export type FoldMode = 'none' | 'vertical-fold' | 'horizontal-fold';
export type DeviceFormFactor = 'phone' | 'tablet' | 'duo' | 'desktop';

export interface ViewportSegmentRect {
  left: number;
  top: number;
  width: number;
  height: number;
  right?: number;
  bottom?: number;
}

export interface ViewportSegmentsState {
  foldMode: FoldMode;
  formFactor: DeviceFormFactor;
  /** Width (for vertical-fold) or height (for horizontal-fold) of the first physical screen segment in CSS px */
  pane1Size: number | null;
  /** Physical hinge/fold gap in CSS px between segment 0 and segment 1 */
  hingeSize: number;
  /** Width (for vertical-fold) or height (for horizontal-fold) of the second physical screen segment in CSS px */
  pane2Size: number | null;
}

interface WindowWithViewport extends Window {
  viewport?: {
    segments?: readonly ViewportSegmentRect[] | null;
  };
}

/**
 * Pure layout calculator for W3C Viewport Segments (Surface Duo, Galaxy Z Fold, Pixel Fold)
 * plus standard phone / tablet / desktop form factors.
 */
export function computeViewportSegmentsLayout(
  segments: readonly ViewportSegmentRect[] | null | undefined,
  innerWidth: number,
  _innerHeight: number,
  mediaHint?: { horizontal2?: boolean; vertical2?: boolean },
): ViewportSegmentsState {
  if (segments && segments.length >= 2) {
    const s0 = segments[0];
    const s1 = segments[1];
    const s0Bottom = s0.bottom ?? s0.top + s0.height;

    // Side-by-side screens (e.g. Surface Duo dual-portrait / book mode)
    if (Math.abs(s1.left - s0.left) > Math.abs(s1.top - s0.top)) {
      const leftSeg = s0.left <= s1.left ? s0 : s1;
      const rightSeg = s0.left <= s1.left ? s1 : s0;
      const leftRight = leftSeg.right ?? leftSeg.left + leftSeg.width;
      const hinge = Math.max(0, Math.round(rightSeg.left - leftRight));
      return {
        foldMode: 'vertical-fold',
        formFactor: 'duo',
        pane1Size: Math.max(1, Math.round(leftSeg.width)),
        hingeSize: hinge,
        pane2Size: Math.max(1, Math.round(rightSeg.width)),
      };
    }

    // Stacked screens (e.g. Surface Duo dual-landscape / laptop posture)
    const topSeg = s0.top <= s1.top ? s0 : s1;
    const bottomSeg = s0.top <= s1.top ? s1 : s0;
    const topBottom = topSeg.bottom ?? topSeg.top + topSeg.height;
    const hinge = Math.max(0, Math.round(bottomSeg.top - (s0.top <= s1.top ? s0Bottom : topBottom)));
    return {
      foldMode: 'horizontal-fold',
      formFactor: 'duo',
      pane1Size: Math.max(1, Math.round(topSeg.height)),
      hingeSize: hinge,
      pane2Size: Math.max(1, Math.round(bottomSeg.height)),
    };
  }

  if (mediaHint?.horizontal2) {
    return {
      foldMode: 'vertical-fold',
      formFactor: 'duo',
      pane1Size: null,
      hingeSize: 0,
      pane2Size: null,
    };
  }
  if (mediaHint?.vertical2) {
    return {
      foldMode: 'horizontal-fold',
      formFactor: 'duo',
      pane1Size: null,
      hingeSize: 0,
      pane2Size: null,
    };
  }

  const formFactor: DeviceFormFactor =
    innerWidth < 640 ? 'phone' : innerWidth <= 1024 ? 'tablet' : 'desktop';

  return {
    foldMode: 'none',
    formFactor,
    pane1Size: null,
    hingeSize: 0,
    pane2Size: null,
  };
}

function readCurrentViewportSegments(): ViewportSegmentsState {
  if (typeof window === 'undefined') {
    return {
      foldMode: 'none',
      formFactor: 'desktop',
      pane1Size: null,
      hingeSize: 0,
      pane2Size: null,
    };
  }
  const win = window as WindowWithViewport;
  const segments = win.viewport?.segments ?? null;
  const horizontal2 =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(horizontal-viewport-segments: 2)').matches
      : false;
  const vertical2 =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(vertical-viewport-segments: 2)').matches
      : false;

  return computeViewportSegmentsLayout(segments, window.innerWidth, window.innerHeight, {
    horizontal2,
    vertical2,
  });
}

/**
 * Tracks dual-screen foldable geometry (Surface Duo / Fold via W3C Viewport Segments API)
 * as well as phone / tablet / desktop breakpoints across resizes and posture rotations.
 */
export function useViewportSegments(): ViewportSegmentsState {
  const [state, setState] = useState<ViewportSegmentsState>(() => readCurrentViewportSegments());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => {
      const next = readCurrentViewportSegments();
      setState((prev) =>
        prev.foldMode === next.foldMode &&
        prev.formFactor === next.formFactor &&
        prev.pane1Size === next.pane1Size &&
        prev.hingeSize === next.hingeSize &&
        prev.pane2Size === next.pane2Size
          ? prev
          : next,
      );
    };

    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    const mqH =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(horizontal-viewport-segments: 2)')
        : null;
    const mqV =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(vertical-viewport-segments: 2)')
        : null;
    mqH?.addEventListener?.('change', update);
    mqV?.addEventListener?.('change', update);

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      mqH?.removeEventListener?.('change', update);
      mqV?.removeEventListener?.('change', update);
    };
  }, []);

  return state;
}
