import { useEffect, useMemo, useRef, useState } from 'react';
import { ListTree, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/hooks/useI18n';
import type { MarkdownOutlineItem } from '@/lib/markdownOutline';

interface MarkdownOutlineSidebarProps {
  items: MarkdownOutlineItem[];
  activeIndex: number;
  visible: boolean;
  isCompact: boolean;
  onSelectItem: (item: MarkdownOutlineItem) => void;
  onCollapse: () => void;
  onExpand?: () => void;
}

const MINIMAP_LINE_WIDTHS = ['w-[18px]', 'w-[14px]', 'w-[10px]', 'w-[8px]'] as const;

export function MarkdownOutlineSidebar({
  items,
  activeIndex,
  visible,
  isCompact,
  onSelectItem,
  onCollapse,
  onExpand,
}: MarkdownOutlineSidebarProps) {
  const { t } = useI18n();
  const [hoverOpen, setHoverOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const minLevel = useMemo(
    () => (items.length > 0 ? Math.min(...items.map((item) => item.level)) : 1),
    [items],
  );

  // Clear hover popup state when sidebar expands or empties
  useEffect(() => {
    if (visible || items.length === 0) {
      setHoverOpen(false);
    }
  }, [items.length, visible]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
      }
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
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setHoverOpen(true);
  };

  const handleMouseLeave = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setHoverOpen(false);
    }, 150);
  };

  // Collapsed state: Notion-style floating scroll-progress minimap lines + hover popup
  if (!visible) {
    if (items.length === 0) return null;

    return (
      <div
        className="hidden sm:block absolute left-2.5 top-1/2 -translate-y-1/2 z-30"
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {/* Minimalist hairline scroll-progress minimap (each heading = one hierarchical line) */}
        <button
          type="button"
          onFocus={handleMouseEnter}
          onClick={() => setHoverOpen((prev) => !prev)}
          aria-label={`Document outline (${items.length} headings) — hover or click to navigate`}
          aria-expanded={hoverOpen}
          className="group flex flex-col items-start gap-[7px] rounded-[8px] px-2 py-2.5 cursor-pointer transition-colors hover:bg-[var(--bg-canvas-subtle)]/80 focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
        >
          {items.map((item) => {
            const depth = Math.min(3, Math.max(0, item.level - minLevel));
            const widthClass = MINIMAP_LINE_WIDTHS[depth];
            const isActive = item.headingIndex === activeIndex;
            const isPassed = item.headingIndex < activeIndex;
            return (
              <span
                key={item.id}
                aria-hidden="true"
                className={`block rounded-full transition-all duration-150 ${widthClass} ${
                  isActive
                    ? 'h-[2.5px] bg-[var(--accent-fg)] shadow-[0_0_0_1px_var(--accent-muted)]'
                    : isPassed
                      ? 'h-[2px] bg-[var(--fg-muted)]/65 group-hover:bg-[var(--fg-muted)]'
                      : 'h-[2px] bg-[var(--border-default)] group-hover:bg-[var(--fg-subtle)]/70'
                }`}
              />
            );
          })}
        </button>

        {/* Hover / Click Floating Outline Popup */}
        {hoverOpen && (
          <div
            role="dialog"
            aria-label="Document outline quick jump"
            className="absolute left-0 top-1/2 -translate-y-1/2 flex w-[236px] max-h-[65vh] flex-col rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-overlay)] shadow-[var(--shadow-overlay)] overflow-hidden"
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

            <nav aria-label="Document headings" className="flex-1 min-h-0 overflow-y-auto p-1.5">
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const depth = Math.min(4, Math.max(0, item.level - minLevel));
                  const isActive = item.headingIndex === activeIndex;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectItem(item);
                          setHoverOpen(false);
                        }}
                        title={item.text}
                        aria-current={isActive ? 'location' : undefined}
                        style={{ paddingLeft: `${10 + depth * 12}px` }}
                        className={`relative flex w-full items-center rounded-[5px] py-1 pr-2 text-left text-[12.5px] leading-[1.4] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-[-1px] ${
                          isActive
                            ? 'bg-[var(--bg-canvas-subtle)] font-medium text-[var(--fg-default)]'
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
            </nav>
          </div>
        )}
      </div>
    );
  }

  const content = (
    <aside
      aria-label="Document outline"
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
              return (
                <li key={item.id}>
                  <button
                    type="button"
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
          aria-label="Close document outline"
          onClick={onCollapse}
          className="flex-1 bg-black/20 backdrop-blur-[1px] cursor-default"
        />
      </div>
    );
  }

  return content;
}
