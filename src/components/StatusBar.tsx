import { LocateFixed, Radio, Wifi, WifiOff } from 'lucide-react';
import { useI18n } from '@/hooks/useI18n';
import { LANGUAGE_META } from '@/lib/defaults';
import type {
  ActiveSyncTransport,
  CursorPosition,
  EditorSettings,
  Language,
  ManualP2pStatus,
  RuntimeState,
  SyncState,
  SyncTransportMode,
  VimMode,
} from '@/types';

interface StatusBarProps {
  vimMode: VimMode;
  syncState: SyncState;
  syncMode: SyncTransportMode;
  activeSyncTransport: ActiveSyncTransport;
  manualP2pStatus: ManualP2pStatus;
  peerCount: number;
  language: Language;
  runtimeState: RuntimeState;
  cursor: CursorPosition;
  settings: EditorSettings;
  statusMessage: string;
  onToggleRelativeNumbers: () => void;
  onToggleWrap: () => void;
  onJumpToMyCursor?: () => void;
}

function getVimBadgeClasses(vimMode: VimMode): string {
  switch (vimMode) {
    case 'NORMAL':
      return 'bg-[var(--accent-emphasis)] text-[var(--fg-on-emphasis)]';
    case 'INSERT':
      return 'bg-[var(--success-emphasis)] text-[var(--fg-on-emphasis)]';
    case 'VISUAL':
    case 'V-LINE':
    case 'V-BLOCK':
      return 'bg-[var(--done-emphasis)] text-[var(--fg-on-emphasis)]';
    case 'REPLACE':
      return 'bg-[var(--danger-emphasis)] text-[var(--fg-on-emphasis)]';
    case 'OFF':
      return 'bg-[var(--control-bg)] text-[var(--fg-muted)] border-r border-[var(--border-default)]';
  }
}

export function StatusBar({
  vimMode,
  syncState,
  syncMode,
  activeSyncTransport,
  manualP2pStatus,
  peerCount,
  language,
  runtimeState,
  cursor,
  settings,
  statusMessage,
  onToggleRelativeNumbers,
  onToggleWrap,
  onJumpToMyCursor,
}: StatusBarProps) {
  const { t } = useI18n();
  const modeTag =
    manualP2pStatus === 'connected'
      ? 'Direct P2P'
      : syncMode === 'mqtt'
        ? activeSyncTransport === 'p2p'
          ? 'P2P (MQTT sig)'
          : activeSyncTransport === 'p2p+mqtt'
            ? 'P2P + MQTT'
            : 'MQTT'
        : syncMode === 'nostr'
          ? activeSyncTransport === 'mqtt'
            ? 'MQTT (fallback)'
            : activeSyncTransport === 'p2p+mqtt'
              ? 'P2P + MQTT'
              : 'P2P (Nostr)'
          : activeSyncTransport === 'mqtt'
            ? 'MQTT (fallback)'
            : activeSyncTransport === 'p2p+mqtt'
              ? 'P2P + MQTT'
              : 'P2P';

  const syncLabel =
    manualP2pStatus === 'connected'
      ? peerCount > 1
        ? `Direct P2P · ${t('status.online', { count: peerCount })}`
        : `Direct P2P · ${t('status.ready')}`
      : syncState === 'connected'
        ? peerCount > 1
          ? `${modeTag} · ${t('status.online', { count: peerCount })}`
          : `${modeTag} · ${t('status.ready')}`
        : syncState === 'connecting'
          ? `${modeTag} · ${t('status.connecting')}`
          : syncState === 'offline'
            ? t('status.offlineLocal')
            : peerCount > 1
              ? t('status.tabsSynced', { count: peerCount })
              : t('status.localOnly');

  const isDocMode = language === 'markdown';
  const showVimBadge = !isDocMode || vimMode !== 'OFF';

  return (
    <footer
      className={`flex min-h-[28px] shrink-0 items-center justify-between gap-2 sm:gap-3 border-t border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] pr-[max(0.625rem,env(safe-area-inset-right))] sm:pr-[max(0.75rem,env(safe-area-inset-right))] pb-[env(safe-area-inset-bottom)] font-mono text-[11.5px] text-[var(--fg-muted)] select-none tabular-nums overflow-hidden ${
        showVimBadge ? 'pl-[env(safe-area-inset-left)]' : 'pl-[max(0.625rem,env(safe-area-inset-left))] sm:pl-[max(0.75rem,env(safe-area-inset-left))]'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {showVimBadge && (
          <span
            className={`vim-badge inline-flex h-[28px] min-w-[66px] sm:min-w-[78px] shrink-0 items-center justify-center px-2 sm:px-2.5 text-[10.5px] sm:text-[11px] font-semibold tracking-[0.04em] ${getVimBadgeClasses(vimMode)}`}
          >
            {vimMode === 'OFF' ? t('status.standard') : vimMode}
          </span>
        )}

        <span className="hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap">
          {syncState === 'offline' ? (
            <WifiOff className="h-3 w-3 text-[var(--fg-subtle)]" aria-hidden="true" />
          ) : syncState === 'connected' ? (
            <Wifi className="h-3 w-3 text-[var(--success-fg)]" aria-hidden="true" />
          ) : (
            <Radio className="h-3 w-3 text-[var(--accent-fg)]" aria-hidden="true" />
          )}
          <span>{syncLabel}</span>
        </span>

        {statusMessage && (
          <span
            role="status"
            aria-live="polite"
            className="truncate text-[var(--accent-fg)] font-sans text-[12px]"
          >
            {statusMessage}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {!isDocMode && (
          <>
            <button
              type="button"
              onClick={onToggleRelativeNumbers}
              title={t('status.toggleRnu')}
              className="hidden sm:inline-block rounded-[4px] px-1.5 py-0.5 text-[11.5px] text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
            >
              {settings.relativeLineNumbers ? 'RNU' : settings.lineNumbers ? 'NU' : 'NONU'}
            </button>

            <button
              type="button"
              onClick={onToggleWrap}
              aria-pressed={settings.lineWrap}
              title={t('status.toggleWrap')}
              className={`rounded-[4px] px-1.5 py-0.5 text-[11.5px] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                settings.lineWrap
                  ? 'bg-[var(--accent-subtle)] text-[var(--accent-fg)] font-medium'
                  : 'text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)]'
              }`}
            >
              {settings.lineWrap ? 'WRAP' : 'NOWRAP'}
            </button>

            <span className="hidden sm:inline px-1 whitespace-nowrap">TS:{settings.tabSize}</span>
          </>
        )}
        <span className="px-1 whitespace-nowrap">
          {LANGUAGE_META[language].short}
          {language === 'python' && runtimeState === 'ready' ? ' (Wasm)' : ''}
        </span>
        {onJumpToMyCursor ? (
          <button
            type="button"
            data-testid="statusbar-jump-cursor"
            onClick={onJumpToMyCursor}
            title={t('cursor.returnToSelfTooltip')}
            aria-label={t('cursor.returnToSelfTooltip')}
            className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 font-medium text-[var(--fg-default)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--accent-fg)] whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
          >
            <LocateFixed className="h-3 w-3 text-[var(--fg-subtle)] shrink-0" aria-hidden="true" />
            <span>{t('status.lnCol', { line: cursor.line, col: cursor.col })}</span>
          </button>
        ) : (
          <span className="pl-1 font-medium text-[var(--fg-default)] whitespace-nowrap">
            {t('status.lnCol', { line: cursor.line, col: cursor.col })}
          </span>
        )}
      </div>
    </footer>
  );
}
