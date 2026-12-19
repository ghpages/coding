export const MERMAID_MIN_ZOOM = 0.25;
export const MERMAID_MAX_ZOOM = 4;
export const MERMAID_ZOOM_STEP = 0.25;

export interface SvgDimensions {
  width: number;
  height: number;
}

export function clampMermaidZoom(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  const clamped = Math.min(MERMAID_MAX_ZOOM, Math.max(MERMAID_MIN_ZOOM, scale));
  return Math.round(clamped * 100) / 100;
}

/**
 * Steps zoom up or down cleanly to the next 25% increment (e.g. 1.12 -> 1.25 on +1, 1.0 on -1).
 */
export function stepMermaidZoom(current: number, direction: 1 | -1): number {
  const safe = clampMermaidZoom(current);
  const eps = 1e-6;
  const target =
    direction > 0
      ? (Math.floor(safe / MERMAID_ZOOM_STEP + eps) + 1) * MERMAID_ZOOM_STEP
      : (Math.ceil(safe / MERMAID_ZOOM_STEP - eps) - 1) * MERMAID_ZOOM_STEP;
  return clampMermaidZoom(target);
}

/**
 * Smooth exponential zoom from Ctrl/Cmd+wheel or trackpad pinch deltaY.
 */
export function zoomFromWheelDelta(current: number, deltaY: number): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return clampMermaidZoom(current);
  const clampedDelta = Math.max(-180, Math.min(180, deltaY));
  const factor = Math.exp(-clampedDelta * 0.004);
  return clampMermaidZoom(clampMermaidZoom(current) * factor);
}

export function formatZoomPercent(zoom: number): string {
  return `${Math.round(clampMermaidZoom(zoom) * 100)}%`;
}

/**
 * Extracts the intrinsic width & height of a Mermaid-rendered SVG from its viewBox
 * (or numeric width/height attributes as fallback).
 */
export function parseSvgIntrinsicSize(svgMarkup: string): SvgDimensions | null {
  if (!svgMarkup) return null;
  const svgTagMatch = svgMarkup.match(/<svg\b[^>]*>/i);
  if (!svgTagMatch) return null;
  const tag = svgTagMatch[0];

  const viewBoxMatch = tag.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
  if (viewBoxMatch) {
    const parts = viewBoxMatch[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3])) {
      if (parts[2] > 0 && parts[3] > 0) {
        return { width: parts[2], height: parts[3] };
      }
    }
  }

  const widthMatch = tag.match(/\bwidth\s*=\s*["']\s*([0-9]+(?:\.[0-9]+)?)(?:px)?\s*["']/i);
  const heightMatch = tag.match(/\bheight\s*=\s*["']\s*([0-9]+(?:\.[0-9]+)?)(?:px)?\s*["']/i);
  if (widthMatch && heightMatch) {
    const width = Number(widthMatch[1]);
    const height = Number(heightMatch[1]);
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
      return { width, height };
    }
  }

  return null;
}

/**
 * Computes crisp vector target dimensions for a Mermaid SVG so that:
 * - zoom = 1.0 matches the default fit-to-container display size
 * - zoom > 1.0 scales proportionally upward (enabling crisp scroll & drag-pan)
 * - zoom < 1.0 shrinks proportionally without leaving extra vertical gaps
 */
export function computeScaledSvgDimensions(
  intrinsic: SvgDimensions | null,
  containerWidth: number,
  zoom: number,
): SvgDimensions | null {
  if (!intrinsic || intrinsic.width <= 0 || intrinsic.height <= 0) return null;
  const safeZoom = clampMermaidZoom(zoom);
  const baseWidth =
    Number.isFinite(containerWidth) && containerWidth > 0
      ? Math.min(intrinsic.width, containerWidth)
      : intrinsic.width;
  const aspect = intrinsic.height / intrinsic.width;
  const baseHeight = baseWidth * aspect;
  return {
    width: Math.max(1, Math.round(baseWidth * safeZoom)),
    height: Math.max(1, Math.round(baseHeight * safeZoom)),
  };
}
