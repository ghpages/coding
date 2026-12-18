import { useI18n } from '@/hooks/useI18n';
import type { LineAuthorAttribution } from '@/lib/authorAttribution';

export function AuthorBarsIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect x="2" y="2.25" width="2.4" height="5.2" rx="1.2" fill="currentColor" />
      <rect x="2" y="8.55" width="2.4" height="5.2" rx="1.2" fill="currentColor" opacity="0.55" />
      <path
        d="M6.75 4h7.25M6.75 8h5.5M6.75 12h7.25"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface AuthorAttributionPopoverProps {
  attribution: LineAuthorAttribution;
  top: number;
  left: number;
}

export function AuthorAttributionPopover({
  attribution,
  top,
  left,
}: AuthorAttributionPopoverProps) {
  const { t } = useI18n();
  const isMulti = attribution.contributors.length > 1;
  const primaryKey = `${attribution.primary.name}\0${attribution.primary.color.toLowerCase()}`;
  const lastKey = `${attribution.lastEditor.name}\0${attribution.lastEditor.color.toLowerCase()}`;

  return (
    <div
      role="tooltip"
      style={{ top: `${top}px`, left: `${left}px` }}
      className="pointer-events-none absolute z-40 w-max min-w-[164px] max-w-[260px] rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-overlay)] px-2.5 py-2 text-[var(--fg-default)] shadow-[var(--shadow-overlay)]"
    >
      <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
        {isMulti
          ? t('author.popoverTitleMulti', { count: attribution.contributors.length })
          : t('author.popoverTitleSingle')}
      </div>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {attribution.contributors.map((contributor) => {
          const key = `${contributor.name}\0${contributor.color.toLowerCase()}`;
          const isMost = isMulti && key === primaryKey;
          const isLast = isMulti && key === lastKey;
          const pct = Math.max(1, Math.round(contributor.share * 100));

          return (
            <li key={key} className="flex items-center justify-between gap-2 text-[12px] leading-tight">
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: contributor.color }}
                  aria-hidden="true"
                />
                <span className="truncate font-medium text-[var(--fg-default)]">
                  {contributor.name}
                </span>
              </span>
              {isMulti && (
                <span className="flex shrink-0 items-center gap-1">
                  {isMost && (
                    <span className="rounded-[4px] bg-[var(--bg-canvas-subtle)] px-1 py-0.5 text-[10px] font-medium text-[var(--fg-muted)]">
                      {t('author.badgeMost')}
                    </span>
                  )}
                  {isLast && (
                    <span className="rounded-[4px] bg-[var(--accent-subtle)] px-1 py-0.5 text-[10px] font-medium text-[var(--accent-fg)]">
                      {t('author.badgeLast')}
                    </span>
                  )}
                  <span className="font-mono text-[10.5px] tabular-nums text-[var(--fg-subtle)]">
                    {pct}%
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
