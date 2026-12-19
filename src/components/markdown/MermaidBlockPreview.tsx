import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Loader2,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { useI18n } from '@/hooks/useI18n';
import {
  MERMAID_MAX_ZOOM,
  MERMAID_MIN_ZOOM,
  computeScaledSvgDimensions,
  formatZoomPercent,
  parseSvgIntrinsicSize,
  stepMermaidZoom,
  zoomFromWheelDelta,
  type SvgDimensions,
} from '@/lib/mermaidZoom';
import type { ThemeMode } from '@/types';

interface MermaidBlockPreviewProps {
  chart: string;
  emptyLabel?: string;
  errorLabel?: string;
  renderingLabel?: string;
}

export function isMermaidLanguageTag(raw?: string | null): boolean {
  if (!raw) return false;
  const norm = raw.trim().toLowerCase();
  return norm === 'mermaid' || norm === 'mmd';
}

function getDocumentTheme(): ThemeMode {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function buildPrimerMermaidVariables(theme: ThemeMode) {
  if (theme === 'dark') {
    return {
      darkMode: true,
      background: '#0d1117',
      mainBkg: '#161b22',
      secondBkg: '#161b22',
      primaryColor: '#161b22',
      primaryBorderColor: '#30363d',
      primaryTextColor: '#e6edf3',
      secondaryColor: '#0d1117',
      secondaryBorderColor: '#4493f8',
      secondaryTextColor: '#e6edf3',
      tertiaryColor: '#161b22',
      tertiaryBorderColor: '#30363d',
      tertiaryTextColor: '#8b949e',
      clusterBkg: '#161b22',
      clusterBorder: '#30363d',
      lineColor: '#4493f8',
      edgeLabelBackground: '#0d1117',
      textColor: '#e6edf3',
      fontFamily:
        '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
      fontSize: '13px',
    };
  }

  return {
    darkMode: false,
    background: '#ffffff',
    mainBkg: '#f6f8fa',
    secondBkg: '#f6f8fa',
    primaryColor: '#f6f8fa',
    primaryBorderColor: '#d1d9e0',
    primaryTextColor: '#1f2328',
    secondaryColor: '#ffffff',
    secondaryBorderColor: '#0969da',
    secondaryTextColor: '#1f2328',
    tertiaryColor: '#f6f8fa',
    tertiaryBorderColor: '#d1d9e0',
    tertiaryTextColor: '#59636e',
    clusterBkg: '#f6f8fa',
    clusterBorder: '#d1d9e0',
    lineColor: '#0969da',
    edgeLabelBackground: '#ffffff',
    textColor: '#1f2328',
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
    fontSize: '13px',
  };
}

let mermaidRenderSeq = 0;

interface ZoomAnchor {
  prevZoom: number;
  offsetX: number;
  offsetY: number;
  scrollLeft: number;
  scrollTop: number;
  resetScroll?: boolean;
}

interface MermaidZoomViewportProps {
  svg: string;
  intrinsicSize: SvgDimensions | null;
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  fullscreen?: boolean;
  onExpand?: () => void;
  onCloseFullscreen?: () => void;
}

function MermaidZoomViewport({
  svg,
  intrinsicSize,
  zoom,
  onZoomChange,
  fullscreen = false,
  onExpand,
  onCloseFullscreen,
}: MermaidZoomViewportProps) {
  const { t } = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const svgHostRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const pendingAnchorRef = useRef<ZoomAnchor | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null>(null);

  const svgMarkup = useMemo(() => ({ __html: svg }), [svg]);

  // Track viewport width so 100% zoom always fits the container cleanly
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      // Subtract horizontal padding (16px * 2 = 32px)
      const inner = Math.max(0, el.clientWidth - 32);
      setContainerWidth((prev) => (prev === inner ? prev : inner));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fullscreen]);

  const applyZoomWithAnchor = useCallback(
    (nextZoom: number, anchorPoint?: { offsetX: number; offsetY: number }, resetScroll = false) => {
      const vp = viewportRef.current;
      const prevZoom = zoomRef.current;
      if (vp) {
        pendingAnchorRef.current = {
          prevZoom,
          offsetX: anchorPoint?.offsetX ?? vp.clientWidth / 2,
          offsetY: anchorPoint?.offsetY ?? vp.clientHeight / 2,
          scrollLeft: vp.scrollLeft,
          scrollTop: vp.scrollTop,
          resetScroll,
        };
      }
      onZoomChange(nextZoom);
    },
    [onZoomChange],
  );

  // Apply crisp SVG dimensions & restore scroll anchor synchronously before paint
  useLayoutEffect(() => {
    const host = svgHostRef.current;
    const vp = viewportRef.current;
    if (!host) return;
    const svgEl = host.querySelector('svg');
    if (!svgEl) return;

    svgEl.style.display = 'block';

    let effectiveIntrinsic = intrinsicSize;
    if (!effectiveIntrinsic) {
      const vb = svgEl.viewBox?.baseVal;
      if (vb && vb.width > 0 && vb.height > 0) {
        effectiveIntrinsic = { width: vb.width, height: vb.height };
      }
    }

    const dims = computeScaledSvgDimensions(effectiveIntrinsic, containerWidth, zoom);
    if (dims) {
      svgEl.style.width = `${dims.width}px`;
      svgEl.style.height = `${dims.height}px`;
      svgEl.style.maxWidth = 'none';
    } else {
      svgEl.style.width = zoom === 1 ? '' : `${Math.round(zoom * 100)}%`;
      svgEl.style.height = 'auto';
      svgEl.style.maxWidth = zoom === 1 ? '100%' : 'none';
    }

    const anchor = pendingAnchorRef.current;
    if (anchor && vp) {
      pendingAnchorRef.current = null;
      if (anchor.resetScroll) {
        vp.scrollLeft = 0;
        vp.scrollTop = 0;
      } else if (anchor.prevZoom > 0 && anchor.prevZoom !== zoom) {
        const ratio = zoom / anchor.prevZoom;
        vp.scrollLeft = Math.max(0, (anchor.scrollLeft + anchor.offsetX) * ratio - anchor.offsetX);
        vp.scrollTop = Math.max(0, (anchor.scrollTop + anchor.offsetY) * ratio - anchor.offsetY);
      }
    }
  }, [svg, intrinsicSize, containerWidth, zoom]);

  // Ctrl/⌘ + wheel (and trackpad pinch) zooms smoothly without hijacking normal document scroll
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = vp.getBoundingClientRect();
      const next = zoomFromWheelDelta(zoomRef.current, e.deltaY);
      if (next !== zoomRef.current) {
        applyZoomWithAnchor(next, {
          offsetX: e.clientX - rect.left,
          offsetY: e.clientY - rect.top,
        });
      }
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [applyZoomWithAnchor]);

  const handleZoomOut = () => {
    applyZoomWithAnchor(stepMermaidZoom(zoom, -1));
  };

  const handleZoomIn = () => {
    applyZoomWithAnchor(stepMermaidZoom(zoom, 1));
  };

  const handleReset = () => {
    applyZoomWithAnchor(1, undefined, true);
  };

  const canPan = zoom > 1 || fullscreen;

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canPan || e.button !== 0) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const hasOverflow =
      vp.scrollWidth > vp.clientWidth + 1 || vp.scrollHeight > vp.clientHeight + 1;
    if (!hasOverflow) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: vp.scrollLeft,
      startScrollTop: vp.scrollTop,
    };
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events without pointer capture
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const vp = viewportRef.current;
    if (!drag || !vp || drag.pointerId !== e.pointerId) return;
    vp.scrollLeft = drag.startScrollLeft - (e.clientX - drag.startX);
    vp.scrollTop = drag.startScrollTop - (e.clientY - drag.startY);
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const atMin = zoom <= MERMAID_MIN_ZOOM + 1e-6;
  const atMax = zoom >= MERMAID_MAX_ZOOM - 1e-6;
  const isDefaultZoom = Math.abs(zoom - 1) < 1e-6;

  return (
    <div className={fullscreen ? 'relative flex flex-1 min-h-0 flex-col' : 'relative'}>
      {/* Floating Primer-styled Zoom Toolbar */}
      <div
        role="toolbar"
        aria-label="Mermaid zoom controls"
        data-testid={fullscreen ? 'mermaid-fullscreen-zoom-toolbar' : 'mermaid-zoom-toolbar'}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className={`z-10 inline-flex items-center gap-0.5 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)]/95 p-0.5 shadow-sm backdrop-blur-sm select-none transition-opacity ${
          fullscreen
            ? 'absolute top-3 right-3'
            : 'absolute top-2 right-2 opacity-85 hover:opacity-100 focus-within:opacity-100'
        }`}
      >
        <button
          type="button"
          data-testid={fullscreen ? 'mermaid-fullscreen-zoom-out' : 'mermaid-zoom-out'}
          onClick={handleZoomOut}
          disabled={atMin}
          aria-label={t('mermaid.zoomOut')}
          title={t('mermaid.zoomOut')}
          className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-[4px] text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer transition-colors"
        >
          <Minus className="h-3 w-3" aria-hidden="true" />
        </button>

        <button
          type="button"
          data-testid={fullscreen ? 'mermaid-fullscreen-zoom-reset' : 'mermaid-zoom-reset'}
          onClick={handleReset}
          aria-label={t('mermaid.zoomReset')}
          title={t('mermaid.zoomReset')}
          className={`inline-flex h-[22px] min-w-[44px] items-center justify-center gap-1 rounded-[4px] px-1 font-mono text-[11px] font-medium tabular-nums cursor-pointer transition-colors ${
            isDefaultZoom
              ? 'text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)]'
              : 'bg-[var(--accent-subtle)] text-[var(--accent-fg)] hover:brightness-110'
          }`}
        >
          <span data-testid={fullscreen ? 'mermaid-fullscreen-zoom-value' : 'mermaid-zoom-value'}>
            {formatZoomPercent(zoom)}
          </span>
          {!isDefaultZoom && <RotateCcw className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />}
        </button>

        <button
          type="button"
          data-testid={fullscreen ? 'mermaid-fullscreen-zoom-in' : 'mermaid-zoom-in'}
          onClick={handleZoomIn}
          disabled={atMax}
          aria-label={t('mermaid.zoomIn')}
          title={t('mermaid.zoomIn')}
          className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-[4px] text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer transition-colors"
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
        </button>

        {!fullscreen && onExpand && (
          <>
            <span className="mx-0.5 h-3.5 w-px bg-[var(--border-muted)]" aria-hidden="true" />
            <button
              type="button"
              data-testid="mermaid-expand"
              onClick={onExpand}
              aria-label={t('mermaid.expand')}
              title={t('mermaid.expand')}
              className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-[4px] text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
            >
              <Maximize2 className="h-3 w-3" aria-hidden="true" />
            </button>
          </>
        )}

        {fullscreen && onCloseFullscreen && (
          <>
            <span className="mx-0.5 h-3.5 w-px bg-[var(--border-muted)]" aria-hidden="true" />
            <button
              type="button"
              data-testid="mermaid-fullscreen-close"
              onClick={onCloseFullscreen}
              aria-label={t('mermaid.closeFullscreen')}
              title={t('mermaid.closeFullscreen')}
              className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-[4px] text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Scrollable & drag-pannable diagram viewport */}
      <div
        ref={viewportRef}
        data-testid={fullscreen ? 'mermaid-fullscreen-viewport' : 'mermaid-zoom-viewport'}
        data-zoom={zoom.toFixed(2)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        className={`flex overflow-auto ${
          fullscreen
            ? 'flex-1 min-h-0 p-8 pt-14'
            : 'max-h-[75vh] px-4 pt-10 pb-5'
        } ${
          canPan ? (isDragging ? 'cursor-grabbing select-none' : 'cursor-grab') : ''
        }`}
      >
        <div
          ref={svgHostRef}
          role="img"
          aria-label="Mermaid diagram preview"
          className="mermaid-diagram m-auto shrink-0"
          dangerouslySetInnerHTML={svgMarkup}
        />
      </div>
    </div>
  );
}

export function MermaidBlockPreview({
  chart,
  emptyLabel,
  errorLabel,
  renderingLabel,
}: MermaidBlockPreviewProps) {
  const { t } = useI18n();
  const resolvedEmpty = emptyLabel ?? t('mermaid.empty');
  const resolvedError = errorLabel ?? t('mermaid.syntaxError');
  const resolvedRendering = renderingLabel ?? t('mermaid.rendering');

  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [theme, setTheme] = useState<ThemeMode>(getDocumentTheme);
  const [svg, setSvg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(chart.trim()));
  const [zoom, setZoom] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenZoom, setFullscreenZoom] = useState(1);
  const hasRenderedOnceRef = useRef(false);

  const intrinsicSize = useMemo(() => (svg ? parseSvgIntrinsicSize(svg) : null), [svg]);

  // Stay in sync when user toggles Primer Light / Dark theme
  useEffect(() => {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
    const obs = new MutationObserver(() => {
      setTheme(getDocumentTheme());
    });
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  // Keyboard shortcuts while fullscreen lightbox is open
  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setFullscreen(false);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setFullscreenZoom((prev) => stepMermaidZoom(prev, 1));
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setFullscreenZoom((prev) => stepMermaidZoom(prev, -1));
      } else if (e.key === '0') {
        e.preventDefault();
        setFullscreenZoom(1);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [fullscreen]);

  useEffect(() => {
    const trimmed = chart.trim();
    if (!trimmed) {
      setSvg(null);
      setErrorMsg(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const delayMs = hasRenderedOnceRef.current ? 180 : 0;

    const timer = window.setTimeout(() => {
      if (!svg) setLoading(true);
      void (async () => {
        const renderId = `md-mermaid-${reactId}-${++mermaidRenderSeq}`;
        try {
          const mermaid = (await import('mermaid')).default;
          if (cancelled) return;
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            suppressErrorRendering: true,
            theme: 'base',
            themeVariables: buildPrimerMermaidVariables(theme),
            flowchart: {
              htmlLabels: false,
              useMaxWidth: true,
              curve: 'basis',
              padding: 14,
              nodeSpacing: 34,
              rankSpacing: 46,
            },
          });
          const result = await mermaid.render(renderId, trimmed);
          if (!cancelled) {
            hasRenderedOnceRef.current = true;
            setSvg(result.svg);
            setErrorMsg(null);
            setLoading(false);
          }
        } catch (err) {
          // Clean up any orphan error container Mermaid may inject on parse failure
          document.getElementById(`d${renderId}`)?.remove();
          document.getElementById(renderId)?.remove();
          if (!cancelled) {
            const rawMsg = err instanceof Error ? err.message : String(err);
            setErrorMsg(rawMsg.split('\n')[0]?.slice(0, 180) || resolvedError);
            setLoading(false);
          }
        }
      })();
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, reactId, theme]);

  if (!chart.trim()) {
    return (
      <div
        data-testid="mermaid-preview-empty"
        className="flex items-center justify-center bg-[var(--bg-canvas-default)] px-4 py-8 text-[12.5px] text-[var(--fg-subtle)]"
      >
        {resolvedEmpty}
      </div>
    );
  }

  return (
    <div
      data-testid="mermaid-diagram-preview"
      className="relative bg-[var(--bg-canvas-default)]"
    >
      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-1.5 border-b border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-3 py-1.5 text-[11.5px] text-[var(--attention-fg)]"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate font-mono">{errorMsg}</span>
        </div>
      )}

      {svg ? (
        <MermaidZoomViewport
          svg={svg}
          intrinsicSize={intrinsicSize}
          zoom={zoom}
          onZoomChange={setZoom}
          onExpand={() => {
            setFullscreenZoom(1);
            setFullscreen(true);
          }}
        />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-[12.5px] text-[var(--fg-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-fg)]" aria-hidden="true" />
          <span>{resolvedRendering}</span>
        </div>
      ) : (
        <pre className="m-0 overflow-x-auto bg-transparent p-3.5 font-mono text-[12px] leading-[1.55] text-[var(--fg-muted)]">
          {chart}
        </pre>
      )}

      {fullscreen &&
        svg &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mermaid fullscreen preview"
            data-testid="mermaid-fullscreen-modal"
            onClick={() => setFullscreen(false)}
            onDoubleClick={(e) => e.stopPropagation()}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 sm:p-8 backdrop-blur-xs"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative flex h-full w-full max-w-[1400px] flex-col overflow-hidden rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] shadow-2xl"
            >
              <MermaidZoomViewport
                svg={svg}
                intrinsicSize={intrinsicSize}
                zoom={fullscreenZoom}
                onZoomChange={setFullscreenZoom}
                fullscreen
                onCloseFullscreen={() => setFullscreen(false)}
              />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
