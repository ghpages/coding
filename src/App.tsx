import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { ApprovalActions } from '@/components/ApprovalActions';
import { CodeEditor } from '@/components/CodeEditor';
import { ConsolePanel } from '@/components/ConsolePanel';
import { HeaderToolbar } from '@/components/HeaderToolbar';
import { StatusBar } from '@/components/StatusBar';
import { WaitingRoom } from '@/components/WaitingRoom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useRoomSession } from '@/hooks/useRoomSession';
import { useRuntimeExecution } from '@/hooks/useRuntimeExecution';
import { useSplitPane } from '@/hooks/useSplitPane';
import {
  LANGUAGE_META,
  loadOrCreateLocalUser,
  loadSavedSettings,
  saveSettings,
} from '@/lib/defaults';
import { registerVimCommands } from '@/lib/vimCommands';
import type { CursorPosition, EditorSettings, RightPanelTab, VimMode } from '@/types';

export function App() {
  const [localUser, setLocalUser] = useState(() => loadOrCreateLocalUser());
  const [settings, setSettings] = useState<EditorSettings>(() => loadSavedSettings());
  const [vimMode, setVimMode] = useState<VimMode>(() =>
    loadSavedSettings().vimEnabled ? 'NORMAL' : 'OFF',
  );
  const [cursor, setCursor] = useState<CursorPosition>({ line: 1, col: 1 });
  const [statusMessage, setStatusMessage] = useState('');
  const [activeRightTab, setActiveRightTab] = useState<RightPanelTab>('output');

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

  const room = useRoomSession({
    localUser,
    setLocalUser,
    showStatus,
  });

  const isLockedOut = room.gateState !== 'granted';

  const runtime = useRuntimeExecution({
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

  const handleChangeLanguage = useCallback(
    (nextLang: Parameters<typeof room.handleChangeLanguage>[0]) => {
      room.handleChangeLanguage(nextLang);
      runtime.setRuntimeState('idle');
      runtime.setRuntimeDetail('');
    },
    [room, runtime],
  );

  useEffect(() => {
    return registerVimCommands({
      onRun: runtime.handleRun,
      onClear: runtime.handleClear,
      onChangeLanguage: handleChangeLanguage,
      onShareSnapshot: () => {
        void room.handleCopySnapshotLink();
      },
      onOpenHelp: () => setActiveRightTab('info'),
      onUpdateSettings: setSettings,
      onStatusMessage: showStatus,
    });
  }, [
    handleChangeLanguage,
    room.handleCopySnapshotLink,
    runtime.handleClear,
    runtime.handleRun,
    showStatus,
  ]);

  const { workspaceRef, splitPercent, isStacked, startResize, handleDividerKeyDown } =
    useSplitPane(58);

  const leadRequest = room.pendingRequests[0];

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-[100dvh] flex-col overflow-hidden bg-[var(--bg-canvas-default)] text-[var(--fg-default)]">
        <HeaderToolbar
          roomId={room.roomId}
          peers={room.peers}
          syncState={room.syncState}
          language={room.language}
          runtimeState={runtime.runtimeState}
          settings={settings}
          userName={localUser.name}
          accessMode={room.accessMode}
          role={room.role}
          pendingCount={room.pendingRequests.length}
          isLockedOut={isLockedOut}
          activeRightTab={activeRightTab}
          onChangeLanguage={handleChangeLanguage}
          onRun={runtime.handleRun}
          onStop={runtime.handleStop}
          onCopyRoomLink={room.handleCopyRoomLink}
          onCopySnapshotLink={room.handleCopySnapshotLink}
          onNewRoom={room.handleNewRoom}
          onRenameUser={room.handleRenameUser}
          onToggleVim={() =>
            setSettings((prev) => ({ ...prev, vimEnabled: !prev.vimEnabled }))
          }
          onToggleTheme={() =>
            setSettings((prev) => ({
              ...prev,
              theme: prev.theme === 'dark' ? 'light' : 'dark',
            }))
          }
          onToggleInfoTab={() =>
            setActiveRightTab((prev) => (prev === 'info' ? 'output' : 'info'))
          }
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
                <strong>{leadRequest.name}</strong> is requesting access
                {room.pendingRequests.length > 1 && (
                  <span className="tabular-nums">
                    {' '}
                    (+{room.pendingRequests.length - 1} more)
                  </span>
                )}
                .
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
                Send &amp; Run
              </Button>
              <Button variant="ghost" size="sm" onClick={runtime.cancelExternalRun}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {room.snapshotBanner && !isLockedOut && (
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--accent-muted)] bg-[var(--accent-subtle)] px-3 py-2 text-[12.5px] text-[var(--fg-default)]"
            role="note"
          >
            <span>
              Loaded from shared snapshot. Edits stay in a fresh encrypted live room you can share
              anytime.
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button variant="default" size="sm" onClick={() => void room.handleCopyRoomLink()}>
                Switch URL to Live Room
              </Button>
              <Button variant="ghost" size="sm" onClick={() => room.setSnapshotBanner(false)}>
                Dismiss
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
            onRequestAccess={room.handleGuestRequestAccess}
            onCreateNewRoom={room.handleNewRoom}
          />
        ) : (
          <main
            className="workspace-split"
            ref={workspaceRef}
            style={{ '--editor-basis': `${splitPercent}%` } as React.CSSProperties}
          >
            <section className="workspace-editor-pane" aria-label="Code editor pane">
              {room.session && (
                <CodeEditor
                  session={room.session}
                  language={room.language}
                  settings={settings}
                  drawings={room.drawings}
                  userName={localUser.name}
                  userColor={localUser.color}
                  readOnly={room.role === 'viewer'}
                  onRun={runtime.handleRun}
                  onClear={runtime.handleClear}
                  onCopyCode={room.handleCopyCode}
                  onVimModeChange={setVimMode}
                  onCursorChange={setCursor}
                />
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

            <ConsolePanel
              activeTab={activeRightTab}
              onTabChange={setActiveRightTab}
              entries={room.entries}
              outputMeta={room.outputMeta}
              language={room.language}
              runtimeState={runtime.runtimeState}
              runtimeDetail={runtime.runtimeDetail}
              lastDurationMs={room.lastDurationMs}
              lastRunOk={room.lastRunOk}
              roomId={room.roomId}
              userName={localUser.name}
              peers={room.peers}
              accessMode={room.accessMode}
              role={room.role}
              pendingRequests={room.pendingRequests}
              approvedMembers={room.approvedMembers}
              pastSessions={room.pastSessions}
              revisions={room.revisions}
              currentCode={room.session?.getCode() ?? ''}
              onClear={runtime.handleClear}
              onCopyOutput={runtime.handleCopyOutput}
              onCopyRoomLink={room.handleCopyRoomLink}
              onCopySnapshotLink={room.handleCopySnapshotLink}
              onRenameUser={room.handleRenameUser}
              onChangeAccessMode={room.handleChangeAccessMode}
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
            />
          </main>
        )}

        <StatusBar
          vimMode={vimMode}
          syncState={room.syncState}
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
          onToggleWrap={() =>
            setSettings((prev) => ({ ...prev, lineWrap: !prev.lineWrap }))
          }
        />
      </div>
    </TooltipProvider>
  );
}
