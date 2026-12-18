import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Clock,
  CloudUpload,
  Code2,
  Crown,
  Eye,
  Globe,
  Link2,
  Lock,
  Moon,
  PanelRight,
  PanelRightClose,
  Play,
  ShieldCheck,
  Square,
  Sun,
  Terminal,
} from 'lucide-react';
import { RoomSwitcher } from '@/components/RoomSwitcher';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { useI18n } from '@/hooks/useI18n';
import { LANGUAGE_META, PEER_COLORS } from '@/lib/defaults';
import { APP_LOCALES, type AppLocale } from '@/lib/i18n';
import { resolveAppAssetUrl } from '@/lib/snapshot';
import { formatTimedRemaining } from '@/lib/timedMode';
import type {
  AccessMode,
  EditorSettings,
  Language,
  ParticipantRole,
  PeerUser,
  RightPanelTab,
  RuntimeState,
  SessionRecord,
  SyncState,
} from '@/types';

interface HeaderToolbarProps {
  roomId: string;
  peers: PeerUser[];
  pastSessions: SessionRecord[];
  syncState: SyncState;
  language: Language;
  runtimeState: RuntimeState;
  settings: EditorSettings;
  userName: string;
  userColor: string;
  accessMode: AccessMode;
  timedMode?: boolean;
  hostOnline?: boolean;
  timedRemainingMs?: number | null;
  role: ParticipantRole;
  pendingCount: number;
  isLockedOut: boolean;
  hasLinkedGist?: boolean;
  rightPanelOpen: boolean;
  activeRightTab: RightPanelTab;
  onChangeLanguage: (lang: Language) => void;
  onRun: () => void;
  onStop: () => void;
  onCopyRoomLink: () => Promise<boolean>;
  onCopySnapshotLink: () => Promise<boolean>;
  onOpenGistModal: () => void;
  onNewRoom: () => void;
  onSwitchSession: (session: SessionRecord) => void;
  onDeleteSession: (roomId: string) => Promise<void>;
  onRenameUser: (name: string) => void;
  onChangeUserColor: (color: string) => void;
  onToggleVim: () => void;
  onToggleTheme: () => void;
  onToggleInfoTab: () => void;
  onToggleRightPanel: () => void;
}

