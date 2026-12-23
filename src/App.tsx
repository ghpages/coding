import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Code2,
  History,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  Terminal,
  Upload,
} from 'lucide-react';
import { ApprovalActions } from '@/components/ApprovalActions';
import { HeaderToolbar } from '@/components/HeaderToolbar';
import { ProgressiveMarkdownPreview } from '@/components/ProgressiveMarkdownPreview';
import { StatusBar } from '@/components/StatusBar';
import { WaitingRoom } from '@/components/WaitingRoom';

const loadMarkdownEditor = () => import('@/components/MarkdownEditor');
const MarkdownEditor = lazy(() =>
  loadMarkdownEditor().then((m) => ({ default: m.MarkdownEditor })),
);
const CodeEditor = lazy(() =>
  import('@/components/CodeEditor').then((m) => ({ default: m.CodeEditor })),
);
const ConsolePanel = lazy(() =>
  import('@/components/ConsolePanel').then((m) => ({ default: m.ConsolePanel })),
);
const GistPublishModal = lazy(() =>
  import('@/components/GistPublishModal').then((m) => ({ default: m.GistPublishModal })),
);
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useActivitySignalsTracker } from '@/hooks/useActivitySignalsTracker';
import { useI18n } from '@/hooks/useI18n';
import { useRoomSession } from '@/hooks/useRoomSession';
import { markExternalLangConfirmed, useRuntimeExecution } from '@/hooks/useRuntimeExecution';
import { useSplitPane } from '@/hooks/useSplitPane';
import { useViewportSegments } from '@/hooks/useViewportSegments';
import type { AuthorBarsPref } from '@/lib/authorAttribution';
import { randomId } from '@/lib/crypto';
import type { MarkdownSplitCursorSync, MarkdownViewSyncState } from '@/lib/markdownCursorMap';
import {
  LANGUAGE_META,
  loadOrCreateLocalUser,
  loadSavedSettings,
  saveSettings,
} from '@/lib/defaults';
import { FILE_IMPORT_ACCEPT } from '@/lib/fileImport';
import {
  startMcpEditorBridge,
  type McpWriteConfirmationRequest,
} from '@/lib/mcpBridge';
import type { CursorPosition, EditorSettings, RightPanelTab, VimMode } from '@/types';

