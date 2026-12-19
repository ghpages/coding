import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ListTree, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/hooks/useI18n';
import type { MarkdownOutlineItem } from '@/lib/markdownOutline';

export interface OutlineViewportRange {
  /** 0..1 fraction of scrollHeight at top of viewport */
  startRatio: number;
  /** 0..1 fraction of scrollHeight at bottom of viewport */
  endRatio: number;
}

interface MarkdownOutlineSidebarProps {
  items: MarkdownOutlineItem[];
  activeIndex: number;
  visible: boolean;
  isCompact: boolean;
  viewportRange?: OutlineViewportRange;
  visibleHeadingRange?: { start: number; end: number } | null;
  onSelectItem: (item: MarkdownOutlineItem) => void;
  onScrubToRatio?: (ratio: number, smooth?: boolean) => void;
  onCollapse: () => void;
  onExpand?: () => void;
}

const MINIMAP_LINE_WIDTHS = ['w-[18px]', 'w-[14px]', 'w-[10px]', 'w-[8px]'] as const;
const LONG_PRESS_SCRUB_MS = 190;

export function MarkdownOutlineSidebar({
  items,
  activeIndex,
  visible,
  isCompact,
  viewportRange,
  visibleHeadingRange,
  onSelectItem,
  onScrubToRatio,
  onCollapse,
  onExpand,
}: MarkdownOutlineSidebarProps) {
  const { t } = useI18n();
  const [hoverOpen, setHoverOpen] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [hoveredHeadingIndex, setHoveredHeadingIndex] = useState<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const minimapTrackRef = useRef<HTMLDivElement | null>(null);
  const popupItemRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const scrubPointerIdRef = useRef<number | null>(null);
  const scrubStartYRef = useRef<number>(0);
  const pointerDownHeadingRef = useRef<MarkdownOutlineItem | null>(null);
  const didScrubRef = useRef(false);

  const minLevel = useMemo(
    () => (items.length > 0 ? Math.min(...items.map((item) => item.level)) : 1),
    [items],
  );

  // Clear hover popup state when sidebar expands or empties
  useEffect(() => {
    if (visible || items.length === 0) {
      setHoverOpen(false);
      setIsScrubbing(false);
      setHoveredHeadingIndex(null);
    }
  }, [items.length, visible]);

  // Keep the highlighted popup item scrolled into view when hovering lines on a long minimap
  useEffect(() => {
    if (!hoverOpen || hoveredHeadingIndex === null) return;
    const btn = popupItemRefs.current.get(hoveredHeadingIndex);
    if (btn && typeof btn.scrollIntoView === 'function') {
      btn.scrollIntoView({ block: 'nearest' });
    }
  }, [hoverOpen, hoveredHeadingIndex]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  // Close mobile overlay drawer or hover popup on Escape
  useEffect(() => {
    if (!(visible && isCompact) && !hoverOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (hoverOpen) {
          setHoverOpen(false);
        } else if (visible && isCompact) {
          onCollapse();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hoverOpen, isCompact, onCollapse, visible]);

  const handleMouseEnter = () => {
    if (isScrubbing) return;
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setHoverOpen(true);
  };

  const handleMouseLeave = () => {
    if (isScrubbing) return;
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setHoverOpen(false);
      setHoveredHeadingIndex(null);
    }, 150);
  };

  const scrubAtClientY = useCallback(
    (clientY: number, smooth = false) => {
      const track = minimapTrackRef.current;
      if (!track || !onScrubToRatio) return;
      const rect = track.getBoundingClientRect();
      if (rect.height <= 0) return;
      const pad = Math.min(6, rect.height * 0.15);
      const usableHeight = Math.max(1, rect.height - pad * 2);
      const ratio = Math.max(0, Math.min(1, (clientY - (rect.top + pad)) / usableHeight));
      onScrubToRatio(ratio, smooth);
    },
    [onScrubToRatio],
  );

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleMinimapPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const hitRow = (e.target as HTMLElement | null)?.closest?.(
      '[data-minimap-heading-index]',
    ) as HTMLElement | null;
    const hitIdx = hitRow ? Number(hitRow.getAttribute('data-minimap-heading-index')) : NaN;
    pointerDownHeadingRef.current = Number.isFinite(hitIdx)
      ? items.find((item) => item.headingIndex === hitIdx) ?? null
      : null;

    if (!onScrubToRatio) return;
    scrubPointerIdRef.current = e.pointerId;
    scrubStartYRef.current = e.clientY;
    didScrubRef.current = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events
    }

    const startY = e.clientY;
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      if (scrubPointerIdRef.current !== e.pointerId) return;
      didScrubRef.current = true;
      pointerDownHeadingRef.current = null;
      setHoverOpen(false);
      setHoveredHeadingIndex(null);
      setIsScrubbing(true);
      scrubAtClientY(startY);
    }, LONG_PRESS_SCRUB_MS);
  };

  const handleMinimapPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubPointerIdRef.current !== e.pointerId) return;
    const deltaY = Math.abs(e.clientY - scrubStartYRef.current);
    if (!didScrubRef.current && deltaY >= 4) {
      clearLongPressTimer();
      didScrubRef.current = true;
      pointerDownHeadingRef.current = null;
      setHoverOpen(false);
      setHoveredHeadingIndex(null);
      setIsScrubbing(true);
    }
    if (didScrubRef.current) {
      e.preventDefault();
      scrubAtClientY(e.clientY);
    }
  };

  const finishScrub = (e?: React.PointerEvent<HTMLDivElement>) => {
    if (e && scrubPointerIdRef.current !== null && e.pointerId !== scrubPointerIdRef.current) {
      return;
    }
    clearLongPressTimer();
    scrubPointerIdRef.current = null;
    setIsScrubbing(false);
  };

  // Collapsed state: Notion-style floating scroll-progress minimap + viewport window + press-and-drag scrubbing
  if (!visible) {
    if (items.length === 0) return null;

    const startRatio = Math.max(0, Math.min(1, viewportRange?.startRatio ?? 0));
    const endRatio = Math.max(startRatio, Math.min(1, viewportRange?.endRatio ?? 1));
    const rawHeightPct = (endRatio - startRatio) * 100;
    const clampedHeightPct = Math.max(16, Math.min(100, rawHeightPct));
    const clampedTopPct = Math.max(0, Math.min(100 - clampedHeightPct, startRatio * 100));
    const activeItem = items[Math.max(0, Math.min(items.length - 1, activeIndex))];

    return (
      <div
        className="absolute left-1.5 sm:left-2.5 top-1/2 -translate-y-1/2 z-30"
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {/* Minimalist hairline scroll-progress minimap with visible viewport bracket & press-and-drag scrubbing */}
        <div
          ref={minimapTrackRef}
          role="slider"
          tabIndex={0}
          aria-label={t('minimap.dragHint')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(startRatio * 100)}
          aria-orientation="vertical"
          title={t('minimap.dragHint')}
          style={{ touchAction: 'none' }}
          onPointerDown={handleMinimapPointerDown}
          onPointerMove={handleMinimapPointerMove}
          onPointerUp={(e) => {
            const scrubbed = didScrubRef.current;
            const clickedHeading = pointerDownHeadingRef.current;
            pointerDownHeadingRef.current = null;
            finishScrub(e);
            if (!scrubbed) {
              if (clickedHeading) {
                onSelectItem(clickedHeading);
              } else if (onScrubToRatio) {
                scrubAtClientY(e.clientY, true);
              } else {
                setHoverOpen((prev) => !prev);
              }
            }
          }}
          onPointerCancel={finishScrub}
          onLostPointerCapture={finishScrub}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setHoverOpen((prev) => !prev);
            } else if (e.key === 'ArrowDown' && onScrubToRatio) {
              e.preventDefault();
              onScrubToRatio(Math.min(1, startRatio + 0.1));
            } else if (e.key === 'ArrowUp' && onScrubToRatio) {
              e.preventDefault();
              onScrubToRatio(Math.max(0, startRatio - 0.1));
            }
          }}
          className={`group relative flex flex-col items-start rounded-[8px] px-1.5 py-1.5 select-none transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
            isScrubbing
              ? 'cursor-grabbing bg-[var(--bg-canvas-subtle)]/95 shadow-xs'
              : 'cursor-pointer hover:bg-[var(--bg-canvas-subtle)]/80'
          }`}
        >
          {/* Visible viewport range indicator overlay */}
          <span
            aria-hidden="true"
            style={{
              top: `${clampedTopPct}%`,
              height: `${clampedHeightPct}%`,
            }}
            className={`pointer-events-none absolute inset-x-0.5 rounded-[5px] border transition-[background-color,border-color] duration-100 ${
              isScrubbing
                ? 'border-[var(--accent-fg)] bg-[var(--accent-subtle)]/90'
                : 'border-[var(--accent-muted)] bg-[var(--accent-subtle)]/55 group-hover:border-[var(--accent-fg)]/70'
            }`}
          />

          {items.map((item) => {
            const depth = Math.min(3, Math.max(0, item.level - minLevel));
            const widthClass = MINIMAP_LINE_WIDTHS[depth];
            const isActive = item.headingIndex === activeIndex;
            const isHovered = hoveredHeadingIndex === item.headingIndex;
            const isInViewport =
              visibleHeadingRange != null &&
              item.headingIndex >= visibleHeadingRange.start &&
              item.headingIndex <= visibleHeadingRange.end;
            const isPassed = item.headingIndex < activeIndex;
            return (
              <div
                key={item.id}
                data-minimap-heading-index={item.headingIndex}
                title={item.text}
                onMouseEnter={() => {
                  if (!isScrubbing) {
                    setHoveredHeadingIndex(item.headingIndex);
                  }
                }}
                className="relative z-10 flex w-[22px] items-center py-[3.5px] px-[2px] cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className={`block rounded-full transition-all duration-120 origin-left ${widthClass} ${
                    isHovered
                      ? 'h-[3px] scale-x-115 bg-[var(--accent-fg)] shadow-[0_0_0_1.5px_var(--accent-muted)]'
                      : isActive
                        ? 'h-[2.5px] bg-[var(--accent-fg)] shadow-[0_0_0_1px_var(--accent-muted)]'
                        : isInViewport
                          ? 'h-[2px] bg-[var(--accent-fg)]/70'
                          : isPassed
                            ? 'h-[2px] bg-[var(--fg-muted)]/60 group-hover:bg-[var(--fg-muted)]'
                            : 'h-[2px] bg-[var(--border-default)] group-hover:bg-[var(--fg-subtle)]/75'
                  }`}
                />
              </div>
            );
          })}
        </div>

        {/* Live floating section label while scrubbing */}
        {isScrubbing && activeItem && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute left-full top-1/2 ml-2 -translate-y-1/2 max-w-[200px] truncate rounded-[6px] border border-[var(--accent-muted)] bg-[var(--bg-overlay)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--fg-default)] shadow-[var(--shadow-overlay)]"
          >
            {activeItem.text}
          </div>
        )}

        {/* Hover / Click Floating Outline Popup — positioned to the RIGHT so it never covers the minimap */}
        {hoverOpen && !isScrubbing && (
          <div className="absolute left-full top-1/2 -translate-y-1/2 pl-2">
            <div
              role="dialog"
              aria-label={t('editor.outline')}
              className="flex w-[236px] max-h-[65vh] flex-col rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-overlay)] shadow-[var(--shadow-overlay)] overflow-hidden"
            >
            <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-muted)] px-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--fg-subtle)] select-none">
                <ListTree className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('editor.outline')}</span>
              </div>
              {onExpand && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setHoverOpen(false);
                        onExpand();
                      }}
                      aria-label={t('editor.outlinePin')}
                      className="h-[22px] w-[22px] text-[var(--fg-subtle)] hover:text-[var(--fg-default)]"
                    >
                      <PanelLeftOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t('editor.outlinePin')}</TooltipContent>
                </Tooltip>
              )}
            </div>

            <nav aria-label={t('editor.outline')} className="flex-1 min-h-0 overflow-y-auto p-1.5">
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const depth = Math.min(4, Math.max(0, item.level - minLevel));
                  const isActive = item.headingIndex === activeIndex;
                  const isMinimapHovered = hoveredHeadingIndex === item.headingIndex;
                  const isInViewport =
                    visibleHeadingRange != null &&
                    item.headingIndex >= visibleHeadingRange.start &&
                    item.headingIndex <= visibleHeadingRange.end;
                  return (
                    <li key={item.id}>
                      <button
                        ref={(el) => {
                          if (el) {
                            popupItemRefs.current.set(item.headingIndex, el);
                          } else {
                            popupItemRefs.current.delete(item.headingIndex);
                          }
                        }}
                        type="button"
                        data-outline-popup-index={item.headingIndex}
                        data-minimap-hovered={isMinimapHovered ? 'true' : undefined}
                        onMouseEnter={() => setHoveredHeadingIndex(item.headingIndex)}
                        onMouseLeave={() =>
                          setHoveredHeadingIndex((cur) => (cur === item.headingIndex ? null : cur))
                        }
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          onSelectItem(item);
                        }}
                        title={item.text}
                        aria-current={isActive ? 'location' : undefined}
                        style={{ paddingLeft: `${10 + depth * 12}px` }}
                        className={`relative flex w-full items-center rounded-[5px] py-1 pr-2 text-left text-[12.5px] leading-[1.4] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-[-1px] ${
                          isMinimapHovered
                            ? 'bg-[var(--accent-subtle)] font-medium text-[var(--accent-fg)]'
                            : isActive
                              ? 'bg-[var(--bg-canvas-subtle)] font-medium text-[var(--fg-default)]'
                              : isInViewport
                                ? 'text-[var(--fg-default)]/90 hover:bg-[var(--bg-canvas-subtle)]/70'
                                : 'text-[var(--fg-muted)] hover:bg-[var(--bg-canvas-subtle)]/70 hover:text-[var(--fg-default)]'
                        }`}
                      >
                        {(isActive || isMinimapHovered) && (
                          <span
                            className="absolute left-0 top-1 bottom-1 w-[2px] rounded-full bg-[var(--accent-fg)]"
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">{item.text}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </nav>
            </div>
          </div>
        )}
      </div>
    );
  }

  const content = (
    <aside
      aria-label={t('editor.outline')}
      className={
        isCompact
          ? 'relative z-40 flex h-full w-[240px] max-w-[82vw] flex-col border-r border-[var(--border-default)] bg-[var(--bg-canvas-default)] shadow-[var(--shadow-overlay)]'
          : 'flex h-full w-[212px] shrink-0 flex-col border-r border-[var(--border-muted)] bg-[var(--bg-canvas-default)]'
      }
    >
      <div className="flex h-[36px] shrink-0 items-center justify-between gap-2 px-3 pt-1">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--fg-subtle)] select-none">
          <ListTree className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('editor.outline')}</span>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={onCollapse}
              aria-label={t('editor.outlineHide')}
              className="h-[22px] w-[22px] text-[var(--fg-subtle)] hover:text-[var(--fg-default)]"
            >
              <PanelLeftClose className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('editor.outlineHide')}</TooltipContent>
        </Tooltip>
      </div>

      <nav
        aria-label={t('editor.outline')}
        className="flex-1 min-h-0 overflow-y-auto px-2 pb-4 pt-1"
      >
        {items.length === 0 ? (
          <p className="px-2 py-2 text-[12px] leading-relaxed text-[var(--fg-subtle)]">
            {t('editor.outlineEmpty')}
          </p>
        ) : (
          <ul className="space-y-0.5">
            {items.map((item) => {
              const depth = Math.min(4, Math.max(0, item.level - minLevel));
              const isActive = item.headingIndex === activeIndex;
              const isInViewport =
                visibleHeadingRange != null &&
                item.headingIndex >= visibleHeadingRange.start &&
                item.headingIndex <= visibleHeadingRange.end;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onSelectItem(item);
                      if (isCompact) onCollapse();
                    }}
                    title={item.text}
                    aria-current={isActive ? 'location' : undefined}
                    style={{ paddingLeft: `${10 + depth * 12}px` }}
                    className={`group relative flex w-full items-center rounded-[5px] py-1 pr-2 text-left text-[12.5px] leading-[1.4] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-[-1px] ${
                      isActive
                        ? 'bg-[var(--bg-canvas-subtle)] font-medium text-[var(--fg-default)]'
                        : isInViewport
                          ? 'text-[var(--fg-default)]/90 hover:bg-[var(--bg-canvas-subtle)]/70'
                          : 'text-[var(--fg-muted)] hover:bg-[var(--bg-canvas-subtle)]/70 hover:text-[var(--fg-default)]'
                    }`}
                  >
                    {isActive && (
                      <span
                        className="absolute left-0 top-1 bottom-1 w-[2px] rounded-full bg-[var(--accent-fg)]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{item.text}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
    </aside>
  );

  if (isCompact) {
    return (
      <div className="absolute inset-0 z-30 flex">
        {content}
        <button
          type="button"
          aria-label={t('editor.outlineHide')}
          onClick={onCollapse}
          className="flex-1 bg-black/20 backdrop-blur-[1px] cursor-default"
        />
      </div>
    );
  }

  return content;
}
