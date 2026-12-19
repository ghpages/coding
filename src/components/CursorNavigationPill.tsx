import { LocateFixed, Navigation, X } from 'lucide-react';
import { useI18n } from '@/hooks/useI18n';
import type { PeerUser } from '@/types';

interface CursorNavigationPillProps {
  followedPeer?: PeerUser | null;
  ownCursorOutOfView: boolean;
  userColor: string;
  onJumpToMyCursor?: () => void;
  onStopFollowing?: () => void;
}

export function CursorNavigationPill({
  followedPeer,
  ownCursorOutOfView,
  userColor,
  onJumpToMyCursor,
  onStopFollowing,
}: CursorNavigationPillProps) {
  const { t } = useI18n();

  if (!followedPeer && !ownCursorOutOfView) {
    return null;
  }

  return (
    <div className="pointer-events-none absolute bottom-3 right-3 sm:bottom-4 sm:right-4 z-30 flex items-center gap-2">
      {followedPeer ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="following-peer-banner"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border bg-[var(--bg-overlay)]/95 pl-2.5 pr-1 py-1 text-[12px] text-[var(--fg-default)] shadow-[var(--shadow-overlay)] backdrop-blur-md"
          style={{ borderColor: followedPeer.color }}
        >
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: followedPeer.color }}
            aria-hidden="true"
          />
          <Navigation
            className="h-3 w-3 shrink-0"
            style={{ color: followedPeer.color }}
            aria-hidden="true"
          />
          <span className="max-w-[160px] truncate font-medium">
            {t('header.followBanner', { name: followedPeer.name })}
          </span>
          {onJumpToMyCursor && (
            <button
              type="button"
              data-testid="return-to-my-cursor"
              onClick={onJumpToMyCursor}
              title={t('cursor.returnToSelfTooltip')}
              className="ml-0.5 inline-flex h-[22px] items-center gap-1 rounded-full bg-[var(--control-bg)] px-2 text-[11px] font-medium text-[var(--fg-default)] hover:bg-[var(--control-bg-hover)] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
            >
              <LocateFixed className="h-3 w-3 text-[var(--accent-fg)]" aria-hidden="true" />
              <span>{t('cursor.returnToSelf')}</span>
            </button>
          )}
          {onStopFollowing && (
            <button
              type="button"
              data-testid="stop-following-peer"
              onClick={onStopFollowing}
              aria-label={t('header.stopFollowing')}
              title={t('header.stopFollowing')}
              className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      ) : (
        onJumpToMyCursor && (
          <button
            type="button"
            data-testid="return-to-my-cursor"
            onClick={onJumpToMyCursor}
            title={t('cursor.returnToSelfTooltip')}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-overlay)]/95 px-2.5 py-1 text-[12px] font-medium text-[var(--fg-default)] shadow-[var(--shadow-overlay)] backdrop-blur-md hover:border-[var(--accent-fg)] hover:text-[var(--accent-fg)] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
          >
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: userColor }}
              aria-hidden="true"
            />
            <LocateFixed className="h-3.5 w-3.5 text-[var(--accent-fg)] shrink-0" aria-hidden="true" />
            <span>{t('cursor.returnToSelf')}</span>
          </button>
        )
      )}
    </div>
  );
}