export function App() {
  const { t } = useI18n();
  const [localUser, setLocalUser] = useState(() => loadOrCreateLocalUser());
  const [settings, setSettings] = useState<EditorSettings>(() => loadSavedSettings());
  const [vimMode, setVimMode] = useState<VimMode>(() =>
    loadSavedSettings().vimEnabled ? 'NORMAL' : 'OFF',
  );
  const [cursor, setCursor] = useState<CursorPosition>({ line: 1, col: 1 });
  const [statusMessage, setStatusMessage] = useState('');
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [rightPanelMounted, setRightPanelMounted] = useState(false);
  const [activeRightTab, setActiveRightTab] = useState<RightPanelTab>('ai');
  const [flutterRunVersion, setFlutterRunVersion] = useState(0);
  const [mobilePane, setMobilePane] = useState<'code' | 'side'>('code');
  const [markdownViewMode, setMarkdownViewMode] = useState<'doc' | 'split' | 'source'>('doc');
  const markdownRawSource = markdownViewMode === 'source';
  const markdownSplitMode = markdownViewMode === 'split';
  const [markdownViewSync, setMarkdownViewSync] = useState<MarkdownViewSyncState | null>(null);
  const markdownSyncSeqRef = useRef(0);
  const [markdownSplitCursor, setMarkdownSplitCursor] = useState<MarkdownSplitCursorSync | null>(null);
  const markdownSplitCursorSeqRef = useRef(0);
  const handleDocSplitCursor = useCallback((anchorOffset: number, headOffset: number) => {
    markdownSplitCursorSeqRef.current += 1;
    setMarkdownSplitCursor({
      origin: 'doc',
      anchorOffset,
      headOffset,
      seq: markdownSplitCursorSeqRef.current,
    });
  }, []);
  const handleSourceSplitCursor = useCallback((anchorOffset: number, headOffset: number) => {
    markdownSplitCursorSeqRef.current += 1;
    setMarkdownSplitCursor({
      origin: 'source',
      anchorOffset,
      headOffset,
      seq: markdownSplitCursorSeqRef.current,
    });
  }, []);
  useEffect(() => {
    if (!markdownSplitMode) {
      setMarkdownSplitCursor(null);
    }
  }, [markdownSplitMode]);
  const [followingPeerId, setFollowingPeerId] = useState<number | null>(null);
  const [jumpToSelfSeq, setJumpToSelfSeq] = useState(0);
  const [authorBarsPref, setAuthorBarsPref] = useState<AuthorBarsPref>(() => {
    try {
      const saved =
        typeof localStorage !== 'undefined'
          ? localStorage.getItem('coding-pages:author-bars')
          : null;
      if (saved === 'on' || saved === 'off') return saved;
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });
  const [gistModalOpen, setGistModalOpen] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [pendingMcpConfirm, setPendingMcpConfirm] = useState<{
    req: McpWriteConfirmationRequest;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef(0);
  const mcpApprovedUntilRef = useRef<{ roomId: string; until: number } | null>(null);
  const pendingMcpConfirmRef = useRef<{
    req: McpWriteConfirmationRequest;
    resolve: (ok: boolean) => void;
  } | null>(null);
  pendingMcpConfirmRef.current = pendingMcpConfirm;

  const statusTimerRef = useRef<number | null>(null);
  const showStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setStatusMessage('');
      statusTimerRef.current = null;
    }, 3400);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
    saveSettings(settings);
  }, [settings]);

  const handleToggleWrap = useCallback(() => {
    setSettings((prev) => {
      const next = !prev.lineWrap;
      showStatus(next ? t('status.softWrapOn') : t('status.softWrapOff'));
      return { ...prev, lineWrap: next };
    });
  }, [showStatus, t]);

  const handleToggleAuthorBars = useCallback(
    (currentlyVisible: boolean) => {
      const next: AuthorBarsPref = currentlyVisible ? 'off' : 'on';
      setAuthorBarsPref(next);
      try {
        localStorage.setItem('coding-pages:author-bars', next);
      } catch {
        // ignore storage errors
      }
      showStatus(next === 'on' ? t('author.toggleShow') : t('author.toggleHide'));
    },
    [showStatus, t],
  );

  // Global Alt+Z shortcut (VS Code standard) to toggle soft wrap anywhere
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyZ') {
        e.preventDefault();
        handleToggleWrap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleWrap]);

  const room = useRoomSession({
    localUser,
    setLocalUser,
    showStatus,
  });

  // If user opened a #p2p=<offer> link, open Room & Access tab immediately so they can copy their Answer code
  useEffect(() => {
    if (room.hasInitialManualOffer) {
      setRightPanelOpen(true);
      setActiveRightTab('info');
      if (typeof window !== 'undefined' && window.innerWidth < 640) {
        setMobilePane('side');
      }
    }
  }, [room.hasInitialManualOffer]);

  // Prefetch the active editor chunk immediately (including while waiting for approval)
  // so progressive preview hands off seamlessly to the full interactive editor.
  useEffect(() => {
    if (
      room.language === 'markdown' ||
      room.gateState === 'waiting' ||
      room.gateState === 'missing-key'
    ) {
      void import('@/components/MarkdownEditor');
    }
  }, [room.gateState, room.language]);

  useEffect(() => {
    if (rightPanelOpen || mobilePane === 'side' || room.hasInitialManualOffer) {
      setRightPanelMounted(true);
    }
  }, [mobilePane, rightPanelOpen, room.hasInitialManualOffer]);

  const isLockedOut = room.gateState !== 'granted';

  const followedPeer =
    followingPeerId !== null
      ? (room.peers.find((p) => !p.isSelf && p.clientId === followingPeerId) ?? null)
      : null;

  useEffect(() => {
    setFollowingPeerId(null);
  }, [room.roomId, isLockedOut]);

  useEffect(() => {
    if (followingPeerId !== null && !followedPeer) {
      setFollowingPeerId(null);
    }
  }, [followedPeer, followingPeerId]);

  const handleToggleFollowPeer = useCallback(
    (clientId: number) => {
      setFollowingPeerId((prev) => {
        if (prev === clientId) {
          showStatus(t('header.stopFollowing'));
          return null;
        }
        const peer = room.peers.find((p) => !p.isSelf && p.clientId === clientId);
        if (peer) {
          showStatus(t('header.followBanner', { name: peer.name }));
        }
        return clientId;
      });
    },
    [room.peers, showStatus, t],
  );

  const handleStopFollowing = useCallback(() => {
    setFollowingPeerId(null);
  }, []);

  const handleJumpToMyCursor = useCallback(() => {
    setFollowingPeerId(null);
    setJumpToSelfSeq((n) => n + 1);
  }, []);

  const runtime = useRuntimeExecution({
    roomId: room.roomId,
    sessionRef: room.sessionRef,
    languageRef: room.languageRef,
    roleRef: room.roleRef,
    localUser,
    isLockedOut,
    remoteExternalLangFlag: room.remoteExternalLangFlag,
    clearRemoteExternalLangFlag: room.clearRemoteExternalLangFlag,
    entries: room.entries,
    setEntries: room.setEntries,
    setOutputMeta: room.setOutputMeta,
    setLastDurationMs: room.setLastDurationMs,
    setLastRunOk: room.setLastRunOk,
    setActiveRightTab,
    recordBeforeRun: room.recordBeforeRun,
    showStatus,
  });

  const handleRun = useCallback(() => {
    setRightPanelOpen(true);
    setActiveRightTab('output');
    if (room.languageRef.current === 'flutter') {
      setFlutterRunVersion((v) => v + 1);
    }
    runtime.handleRun();
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      setMobilePane('side');
    }
  }, [room.languageRef, runtime]);

  const handleToggleInfoTab = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      if (mobilePane === 'side' && activeRightTab === 'info') {
        setMobilePane('code');
      } else {
        setActiveRightTab('info');
        setMobilePane('side');
      }
      return;
    }
    if (rightPanelOpen && activeRightTab === 'info') {
      setRightPanelOpen(false);
    } else {
      setActiveRightTab('info');
      setRightPanelOpen(true);
    }
  }, [activeRightTab, mobilePane, rightPanelOpen]);

  const handleToggleRightPanel = useCallback(() => {
    setRightPanelOpen((prev) => {
      const next = !prev;
      if (next && room.language !== 'markdown' && activeRightTab === 'ai' && room.entries.length > 0) {
        setActiveRightTab('output');
      }
      return next;
    });
  }, [activeRightTab, room.entries.length, room.language]);

  const handleChangeLanguage = useCallback(
    (nextLang: Parameters<typeof room.handleChangeLanguage>[0]) => {
      if (nextLang === 'markdown') {
        setMarkdownViewMode('doc');
      }
      if (LANGUAGE_META[nextLang].locality === 'external') {
        markExternalLangConfirmed(room.roomId, nextLang);
      }
      room.handleChangeLanguage(nextLang);
      runtime.setRuntimeState('idle');
      runtime.setRuntimeDetail('');
    },
    [room, runtime],
  );

  const handleFileImport = useCallback(
    async (file: File) => {
      const result = await room.handleImportFile(file);
      if (result.ok) {
        setMarkdownViewMode(result.preferRawSource ? 'source' : 'doc');
        runtime.setRuntimeState('idle');
        runtime.setRuntimeDetail('');
      }
    },
    [room, runtime],
  );

  const handleTriggerUpload = useCallback(() => {
    if (room.role === 'viewer') return;
    fileInputRef.current?.click();
  }, [room.role]);

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) {
        void handleFileImport(file);
      }
    },
    [handleFileImport],
  );

  const hasDraggedFiles = (dt: DataTransfer | null): boolean =>
    Boolean(dt && Array.from(dt.types).includes('Files'));

  const handleEditorDragEnter = useCallback(
    (e: React.DragEvent<HTMLElement>) => {
      if (room.role === 'viewer' || !hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      dragCounterRef.current += 1;
      setIsDraggingFile(true);
    },
    [room.role],
  );

  const handleEditorDragOver = useCallback(
    (e: React.DragEvent<HTMLElement>) => {
      if (room.role === 'viewer' || !hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDraggingFile) {
        setIsDraggingFile(true);
      }
    },
    [isDraggingFile, room.role],
  );

  const handleEditorDragLeave = useCallback((e: React.DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDraggingFile(false);
    }
  }, []);

  const handleEditorDrop = useCallback(
    (e: React.DragEvent<HTMLElement>) => {
      if (room.role === 'viewer' || !hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      dragCounterRef.current = 0;
      setIsDraggingFile(false);
      const file = e.dataTransfer.files?.[0];
      if (file) {
        void handleFileImport(file);
      }
    },
    [handleFileImport, room.role],
  );

  useEffect(() => {
    if (!isDraggingFile) return;
    const resetDrag = () => {
      dragCounterRef.current = 0;
      setIsDraggingFile(false);
    };
    window.addEventListener('dragend', resetDrag);
    window.addEventListener('blur', resetDrag);
    return () => {
      window.removeEventListener('dragend', resetDrag);
      window.removeEventListener('blur', resetDrag);
    };
  }, [isDraggingFile]);

  // Sync UI editor mode when Host or another Editor switches the room language remotely
  useEffect(() => {
    if (room.language === 'markdown') {
      setMarkdownViewMode('doc');
    }
    setMarkdownViewSync(null);
    runtime.setRuntimeState('idle');
    runtime.setRuntimeDetail('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.language, room.roomId]);

  const isCodeEditorActive = room.language !== 'markdown' || markdownViewMode !== 'doc';
  useEffect(() => {
    if (!isCodeEditorActive) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    void import('@/lib/vimCommands').then(({ registerVimCommands }) => {
      if (cancelled) return;
      cleanup = registerVimCommands({
        onRun: handleRun,
        onClear: runtime.handleClear,
        onChangeLanguage: handleChangeLanguage,
        onShareSnapshot: () => {
          void room.handleCopySnapshotLink();
        },
        onOpenHelp: () => {
          setRightPanelOpen(true);
          setActiveRightTab('info');
          if (typeof window !== 'undefined' && window.innerWidth < 640) {
            setMobilePane('side');
          }
        },
        onUpdateSettings: setSettings,
        onStatusMessage: showStatus,
        onToggleMarkdownMode: (mode) => {
          if (room.languageRef.current === 'markdown') {
            setMarkdownViewMode(mode === 'source' ? 'source' : 'doc');
            showStatus(
              mode === 'source'
                ? 'Switched to raw Markdown source'
                : 'Switched to Markdown Doc preview',
            );
          }
        },
      });
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [
    handleChangeLanguage,
    handleRun,
    isCodeEditorActive,
    room.handleCopySnapshotLink,
    room.languageRef,
    runtime.handleClear,
    showStatus,
  ]);

  const { workspaceRef, splitPercent, isStacked, startResize, handleDividerKeyDown } =
    useSplitPane(58);
  const viewportSegments = useViewportSegments();

  const tabIdRef = useRef<string>('');
  if (!tabIdRef.current) {
    tabIdRef.current = randomId(6);
  }

  const mcpBridgeStateRef = useRef({
    roomId: room.roomId,
    language: room.language,
    entries: room.entries,
    role: room.role,
    isLockedOut,
    peers: room.peers,
    sessionRef: room.sessionRef,
    handleApplyAiCode: room.handleApplyAiCode,
    handleRun,
  });
  mcpBridgeStateRef.current = {
    roomId: room.roomId,
    language: room.language,
    entries: room.entries,
    role: room.role,
    isLockedOut,
    peers: room.peers,
    sessionRef: room.sessionRef,
    handleApplyAiCode: room.handleApplyAiCode,
    handleRun,
  };

  useEffect(() => {
    // Deny any pending MCP confirmation when switching rooms
    if (pendingMcpConfirmRef.current) {
      pendingMcpConfirmRef.current.resolve(false);
      setPendingMcpConfirm(null);
    }
  }, [room.roomId]);

  // Preload MarkdownEditor JS chunk while E2EE bootstrap preview is displayed, without
  // mounting Tiptap/y-prosemirror onto an empty yMarkdown fragment (prevents blank flash).
  useEffect(() => {
    if (room.bootstrapPreview && room.language === 'markdown') {
      void loadMarkdownEditor();
    }
  }, [room.bootstrapPreview, room.language]);

  // Transparent Activity Signals capture (active ONLY when Host enables it for this room)
  useActivitySignalsTracker({
    session: room.session,
    enabled: room.activitySignalsEnabled,
    isLockedOut,
    readOnly: room.role === 'viewer',
    actorName: localUser.name,
    actorColor: localUser.color,
    onLargePaste: room.recordAfterLargePaste,
  });

  const resolveMcpConfirm = useCallback((approved: boolean, rememberTenMin = false) => {
    const current = pendingMcpConfirmRef.current;
    if (!current) return;
    if (approved && rememberTenMin) {
      mcpApprovedUntilRef.current = {
        roomId: current.req.roomId,
        until: Date.now() + 10 * 60_000,
      };
    }
    setPendingMcpConfirm(null);
    current.resolve(approved);
  }, []);

  useEffect(() => {
    return startMcpEditorBridge({
      tabId: tabIdRef.current,
      getRoomId: () => mcpBridgeStateRef.current.roomId,
      getLanguage: () => mcpBridgeStateRef.current.language,
      getCode: () => mcpBridgeStateRef.current.sessionRef.current?.getCode() ?? '',
      getEntries: () => mcpBridgeStateRef.current.entries,
      getRole: () => mcpBridgeStateRef.current.role,
      getIsLockedOut: () => mcpBridgeStateRef.current.isLockedOut,
      getPeers: () => mcpBridgeStateRef.current.peers,
      replaceCode: (code, lang) =>
        mcpBridgeStateRef.current.handleApplyAiCode(code, lang, 'MCP AI edit'),
      runCode: () => mcpBridgeStateRef.current.handleRun(),
      confirmWriteAction: (req) => {
        const lease = mcpApprovedUntilRef.current;
        if (lease && lease.roomId === req.roomId && Date.now() < lease.until) {
          return Promise.resolve(true);
        }
        // Reject overlapping unconfirmed MCP requests cleanly
        if (pendingMcpConfirmRef.current) {
          return Promise.resolve(false);
        }
        return new Promise<boolean>((resolve) => {
          let settled = false;
          const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            resolve(ok);
          };
          const timer = window.setTimeout(() => {
            setPendingMcpConfirm((prev) => (prev?.req === req ? null : prev));
            finish(false);
          }, 42_000);
          setPendingMcpConfirm({ req, resolve: finish });
        });
      },
    });
  }, []);

  const leadRequest = room.pendingRequests[0];

  return (
    <TooltipProvider delayDuration={300}>
      <div
        className="flex h-[100dvh] flex-col overflow-hidden bg-[var(--bg-canvas-default)] text-[var(--fg-default)]"
        data-fold-mode={viewportSegments.foldMode}
        data-form-factor={viewportSegments.formFactor}
        style={
          viewportSegments.pane1Size !== null
            ? ({
                '--fold-pane-1': `${viewportSegments.pane1Size}px`,
                '--fold-hinge': `${viewportSegments.hingeSize}px`,
              } as React.CSSProperties)
            : undefined
        }
      >
        <HeaderToolbar
          roomId={room.roomId}
          peers={room.peers}
          pastSessions={room.pastSessions}
          syncState={room.syncState}
          language={room.language}
          runtimeState={runtime.runtimeState}
          settings={settings}
          userName={localUser.name}
          userColor={localUser.color}
          accessMode={room.accessMode}
          timedMode={room.timedMode}
          activitySignalsEnabled={room.activitySignalsEnabled}
          hostOnline={room.hostOnline}
          timedRemainingMs={room.timedRemainingMs}
          role={room.role}
          pendingCount={room.pendingRequests.length}
          isLockedOut={isLockedOut}
          hasLinkedGist={Boolean(room.linkedGist)}
          rightPanelOpen={rightPanelOpen}
          activeRightTab={activeRightTab}
          followingPeerId={followingPeerId}
          onToggleFollowPeer={handleToggleFollowPeer}
          onJumpToMyCursor={handleJumpToMyCursor}
          onChangeLanguage={handleChangeLanguage}
          onRun={handleRun}
          onStop={runtime.handleStop}
          onCopyRoomLink={room.handleCopyRoomLink}
          onCopySnapshotLink={room.handleCopySnapshotLink}
          onOpenGistModal={() => setGistModalOpen(true)}
          onNewRoom={room.handleNewRoom}
          onSwitchSession={room.handleSwitchSession}
          onDeleteSession={room.handleDeletePastSession}
          onRenameUser={room.handleRenameUser}
          onChangeUserColor={room.handleChangeUserColor}
          onToggleVim={() =>
            setSettings((prev) => ({ ...prev, vimEnabled: !prev.vimEnabled }))
          }
          onToggleTheme={() =>
            setSettings((prev) => ({
              ...prev,
              theme: prev.theme === 'dark' ? 'light' : 'dark',
            }))
          }
          onToggleInfoTab={handleToggleInfoTab}
          onOpenActivityLog={() => {
            setRightPanelMounted(true);
            setRightPanelOpen(true);
            setActiveRightTab('history');
            if (typeof window !== 'undefined' && window.innerWidth < 640) {
              setMobilePane('side');
            }
          }}
          onToggleRightPanel={handleToggleRightPanel}
        />

        {/* Host inline approval banner when a guest knocks */}
        {room.role === 'host' && leadRequest && (
          <div
            className="flex flex-wrap shrink-0 items-center justify-between gap-2 border-b border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-3 py-2 text-[12.5px] text-[var(--fg-default)]"
            role="status"
            aria-live="polite"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: leadRequest.color }}
                aria-hidden="true"
              />
              <span>
                {t('approval.requestingAccess', { name: leadRequest.name })}
                {room.pendingRequests.length > 1 && (
                  <span className="tabular-nums">
                    {' '}
                    {t('approval.moreRequests', { count: room.pendingRequests.length - 1 })}
                  </span>
                )}
              </span>
              <Badge variant="default" className="font-mono text-[11px] tabular-nums">
                SAS {leadRequest.sasCode}
              </Badge>
            </div>
            <ApprovalActions
              guestId={leadRequest.guestId}
              guestName={leadRequest.name}
              onApprove={room.handleApproveRequest}
              onDeny={room.handleDenyRequest}
            />
          </div>
        )}

        {/* Security [#12]: Explicit human confirmation before applying MCP write/run tool calls */}
        {pendingMcpConfirm && !isLockedOut && (
          <div
            className="flex flex-wrap shrink-0 items-center justify-between gap-2 border-b border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-3 py-2 text-[12.5px] text-[var(--fg-default)]"
            role="alert"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle
                className="h-4 w-4 shrink-0 text-[var(--attention-fg)]"
                aria-hidden="true"
              />
              <span className="truncate">
                MCP tool <code className="font-mono font-semibold">{pendingMcpConfirm.req.action}</code>{' '}
                requests permission: {pendingMcpConfirm.req.summary}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button variant="accent" size="sm" onClick={() => resolveMcpConfirm(true, false)}>
                Allow once
              </Button>
              <Button variant="default" size="sm" onClick={() => resolveMcpConfirm(true, true)}>
                Allow 10m
              </Button>
              <Button variant="ghost" size="sm" onClick={() => resolveMcpConfirm(false)}>
                Deny
              </Button>
            </div>
          </div>
        )}

        {/* Security [L-4]: One-time confirmation before sending code to external API after remote lang switch */}
        {runtime.pendingExternalConfirm && !isLockedOut && (
          <div
            className="flex flex-wrap shrink-0 items-center justify-between gap-2 border-b border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-3 py-2 text-[12.5px] text-[var(--fg-default)]"
            role="alert"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle
                className="h-4 w-4 shrink-0 text-[var(--attention-fg)]"
                aria-hidden="true"
              />
              <span>
                A peer switched this room to{' '}
                <strong>{LANGUAGE_META[runtime.pendingExternalConfirm].label}</strong>.{' '}
                {LANGUAGE_META[runtime.pendingExternalConfirm].privacySummary}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button variant="accent" size="sm" onClick={runtime.confirmExternalRun}>
                {t('banner.sendAndRun')}
              </Button>
              <Button variant="ghost" size="sm" onClick={runtime.cancelExternalRun}>
                {t('comments.cancel')}
              </Button>
            </div>
          </div>
        )}

        {room.snapshotBanner && !isLockedOut && (
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--accent-muted)] bg-[var(--accent-subtle)] px-3 py-2 text-[12.5px] text-[var(--fg-default)]"
            role="note"
          >
            <span>{t('banner.snapshotLoaded')}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button variant="default" size="sm" onClick={() => void room.handleCopyRoomLink()}>
                {t('banner.forkNewRoom')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => room.setSnapshotBanner(false)}>
                {t('banner.dismiss')}
              </Button>
            </div>
          </div>
        )}

        {isLockedOut ? (
          <WaitingRoom
            roomId={room.roomId}
            gateState={room.gateState as Exclude<typeof room.gateState, 'granted'>}
            userName={localUser.name}
            sasCode={room.guestSasCode}
            hasPinnedHost={Boolean(room.hostFingerprint)}
            onRequestAccess={room.handleGuestRequestAccess}
            onCreateNewRoom={room.handleNewRoom}
          />
        ) : (
          <>
            {/* Mobile-only unified Primer UnderlineNav switcher (gives 100% height to active pane on phones) */}
            <nav
              aria-label="Mobile workspace view"
              className="flex sm:hidden h-[40px] shrink-0 items-center border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-1.5 overflow-x-auto no-scrollbar"
            >
              {(
                [
                  {
                    id: 'code' as const,
                    label: room.language === 'markdown' ? t('tabs.doc') : t('tabs.code'),
                    icon: Code2,
                    count: room.drawings.length,
                    attention: false,
                  },
                  {
                    id: 'output' as const,
                    label: t('tabs.output'),
                    icon: Terminal,
                    count: room.entries.length,
                    attention: false,
                  },
                  {
                    id: 'ai' as const,
                    label: t('tabs.ai'),
                    icon: Sparkles,
                    count: 0,
                    attention: false,
                  },
                  {
                    id: 'history' as const,
                    label: t('tabs.history'),
                    icon: History,
                    count: room.revisions.length,
                    attention: false,
                  },
                  {
                    id: 'info' as const,
                    label: t('tabs.access'),
                    icon: room.accessMode === 'approval' ? Lock : ShieldCheck,
                    count: room.pendingRequests.length,
                    attention: room.pendingRequests.length > 0,
                  },
                ]
              ).map((tab) => {
                const Icon = tab.icon;
                const isActive =
                  tab.id === 'code'
                    ? mobilePane === 'code'
                    : mobilePane === 'side' && activeRightTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      if (tab.id === 'code') {
                        setMobilePane('code');
                      } else {
                        setActiveRightTab(tab.id);
                        setMobilePane('side');
                      }
                    }}
                    className={`relative flex-1 inline-flex h-[40px] items-center justify-center gap-1 px-1.5 text-[12px] whitespace-nowrap cursor-pointer select-none transition-colors ${
                      isActive
                        ? 'font-semibold text-[var(--fg-default)] after:absolute after:inset-x-1.5 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[var(--underline-active)]'
                        : 'font-medium text-[var(--fg-muted)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <Badge
                        variant={tab.attention ? 'attention' : 'counter'}
                        className="tabular-nums"
                      >
                        {tab.count}
                      </Badge>
                    )}
                  </button>
                );
              })}
            </nav>

            <main
              className="workspace-split"
              data-mobile-pane={mobilePane}
              data-side-open={rightPanelOpen ? 'true' : 'false'}
              data-fold-mode={viewportSegments.foldMode}
              data-form-factor={viewportSegments.formFactor}
              ref={workspaceRef}
              style={
                {
                  '--editor-basis': `${splitPercent}%`,
                  ...(viewportSegments.pane1Size !== null
                    ? {
                        '--fold-pane-1': `${viewportSegments.pane1Size}px`,
                        '--fold-hinge': `${viewportSegments.hingeSize}px`,
                      }
                    : {}),
                } as React.CSSProperties
              }
            >
              <section
                className="workspace-editor-pane relative"
                aria-label="Code editor pane"
                onDragEnter={handleEditorDragEnter}
                onDragOver={handleEditorDragOver}
                onDragLeave={handleEditorDragLeave}
                onDrop={handleEditorDrop}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={FILE_IMPORT_ACCEPT}
                  className="hidden"
                  aria-label="Upload file to edit"
                  onChange={handleFileInputChange}
                />
                <div
                  className={
                    room.language === 'markdown' && markdownSplitMode
                      ? 'md-split-container flex flex-1 min-h-0 flex-col md:flex-row'
                      : 'flex flex-1 min-h-0 flex-col'
                  }
                >
                {room.session && room.language === 'markdown' && (
                  <>
                    {!markdownRawSource && room.bootstrapPreview && (
                      <ProgressiveMarkdownPreview
                        session={room.session}
                        displayFilename={room.uploadedFilename || room.bootstrapPreview.filename}
                        bootstrapCode={room.bootstrapPreview.code}
                        bootstrapTruncated={room.bootstrapPreview.truncated}
                        statusLabel="Syncing live room…"
                      />
                    )}
                    {!room.bootstrapPreview && (
                      <div
                        className={
                          markdownRawSource
                            ? 'hidden'
                            : markdownSplitMode
                              ? 'md-split-preview-pane flex flex-1 min-w-0 min-h-0 flex-col border-b md:border-b-0 md:border-r border-[var(--border-default)]'
                              : 'flex flex-1 min-h-0 flex-col'
                        }
                      >
                        <Suspense
                          fallback={
                            <ProgressiveMarkdownPreview
                              session={room.session}
                              displayFilename={room.uploadedFilename}
                            />
                          }
                        >
                          <MarkdownEditor
                            session={room.session}
                            drawings={room.drawings}
                            userName={localUser.name}
                            userColor={localUser.color}
                            readOnly={room.role === 'viewer'}
                            isHost={room.role === 'host'}
                            peerCount={Math.max(1, room.peers.length)}
                            hidden={markdownRawSource}
                            markdownViewMode={markdownViewMode}
                            vimEnabled={settings.vimEnabled}
                            lineWrap={settings.lineWrap}
                            authorBarsPref={authorBarsPref}
                            syncFromSource={markdownViewSync}
                            splitCursorSync={markdownSplitMode ? markdownSplitCursor : null}
                            onSplitCursorSync={markdownSplitMode ? handleDocSplitCursor : undefined}
                            displayFilename={room.uploadedFilename}
                            followingPeerId={followingPeerId}
                            followedPeer={followedPeer}
                            jumpToSelfSeq={jumpToSelfSeq}
                            onStopFollowing={handleStopFollowing}
                            onJumpToMyCursor={handleJumpToMyCursor}
                            onCopyCode={room.handleCopyCode}
                            onToggleWrap={handleToggleWrap}
                            onToggleAuthorBars={handleToggleAuthorBars}
                            onUploadFile={handleTriggerUpload}
                            onSwitchToDoc={() => setMarkdownViewMode('doc')}
                            onSwitchToSplit={() => setMarkdownViewMode('split')}
                            onSwitchToSource={(sync) => {
                              if (sync) {
                                markdownSyncSeqRef.current += 1;
                                setMarkdownViewSync({ ...sync, seq: markdownSyncSeqRef.current });
                              }
                              setMarkdownViewMode('source');
                            }}
                            onVimModeChange={setVimMode}
                            onCursorChange={setCursor}
                            onRun={handleRun}
                            onClear={runtime.handleClear}
                            onChangeLanguage={handleChangeLanguage}
                            onShareSnapshot={() => {
                              void room.handleCopySnapshotLink();
                            }}
                            onOpenHelp={() => {
                              setRightPanelOpen(true);
                              setActiveRightTab('info');
                              if (typeof window !== 'undefined' && window.innerWidth < 640) {
                                setMobilePane('side');
                              }
                            }}
                            onUpdateSettings={setSettings}
                            onStatusMessage={showStatus}
                          />
                        </Suspense>
                      </div>
                    )}
                  </>
                )}
                {room.session && (room.language !== 'markdown' || markdownViewMode !== 'doc') && (
                  <>
                    {room.bootstrapPreview && (
                      <div
                        data-testid="progressive-code-preview"
                        className="flex flex-1 min-h-0 flex-col bg-[var(--bg-canvas-default)]"
                      >
                        <div className="flex h-[40px] shrink-0 items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 text-[12px] text-[var(--fg-muted)]">
                          <span className="font-mono font-semibold text-[var(--fg-default)]">
                            {room.uploadedFilename ||
                              room.bootstrapPreview.filename ||
                              LANGUAGE_META[room.language].filename}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-fg)]" />
                            <span>Syncing live room…</span>
                          </span>
                        </div>
                        <pre className="flex-1 overflow-auto p-4 font-mono text-[13px] leading-relaxed text-[var(--fg-default)] whitespace-pre-wrap">
                          {room.bootstrapPreview.code}
                        </pre>
                      </div>
                    )}
                    <div
                      className={
                        room.bootstrapPreview
                          ? 'hidden'
                          : room.language === 'markdown' && markdownSplitMode
                            ? 'md-split-source-pane flex flex-1 min-w-0 min-h-0 flex-col'
                            : 'flex flex-1 min-w-0 min-h-0 flex-col'
                      }
                    >
                      <Suspense
                        fallback={
                          <div className="flex flex-1 min-h-0 flex-col bg-[var(--bg-canvas-default)]">
                            <div className="flex h-[40px] shrink-0 items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 text-[12px] text-[var(--fg-muted)]">
                              <span className="font-mono font-semibold text-[var(--fg-default)]">
                                {room.uploadedFilename || LANGUAGE_META[room.language].filename}
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-fg)]" />
                                <span>Loading code editor…</span>
                              </span>
                            </div>
                            <pre className="flex-1 overflow-auto p-4 font-mono text-[13px] leading-relaxed text-[var(--fg-muted)] whitespace-pre-wrap">
                              {(room.session.getCode() || room.bootstrapPreview?.code || '').slice(0, 6000)}
                            </pre>
                          </div>
                        }
                      >
                        <CodeEditor
                      session={room.session}
                      language={room.language}
                      settings={settings}
                      drawings={room.drawings}
                      userName={localUser.name}
                      userColor={localUser.color}
                      readOnly={room.role === 'viewer'}
                      peerCount={Math.max(1, room.peers.length)}
                      authorBarsPref={authorBarsPref}
                      initialMarkdownSync={room.language === 'markdown' ? markdownViewSync : null}
                      splitCursorSync={
                        room.language === 'markdown' && markdownSplitMode
                          ? markdownSplitCursor
                          : null
                      }
                      onSplitCursorSync={
                        room.language === 'markdown' && markdownSplitMode
                          ? handleSourceSplitCursor
                          : undefined
                      }
                      displayFilename={room.uploadedFilename}
                      followingPeerId={followingPeerId}
                      followedPeer={followedPeer}
                      jumpToSelfSeq={jumpToSelfSeq}
                      onStopFollowing={handleStopFollowing}
                      onJumpToMyCursor={handleJumpToMyCursor}
                      onRun={handleRun}
                      onClear={runtime.handleClear}
                      onCopyCode={room.handleCopyCode}
                      onToggleWrap={handleToggleWrap}
                      onToggleAuthorBars={handleToggleAuthorBars}
                      onUploadFile={handleTriggerUpload}
                      markdownViewMode={room.language === 'markdown' ? markdownViewMode : undefined}
                      onSwitchToMarkdownDoc={
                        room.language === 'markdown'
                          ? (sync) => {
                              if (sync) {
                                markdownSyncSeqRef.current += 1;
                                setMarkdownViewSync({ ...sync, seq: markdownSyncSeqRef.current });
                              }
                              setMarkdownViewMode('doc');
                            }
                          : undefined
                      }
                      onSwitchToMarkdownSplit={
                        room.language === 'markdown'
                          ? () => setMarkdownViewMode('split')
                          : undefined
                      }
                      onVimModeChange={setVimMode}
                      onCursorChange={setCursor}
                    />
                      </Suspense>
                    </div>
                  </>
                )}
                </div>
                {isDraggingFile && room.role !== 'viewer' && (
                  <div
                    className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[var(--bg-canvas-default)]/88 p-4 backdrop-blur-[2px]"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="flex max-w-[340px] flex-col items-center gap-2 rounded-[10px] border-2 border-dashed border-[var(--accent-fg)] bg-[var(--bg-canvas-subtle)] px-6 py-5 text-center shadow-lg">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent-fg)]">
                        <Upload className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <p className="text-[14px] font-semibold text-[var(--fg-default)]">
                        {t('editor.dropTitle')}
                      </p>
                      <p className="text-[12px] text-[var(--fg-muted)]">
                        {t('editor.dropSubtitle')}
                      </p>
                    </div>
                  </div>
                )}
              </section>

            <div
              className="workspace-divider"
              role="separator"
              aria-orientation={isStacked ? 'horizontal' : 'vertical'}
              aria-label="Resize editor and output panels"
              aria-valuenow={Math.round(splitPercent)}
              aria-valuemin={25}
              aria-valuemax={80}
              tabIndex={0}
              onPointerDown={startResize}
              onKeyDown={handleDividerKeyDown}
            />

            {rightPanelMounted && (
              <Suspense
                fallback={
                  <aside className="workspace-side-pane flex items-center justify-center text-[12.5px] text-[var(--fg-muted)]">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-fg)]" />
                  </aside>
                }
              >
                <ConsolePanel
                  activeTab={activeRightTab}
                  onTabChange={setActiveRightTab}
                  onClosePanel={() => setRightPanelOpen(false)}
                  entries={room.entries}
                  outputMeta={room.outputMeta}
                  language={room.language}
                  runtimeState={runtime.runtimeState}
                  runtimeDetail={runtime.runtimeDetail}
                  lastDurationMs={room.lastDurationMs}
                  lastRunOk={room.lastRunOk}
                  roomId={room.roomId}
                  userName={localUser.name}
                  userColor={localUser.color}
                  peers={room.peers}
                  accessMode={room.accessMode}
                  timedMode={room.timedMode}
                  activitySignalsEnabled={room.activitySignalsEnabled}
                  activityEvents={room.activityEvents}
                  hostOnline={room.hostOnline}
                  timedRemainingMs={room.timedRemainingMs}
                  syncMode={room.syncMode}
                  signalingWsUrl={room.signalingWsUrl}
                  activeSyncTransport={room.activeSyncTransport}
                  manualP2pStatus={room.manualP2pStatus}
                  manualP2pOfferUrl={room.manualP2pOfferUrl}
                  manualP2pOfferCode={room.manualP2pOfferCode}
                  manualP2pAnswerCode={room.manualP2pAnswerCode}
                  manualP2pError={room.manualP2pError}
                  role={room.role}
                  pendingRequests={room.pendingRequests}
                  approvedMembers={room.approvedMembers}
                  pastSessions={room.pastSessions}
                  revisions={room.revisions}
                  currentCode={room.session?.getCode() ?? ''}
                  theme={settings.theme}
                  flutterRunVersion={flutterRunVersion}
                  onClear={runtime.handleClear}
                  onCopyOutput={runtime.handleCopyOutput}
                  onCopyRoomLink={room.handleCopyRoomLink}
                  onCopySnapshotLink={room.handleCopySnapshotLink}
                  onRenameUser={room.handleRenameUser}
                  onChangeUserColor={room.handleChangeUserColor}
                  onChangeAccessMode={room.handleChangeAccessMode}
                  onToggleTimedMode={room.handleToggleTimedMode}
                  onToggleActivitySignals={room.handleToggleActivitySignals}
                  onClearActivityEvents={room.handleClearActivityEvents}
                  onChangeSyncMode={room.handleChangeSyncMode}
                  onChangeSignalingWsUrl={room.handleChangeSignalingWsUrl}
                  onCreateManualP2pOffer={room.handleCreateManualP2pOffer}
                  onAcceptManualP2pOffer={room.handleAcceptManualP2pOffer}
                  onAcceptManualP2pAnswer={room.handleAcceptManualP2pAnswer}
                  onDisconnectManualP2p={room.handleDisconnectManualP2p}
                  onApproveRequest={room.handleApproveRequest}
                  onDenyRequest={room.handleDenyRequest}
                  onUpdateMemberRole={room.handleUpdateMemberRole}
                  onRevokeMember={room.handleRevokeMember}
                  onSwitchSession={room.handleSwitchSession}
                  onRenameSession={room.handleRenamePastSession}
                  onDeleteSession={room.handleDeletePastSession}
                  onClearAllLocalSessions={room.handleClearAllLocalSessions}
                  onSaveCheckpoint={room.handleSaveCheckpoint}
                  onRestoreRevision={room.handleRestoreRevision}
                  onApplyAiCode={room.handleApplyAiCode}
                />
              </Suspense>
            )}
          </main>
          </>
        )}

        <StatusBar
          vimMode={vimMode}
          syncState={room.syncState}
          syncMode={room.syncMode}
          activeSyncTransport={room.activeSyncTransport}
          manualP2pStatus={room.manualP2pStatus}
          peerCount={Math.max(1, room.peers.length)}
          language={room.language}
          runtimeState={runtime.runtimeState}
          cursor={cursor}
          settings={settings}
          statusMessage={statusMessage}
          onToggleRelativeNumbers={() =>
            setSettings((prev) => ({
              ...prev,
              relativeLineNumbers: !prev.relativeLineNumbers,
              lineNumbers: !prev.relativeLineNumbers ? true : prev.lineNumbers,
            }))
          }
          onToggleWrap={handleToggleWrap}
          onJumpToMyCursor={isLockedOut ? undefined : handleJumpToMyCursor}
        />
        {gistModalOpen && (
          <Suspense fallback={null}>
            <GistPublishModal
              open={gistModalOpen}
              onClose={() => setGistModalOpen(false)}
              language={room.language}
              currentCode={room.session?.getCode() ?? ''}
              role={room.role}
              linkedGist={room.linkedGist}
              onLoadGistUrl={room.handleLoadGistUrl}
              onSetLinkedGist={room.handleSetLinkedGist}
              buildGistShareUrl={room.buildGistShareUrl}
              onStatusMessage={showStatus}
            />
          </Suspense>
        )}
      </div>
    </TooltipProvider>
  );
}