export function HeaderToolbar({
  roomId,
  peers,
  pastSessions,
  syncState,
  language,
  runtimeState,
  settings,
  userName,
  userColor,
  accessMode,
  timedMode = false,
  hostOnline = true,
  timedRemainingMs = null,
  role,
  pendingCount,
  isLockedOut,
  hasLinkedGist = false,
  rightPanelOpen,
  activeRightTab,
  onChangeLanguage,
  onRun,
  onStop,
  onCopyRoomLink,
  onCopySnapshotLink,
  onOpenGistModal,
  onNewRoom,
  onSwitchSession,
  onDeleteSession,
  onRenameUser,
  onChangeUserColor,
  onToggleVim,
  onToggleTheme,
  onToggleInfoTab,
  onToggleRightPanel,
}: HeaderToolbarProps) {
  const { locale, setLocale, t } = useI18n();
  const { copied: roomCopied, trigger: handleCopyRoom } = useCopyFeedback(onCopyRoomLink);
  const { copied: snapCopied, trigger: handleCopySnapshot } = useCopyFeedback(onCopySnapshotLink);
  const currentLocaleOption = APP_LOCALES.find((opt) => opt.code === locale) ?? APP_LOCALES[0];
  const [editingProfile, setEditingProfile] = useState(false);
  const [draftName, setDraftName] = useState(userName);
  const profilePopoverRef = useRef<HTMLDivElement | null>(null);

  const isRunning = runtimeState === 'running' || runtimeState === 'loading';

  useEffect(() => {
    setDraftName(userName);
  }, [userName]);

  useEffect(() => {
    if (!editingProfile) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (profilePopoverRef.current && !profilePopoverRef.current.contains(e.target as Node)) {
        setEditingProfile(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraftName(userName);
        setEditingProfile(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [editingProfile, userName]);

  const commitName = () => {
    const trimmed = draftName.trim().slice(0, 24);
    if (trimmed && trimmed !== userName) {
      onRenameUser(trimmed);
    } else {
      setDraftName(userName);
    }
    setEditingProfile(false);
  };

  const syncDotClass =
    syncState === 'connected'
      ? 'bg-[var(--success-fg)]'
      : syncState === 'connecting'
        ? 'bg-[var(--attention-fg)]'
        : syncState === 'offline'
          ? 'bg-[var(--fg-subtle)]'
          : 'bg-[var(--accent-fg)]';

  return (
    <header className="flex flex-wrap md:flex-nowrap md:h-[48px] shrink-0 items-center justify-between gap-x-2.5 gap-y-1.5 border-b border-[var(--border-default)] bg-[var(--bg-header)] px-2.5 sm:px-3 py-1.5 md:py-0">
      {/* Left: GitHub Primer repository-style breadcrumb (coding-pages / room switcher) + peers */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 md:flex-initial">
        <div className="flex items-center gap-1.5 text-[13.5px] shrink-0">
          <span
            className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] text-[var(--fg-default)]"
            aria-hidden="true"
          >
            <Code2 className="h-3.5 w-3.5" strokeWidth={2} />
          </span>
          <span className="hidden xs:inline sm:inline font-semibold tracking-[-0.015em] text-[var(--fg-default)]">
            coding-pages
          </span>
          <span className="hidden xs:inline sm:inline text-[var(--fg-subtle)] font-normal select-none" aria-hidden="true">
            /
          </span>
        </div>

        <RoomSwitcher
          roomId={roomId}
          syncDotClass={syncDotClass}
          accessMode={accessMode}
          roomCopied={roomCopied}
          pastSessions={pastSessions}
          onCopyRoomLink={handleCopyRoom}
          onNewRoom={onNewRoom}
          onSwitchSession={onSwitchSession}
          onDeleteSession={onDeleteSession}
        />

        {/* Always-visible Role Badge so user immediately knows whether they are Host, Editor, or Viewer */}
        {!isLockedOut && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant={role === 'host' ? 'done' : role === 'viewer' ? 'attention' : 'default'}
                className="shrink-0 gap-1 px-1.5 sm:px-2 text-[11px] font-medium"
                aria-label={
                  role === 'host'
                    ? 'Your role: Host'
                    : role === 'viewer'
                      ? 'Your role: View-only'
                      : 'Your role: Editor'
                }
              >
                {role === 'host' && <Crown className="h-3 w-3 shrink-0" aria-hidden="true" />}
                {role === 'viewer' && <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />}
                <span>
                  {role === 'host'
                    ? t('header.role.host')
                    : role === 'viewer'
                      ? t('header.role.viewer')
                      : t('header.role.editor')}
                </span>
              </Badge>
            </TooltipTrigger>
            <TooltipContent>
              {role === 'host'
                ? t('header.role.hostTooltip')
                : role === 'viewer'
                  ? t('header.role.viewerTooltip')
                  : t('header.role.editorTooltip')}
            </TooltipContent>
          </Tooltip>
        )}

        {/* Compact Timed Mode (4h) badge when active */}
        {!isLockedOut && timedMode && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant={role === 'host' || hostOnline ? 'default' : 'attention'}
                className="shrink-0 gap-1 px-1.5 sm:px-2 font-mono text-[11px] tabular-nums"
                aria-label="Timed Mode active"
              >
                <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>
                  {role === 'host'
                    ? '4h'
                    : hostOnline
                      ? '4h'
                      : timedRemainingMs !== null
                        ? formatTimedRemaining(timedRemainingMs)
                        : '4h'}
                </span>
              </Badge>
            </TooltipTrigger>
            <TooltipContent>
              {role === 'host'
                ? t('header.timed.hostTooltip')
                : hostOnline
                  ? t('header.timed.onlineTooltip')
                  : t('header.timed.offlineTooltip', {
                      remaining: formatTimedRemaining(timedRemainingMs ?? 0),
                    })}
            </TooltipContent>
          </Tooltip>
        )}

        {/* Compact peer count pill on mobile/tablet (< xl) when collaborators are present */}
        {!isLockedOut && peers.length > 1 && (
          <Badge
            variant="default"
            className="xl:hidden shrink-0 gap-1 font-mono text-[11px] tabular-nums"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--success-fg)]" aria-hidden="true" />
            <span>{peers.length}</span>
          </Badge>
        )}

        {/* Self profile trigger + peer presence pills + floating Name & Color popover */}
        {!isLockedOut && (
          <div ref={profilePopoverRef} className="relative flex items-center gap-1.5 pl-0.5 sm:pl-1 shrink-0">
            {/* Compact self color-dot profile button on < xl screens */}
            <button
              type="button"
              onClick={() => {
                setDraftName(userName);
                setEditingProfile((v) => !v);
              }}
              aria-expanded={editingProfile}
              title={t('header.renameSelfTooltip', { name: userName })}
              aria-label={t('header.renameSelfTooltip', { name: userName })}
              className="xl:hidden inline-flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-canvas-default)] hover:border-[var(--fg-subtle)] hover:bg-[var(--control-bg-hover)] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-1"
            >
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: userColor }}
                aria-hidden="true"
              />
            </button>

            {/* Full peer presence pills on wide desktop (xl+) */}
            <div
              className="hidden xl:flex items-center gap-1.5 min-w-0"
              aria-label={`${peers.length} participant${peers.length === 1 ? '' : 's'}`}
            >
              {peers.slice(0, 3).map((peer) => (
                <button
                  key={peer.clientId}
                  type="button"
                  onClick={() => {
                    if (peer.isSelf) {
                      setDraftName(userName);
                      setEditingProfile((v) => !v);
                    }
                  }}
                  aria-expanded={peer.isSelf ? editingProfile : undefined}
                  title={
                    peer.isSelf ? t('header.renameSelfTooltip', { name: peer.name }) : peer.name
                  }
                  aria-label={
                    peer.isSelf ? t('header.renameSelfTooltip', { name: peer.name }) : peer.name
                  }
                  className={`inline-flex h-[24px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-2 text-[11.5px] font-medium text-[var(--fg-default)] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-1 ${
                    peer.isSelf
                      ? 'cursor-pointer hover:border-[var(--fg-subtle)] hover:bg-[var(--control-bg-hover)]'
                      : 'cursor-default'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: peer.isSelf ? userColor : peer.color }}
                    aria-hidden="true"
                  />
                  {peer.isSelf && role === 'host' && (
                    <Crown className="h-3 w-3 shrink-0 text-[var(--done-fg)]" aria-hidden="true" />
                  )}
                  <span className="max-w-[84px] truncate">{peer.name}</span>
                </button>
              ))}
              {peers.length > 3 && (
                <span className="text-[11px] font-mono text-[var(--fg-muted)] tabular-nums shrink-0">
                  +{peers.length - 3}
                </span>
              )}
            </div>

            {editingProfile && (
              <form
                role="dialog"
                aria-label={t('profile.displayName')}
                onSubmit={(e) => {
                  e.preventDefault();
                  commitName();
                }}
                className="absolute right-0 sm:left-0 sm:right-auto top-full z-50 mt-1.5 w-[248px] max-w-[calc(100vw-20px)] rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-overlay)] p-3 shadow-[var(--shadow-overlay)] space-y-2.5"
              >
                <div className="space-y-1">
                  <label
                    htmlFor="header-profile-name"
                    className="block text-[11px] font-semibold text-[var(--fg-muted)]"
                  >
                    {t('profile.displayName')}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      id="header-profile-name"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      autoFocus
                      maxLength={24}
                      className="h-[28px] flex-1 px-2 text-[12px]"
                    />
                    <Button type="submit" variant="accent" size="sm" className="h-[28px] px-2.5 text-[11.5px]">
                      {t('profile.save')}
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold text-[var(--fg-muted)]">
                    {t('profile.color')}
                  </span>
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="radiogroup"
                    aria-label={t('profile.color')}
                  >
                    {PEER_COLORS.map((swatch) => {
                      const selected = userColor.toLowerCase() === swatch.toLowerCase();
                      return (
                        <button
                          key={swatch}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={swatch}
                          onClick={() => onChangeUserColor(swatch)}
                          style={{ backgroundColor: swatch }}
                          className={`inline-flex h-[22px] w-[22px] items-center justify-center rounded-full cursor-pointer transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-2 ${
                            selected
                              ? 'ring-2 ring-[var(--fg-default)] ring-offset-2 ring-offset-[var(--bg-overlay)]'
                              : ''
                          }`}
                        >
                          {selected && (
                            <Check className="h-3 w-3 text-white drop-shadow-xs" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                    <label
                      title={t('profile.customColor')}
                      aria-label={t('profile.customColor')}
                      className={`relative inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border border-[var(--border-default)] cursor-pointer overflow-hidden transition-transform hover:scale-110 ${
                        !PEER_COLORS.some((c) => c.toLowerCase() === userColor.toLowerCase())
                          ? 'ring-2 ring-[var(--fg-default)] ring-offset-2 ring-offset-[var(--bg-overlay)]'
                          : ''
                      }`}
                      style={{
                        background: !PEER_COLORS.some(
                          (c) => c.toLowerCase() === userColor.toLowerCase(),
                        )
                          ? userColor
                          : 'conic-gradient(#f78166, #d29922, #3fb950, #39c5cf, #2f81f7, #a371f7, #db61a2, #f78166)',
                      }}
                    >
                      <input
                        type="color"
                        value={userColor}
                        onChange={(e) => onChangeUserColor(e.target.value)}
                        aria-label={t('profile.customColor')}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      />
                    </label>
                  </div>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Right: Runtime select, Run, Snapshot, Vim, Theme, Room & Access */}
      <div
        className="flex w-full md:w-auto items-center justify-between md:justify-end gap-1 sm:gap-1.5 shrink-0"
        role="toolbar"
        aria-label="Editor and runtime controls"
      >
        {!isLockedOut && (
          <div className="flex items-center gap-1 sm:gap-1.5">
            <Select
              value={language}
              onValueChange={(value) => onChangeLanguage(value as Language)}
              disabled={role === 'viewer'}
            >
              <SelectTrigger
                aria-label="Select programming language"
                className="w-[108px] sm:w-[116px] text-[12.5px] whitespace-nowrap"
              >
                <SelectValue>{LANGUAGE_META[language].label}</SelectValue>
              </SelectTrigger>
              <SelectContent align="end" className="min-w-[216px]">
                {(Object.keys(LANGUAGE_META) as Language[]).map((key) => {
                  const meta = LANGUAGE_META[key];
                  return (
                    <SelectItem key={key} value={key}>
                      <span className="flex w-full items-center justify-between gap-3">
                        <span className="font-medium">{meta.label}</span>
                        <span
                          className={`text-[11px] font-mono ${
                            meta.locality === 'external'
                              ? 'text-[var(--attention-fg)]'
                              : 'text-[var(--fg-muted)]'
                          }`}
                        >
                          {meta.localityLabel}
                        </span>
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>

            {language !== 'markdown' &&
              (isRunning ? (
                <Button variant="destructive" onClick={onStop} aria-label={t('header.stop')}>
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>{t('header.stop')}</span>
                </Button>
              ) : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="primary" onClick={onRun}>
                      <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                      <span>{t('header.run')}</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t('header.runTooltip')}</TooltipContent>
                </Tooltip>
              ))}
          </div>
        )}

        {!isLockedOut && <Separator orientation="vertical" className="hidden md:block mx-0.5" />}

        <div className="flex items-center gap-1 sm:gap-1.5" role="group" aria-label="Workspace actions">
          {!isLockedOut && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="default"
                    size="sm"
                    onClick={onOpenGistModal}
                    aria-label={t('header.gistTooltip')}
                    className="px-2"
                  >
                    <CloudUpload
                      className={`h-3.5 w-3.5 ${
                        hasLinkedGist ? 'text-[var(--success-fg)]' : 'text-[var(--fg-muted)]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="hidden lg:inline">{t('header.gist')}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('header.gistTooltip')}</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => void handleCopySnapshot()}
                    aria-label={t('header.snapshotTooltip')}
                    className="px-2"
                  >
                    {snapCopied ? (
                      <Check
                        className="h-3.5 w-3.5 text-[var(--success-fg)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Link2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    )}
                    <span className="hidden lg:inline">
                      {snapCopied ? t('header.copied') : t('header.snapshot')}
                    </span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('header.snapshotTooltip')}</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="toggle"
                    size="sm"
                    aria-pressed={settings.vimEnabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={onToggleVim}
                    className="px-2"
                  >
                    <Terminal className="hidden sm:inline h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('header.vim')}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('header.vimTooltip')}</TooltipContent>
              </Tooltip>
            </>
          )}

          {/* Interface Language Switcher (i18n) */}
          <Select value={locale} onValueChange={(value) => setLocale(value as AppLocale)}>
            <SelectTrigger
              aria-label={t('header.languageLabel')}
              title={t('header.languageTooltip')}
              className="h-[28px] w-auto gap-1 px-2 text-[11.5px] whitespace-nowrap"
            >
              <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
              <span className="hidden sm:inline">{currentLocaleOption.shortLabel}</span>
            </SelectTrigger>
            <SelectContent align="end" className="min-w-[132px]">
              {APP_LOCALES.map((opt) => (
                <SelectItem key={opt.code} value={opt.code}>
                  <span className="flex w-full items-center justify-between gap-3">
                    <span>{opt.label}</span>
                    <span className="font-mono text-[10.5px] text-[var(--fg-muted)]">
                      {opt.shortLabel}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" asChild aria-label={t('header.docsTooltip')}>
                <a href={resolveAppAssetUrl('docs.html')} target="_blank" rel="noopener noreferrer">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                </a>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('header.docsTooltip')}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={onToggleTheme}
                aria-label={
                  settings.theme === 'dark' ? t('header.themeToLight') : t('header.themeToDark')
                }
              >
                {settings.theme === 'dark' ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {settings.theme === 'dark' ? t('header.themeToLight') : t('header.themeToDark')}
            </TooltipContent>
          </Tooltip>

          {!isLockedOut && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="toggle"
                    size="sm"
                    aria-pressed={rightPanelOpen && activeRightTab === 'info'}
                    onClick={onToggleInfoTab}
                    aria-label={t('header.accessTooltip')}
                    className="px-2"
                  >
                    {accessMode === 'approval' ? (
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : accessMode === 'e2ee-view' ? (
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span className="hidden lg:inline">
                      {accessMode === 'approval'
                        ? t('header.access.approval')
                        : accessMode === 'e2ee-view'
                          ? t('header.access.viewLink')
                          : t('header.access.editLink')}
                    </span>
                    {pendingCount > 0 && (
                      <Badge variant="attention" className="px-1.5 py-0 text-[11px] tabular-nums">
                        {pendingCount}
                      </Badge>
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('header.accessTooltip')}</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="toggle"
                    size="icon"
                    aria-pressed={rightPanelOpen}
                    onClick={onToggleRightPanel}
                    aria-label={
                      rightPanelOpen ? t('header.sidePanel.hide') : t('header.sidePanel.show')
                    }
                    className="hidden sm:inline-flex"
                  >
                    {rightPanelOpen ? (
                      <PanelRightClose className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <PanelRight className="h-4 w-4" aria-hidden="true" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {rightPanelOpen ? t('header.sidePanel.hide') : t('header.sidePanel.show')}
                </TooltipContent>
              </Tooltip>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
