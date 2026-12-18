import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Crown, Plus, Search, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/hooks/useI18n';
import { LANGUAGE_META } from '@/lib/defaults';
import type { AccessMode, SessionRecord } from '@/types';

interface RoomSwitcherProps {
  roomId: string;
  syncDotClass: string;
  accessMode: AccessMode;
  roomCopied: boolean;
  pastSessions: SessionRecord[];
  onCopyRoomLink: () => Promise<boolean> | void;
  onNewRoom: () => void;
  onSwitchSession: (session: SessionRecord) => void;
  onDeleteSession: (roomId: string) => Promise<void>;
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function RoomSwitcher({
  roomId,
  syncDotClass,
  accessMode,
  roomCopied,
  pastSessions,
  onCopyRoomLink,
  onNewRoom,
  onSwitchSession,
  onDeleteSession,
}: RoomSwitcherProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const currentSession = useMemo(
    () => pastSessions.find((s) => s.roomId === roomId),
    [pastSessions, roomId],
  );
  const displayTitle = currentSession?.title || roomId;

  const filteredSessions = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return pastSessions;
    return pastSessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.roomId.toLowerCase().includes(q) ||
        s.preview.toLowerCase().includes(q) ||
        s.language.toLowerCase().includes(q),
    );
  }, [filter, pastSessions]);

  return (
    <div
      ref={wrapperRef}
      className="relative inline-flex items-center gap-1 min-w-0"
      role="group"
      aria-label="Collaboration rooms"
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="default"
            size="sm"
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-label={`Switch room (current: ${displayTitle})`}
            onClick={() => {
              setOpen((v) => !v);
              setFilter('');
            }}
            className="font-mono text-[12px] gap-1.5 px-2 min-w-0"
          >
            <span
              className={`h-[7px] w-[7px] rounded-full shrink-0 ${syncDotClass}`}
              aria-hidden="true"
            />
            <span className="max-w-[116px] sm:max-w-[148px] truncate">{displayTitle}</span>
            {pastSessions.length > 1 && (
              <Badge variant="counter" className="hidden xs:inline-flex sm:inline-flex tabular-nums">
                {pastSessions.length}
              </Badge>
            )}
            <ChevronDown className="h-3 w-3 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Switch between rooms ({pastSessions.length})</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void onCopyRoomLink()}
            aria-label={`Copy room link for ${roomId}`}
          >
            {roomCopied ? (
              <Check className="h-3.5 w-3.5 text-[var(--success-fg)]" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {accessMode === 'approval'
            ? 'Copy signed invite link (requires host approval)'
            : accessMode === 'e2ee-view'
              ? 'Copy view-only room link (anyone with link can view)'
              : 'Copy editable room link (anyone with link can edit)'}
        </TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setOpen(false);
              onNewRoom();
            }}
            aria-label="Create a new room"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t('room.newRoom')}</TooltipContent>
      </Tooltip>

      {open && (
        <div
          role="dialog"
          aria-label={t('room.savedSessions')}
          className="fixed sm:absolute left-2 right-2 sm:left-0 sm:right-auto top-[46px] sm:top-[34px] z-50 sm:w-[320px] rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-overlay)] shadow-[var(--shadow-overlay)] overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2">
            <span className="text-[12px] font-semibold text-[var(--fg-default)]">
              {t('room.savedSessions')} ({pastSessions.length})
            </span>
            <Button
              variant="default"
              size="sm"
              className="h-[24px] px-2 text-[11.5px]"
              onClick={() => {
                setOpen(false);
                onNewRoom();
              }}
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              <span>{t('room.newRoom')}</span>
            </Button>
          </div>

          {pastSessions.length > 4 && (
            <div className="border-b border-[var(--border-muted)] px-2.5 py-2 bg-[var(--bg-canvas-default)]">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-subtle)]"
                  aria-hidden="true"
                />
                <Input
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={t('room.searchPlaceholder')}
                  aria-label={t('room.searchPlaceholder')}
                  autoFocus
                  className="h-[26px] pl-7 text-[12px]"
                />
              </div>
            </div>
          )}

          <div
            role="listbox"
            aria-label={t('room.savedSessions')}
            className="max-h-[300px] overflow-y-auto divide-y divide-[var(--border-muted)] bg-[var(--bg-canvas-default)]"
          >
            {filteredSessions.length === 0 ? (
              <div className="px-3 py-4 text-center text-[12px] text-[var(--fg-muted)]">
                {t('room.noMatches')}
              </div>
            ) : (
              filteredSessions.map((item) => {
                const isCurrent = item.roomId === roomId;
                return (
                  <div
                    key={item.roomId}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 transition-colors ${
                      isCurrent
                        ? 'bg-[var(--accent-subtle)]'
                        : 'hover:bg-[var(--bg-canvas-subtle)]'
                    }`}
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={isCurrent}
                      onClick={() => {
                        setOpen(false);
                        if (!isCurrent) onSwitchSession(item);
                      }}
                      className="flex min-w-0 flex-1 items-start gap-2 text-left cursor-pointer"
                    >
                      <span className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                        {isCurrent && (
                          <Check className="h-3.5 w-3.5 text-[var(--accent-fg)]" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-[12px] font-semibold text-[var(--fg-default)] truncate">
                            {item.title}
                          </span>
                          <Badge variant="default" className="font-mono text-[10.5px] shrink-0">
                            {LANGUAGE_META[item.language].short}
                          </Badge>
                          {item.role === 'host' && (
                            <Badge variant="done" className="px-1.5 py-0 text-[10px] shrink-0">
                              <Crown className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>Host</span>
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--fg-muted)] min-w-0">
                          <span className="font-mono truncate">
                            {item.preview || 'Empty buffer'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="shrink-0 tabular-nums">
                            {formatRelativeTime(item.updatedAt)}
                          </span>
                        </div>
                      </div>
                    </button>

                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={
                        item.role === 'host'
                          ? `Delete room ${item.title} and reset clients`
                          : `Remove room ${item.title}`
                      }
                      title={
                        item.role === 'host'
                          ? 'Delete session & reset all connected clients'
                          : 'Remove from local saved rooms'
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpen(false);
                        void onDeleteSession(item.roomId);
                      }}
                      className="h-[24px] w-[24px] shrink-0 text-[var(--fg-muted)] hover:text-[var(--danger-fg)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
