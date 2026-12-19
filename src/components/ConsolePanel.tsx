import {
  Check,
  Copy,
  History,
  Loader2,
  Lock,
  PanelRightClose,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { AiTab } from '@/components/AiTab';
import { FlutterPreviewPane } from '@/components/FlutterPreviewPane';
import { HistoryTab } from '@/components/HistoryTab';
import { OutputTab } from '@/components/OutputTab';
import { RoomAccessTab } from '@/components/RoomAccessTab';
import type { ActivitySignalEvent } from '@/lib/activitySignals';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { useI18n } from '@/hooks/useI18n';
import { LANGUAGE_META } from '@/lib/defaults';
import type {
  AccessMode,
  ActiveSyncTransport,
  ApprovedMember,
  ConsoleEntry,
  EditRevision,
  GuestRole,
  JoinRequest,
  Language,
  ManualP2pStatus,
  ParticipantRole,
  PeerUser,
  RightPanelTab,
  RuntimeState,
  SessionRecord,
  SharedOutputMeta,
  SyncTransportMode,
  ThemeMode,
} from '@/types';

interface ConsolePanelProps {
  activeTab: RightPanelTab;
  onTabChange: (tab: RightPanelTab) => void;
  onClosePanel?: () => void;
  entries: ConsoleEntry[];
  outputMeta: SharedOutputMeta;
  language: Language;
  runtimeState: RuntimeState;
  runtimeDetail: string;
  lastDurationMs: number | null;
  lastRunOk: boolean | null;
  roomId: string;
  userName: string;
  userColor: string;
  peers: PeerUser[];
  accessMode: AccessMode;
  timedMode: boolean;
  activitySignalsEnabled: boolean;
  activityEvents: ActivitySignalEvent[];
  hostOnline: boolean;
  timedRemainingMs: number | null;
  syncMode: SyncTransportMode;
  signalingWsUrl: string;
  activeSyncTransport: ActiveSyncTransport;
  manualP2pStatus: ManualP2pStatus;
  manualP2pOfferUrl: string | null;
  manualP2pOfferCode: string | null;
  manualP2pAnswerCode: string | null;
  manualP2pError: string | null;
  role: ParticipantRole;
  pendingRequests: JoinRequest[];
  approvedMembers: ApprovedMember[];
  pastSessions: SessionRecord[];
  revisions: EditRevision[];
  currentCode: string;
  theme?: ThemeMode;
  flutterRunVersion?: number;
  onClear: () => void;
  onCopyOutput: () => Promise<boolean>;
  onCopyRoomLink: () => Promise<boolean>;
  onCopySnapshotLink: () => Promise<boolean>;
  onRenameUser: (name: string) => void;
  onChangeUserColor: (color: string) => void;
  onChangeAccessMode: (mode: AccessMode) => void;
  onToggleTimedMode: (enabled: boolean) => void;
  onToggleActivitySignals: (enabled: boolean) => void;
  onClearActivityEvents: () => void;
  onChangeSyncMode: (mode: SyncTransportMode) => void;
  onChangeSignalingWsUrl: (url: string) => void;
  onCreateManualP2pOffer: () => Promise<void>;
  onAcceptManualP2pOffer: (rawOffer: string) => Promise<void>;
  onAcceptManualP2pAnswer: (rawAnswer: string) => Promise<void>;
  onDisconnectManualP2p: () => void;
  onApproveRequest: (guestId: string, role: GuestRole) => void;
  onDenyRequest: (guestId: string) => void;
  onUpdateMemberRole: (guestId: string, role: GuestRole) => void;
  onRevokeMember: (guestId: string) => void;
  onSwitchSession: (session: SessionRecord) => void;
  onRenameSession: (roomId: string, title: string) => Promise<void>;
  onDeleteSession: (roomId: string) => Promise<void>;
  onClearAllLocalSessions: () => Promise<void>;
  onSaveCheckpoint: (note?: string) => Promise<void>;
  onRestoreRevision: (rev: EditRevision) => Promise<void>;
  onApplyAiCode: (code: string, language?: Language) => Promise<void>;
}

export function ConsolePanel({
  activeTab,
  onTabChange,
  onClosePanel,
  entries,
  outputMeta,
  language,
  runtimeState,
  runtimeDetail,
  lastDurationMs,
  lastRunOk,
  roomId,
  userName,
  userColor,
  peers,
  accessMode,
  timedMode,
  activitySignalsEnabled,
  activityEvents,
  hostOnline,
  timedRemainingMs,
  syncMode,
  signalingWsUrl,
  activeSyncTransport,
  manualP2pStatus,
  manualP2pOfferUrl,
  manualP2pOfferCode,
  manualP2pAnswerCode,
  manualP2pError,
  role,
  pendingRequests,
  approvedMembers,
  pastSessions,
  revisions,
  currentCode,
  theme = 'dark',
  flutterRunVersion = 0,
  onClear,
  onCopyOutput,
  onCopyRoomLink,
  onCopySnapshotLink,
  onRenameUser,
  onChangeUserColor,
  onChangeAccessMode,
  onToggleTimedMode,
  onToggleActivitySignals,
  onClearActivityEvents,
  onChangeSyncMode,
  onChangeSignalingWsUrl,
  onCreateManualP2pOffer,
  onAcceptManualP2pOffer,
  onAcceptManualP2pAnswer,
  onDisconnectManualP2p,
  onApproveRequest,
  onDenyRequest,
  onUpdateMemberRole,
  onRevokeMember,
  onSwitchSession,
  onRenameSession,
  onDeleteSession,
  onClearAllLocalSessions,
  onSaveCheckpoint,
  onRestoreRevision,
  onApplyAiCode,
}: ConsolePanelProps) {
  const { t } = useI18n();
  const { copied, trigger: handleCopy } = useCopyFeedback(onCopyOutput);

  return (
    <section className="workspace-side-pane" aria-label="Output, edit history, and room access">
      <Tabs
        value={activeTab}
        onValueChange={(v) => onTabChange(v as RightPanelTab)}
        className="flex flex-1 min-h-0 flex-col"
      >
        {/* 40px Primer UnderlineNav bar (desktop & tablet; mobile uses the top Code/Output/History/Access switcher) */}
        <div className="hidden sm:flex h-[40px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-2.5 overflow-hidden">
          <div className="min-w-0 flex-1 overflow-x-auto no-scrollbar">
            <TabsList aria-label="Side panel views">
              <TabsTrigger value="output">
                <Terminal className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t('tabs.output')}</span>
                {entries.length > 0 && (
                  <Badge variant="counter" className="tabular-nums">
                    {entries.length}
                  </Badge>
                )}
              </TabsTrigger>

              <TabsTrigger value="ai">
                <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t('tabs.ai')}</span>
              </TabsTrigger>

              <TabsTrigger value="history">
                <History className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t('tabs.history')}</span>
                {revisions.length > 0 && (
                  <Badge variant="counter" className="tabular-nums">
                    {revisions.length}
                  </Badge>
                )}
              </TabsTrigger>

              <TabsTrigger value="info">
                {accessMode === 'approval' ? (
                  <Lock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span className="hidden @[500px]:inline">{t('tabs.roomAccess')}</span>
                <span className="@[500px]:hidden">{t('tabs.access')}</span>
                {pendingRequests.length > 0 && (
                  <Badge variant="attention" className="tabular-nums">
                    {pendingRequests.length}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeTab === 'output' && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => void handleCopy()}
                      aria-label="Copy console output"
                      aria-disabled={entries.length === 0 ? 'true' : undefined}
                    >
                      {copied ? (
                        <Check
                          className="h-3.5 w-3.5 text-[var(--success-fg)]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t('tabs.copyOutput')}</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={onClear}
                      aria-label={t('tabs.clearOutput')}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t('tabs.clearOutput')}</TooltipContent>
                </Tooltip>
              </>
            )}

            {onClosePanel && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={onClosePanel}
                    aria-label="Hide side panel"
                    className="text-[var(--fg-muted)] hover:text-[var(--fg-default)]"
                  >
                    <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Hide side panel</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>

        <TabsContent value="output" className="flex flex-col min-h-0">
          {/* Wrap-safe Output telemetry & locality bar (never overflows narrow panes or mobile) */}
          <div className="flex flex-wrap shrink-0 items-center justify-between gap-1.5 border-b border-[var(--border-muted)] bg-[var(--bg-canvas-default)] px-3 py-1.5">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge
                    variant={
                      LANGUAGE_META[language].locality === 'external' ? 'attention' : 'default'
                    }
                    className="font-mono cursor-default"
                  >
                    {LANGUAGE_META[language].localityLabel}
                  </Badge>
                </TooltipTrigger>
                <TooltipContent className="max-w-[280px] leading-snug">
                  <strong className="font-semibold">{LANGUAGE_META[language].runtimeLabel}</strong>
                  {' — '}
                  {LANGUAGE_META[language].privacySummary}
                </TooltipContent>
              </Tooltip>

              {outputMeta.runnerName && outputMeta.status !== 'idle' && (
                <Badge variant="default" className="inline-flex gap-1.5 max-w-[140px]">
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: outputMeta.runnerColor ?? 'var(--accent-fg)' }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{outputMeta.runnerName}</span>
                </Badge>
              )}

              {(runtimeState === 'running' ||
                runtimeState === 'loading' ||
                outputMeta.status === 'running') && (
                <Badge variant="accent" className="font-mono tabular-nums">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>
                    {runtimeState === 'running' || runtimeState === 'loading'
                      ? runtimeDetail || 'Running'
                      : `${outputMeta.runnerName ?? 'Peer'} running`}
                  </span>
                </Badge>
              )}

              {runtimeState !== 'running' &&
                runtimeState !== 'loading' &&
                outputMeta.status !== 'running' &&
                lastDurationMs !== null && (
                  <Badge
                    variant={lastRunOk ? 'success' : 'danger'}
                    className="font-mono tabular-nums"
                  >
                    {lastRunOk ? 'OK' : 'ERR'} · {lastDurationMs}ms
                  </Badge>
                )}
            </div>

            {/* Mobile-only Output actions (desktop shows these in the 40px header) */}
            <div className="flex sm:hidden items-center gap-1 shrink-0">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void handleCopy()}
                aria-label="Copy console output"
                aria-disabled={entries.length === 0 ? 'true' : undefined}
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[var(--success-fg)]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClear}
                aria-label="Clear console output"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>

          {language === 'flutter' ? (
            <FlutterPreviewPane
              code={currentCode}
              theme={theme}
              runVersion={flutterRunVersion}
            />
          ) : (
            <OutputTab entries={entries} language={language} />
          )}
        </TabsContent>

        <TabsContent
          value="ai"
          forceMount
          className="flex flex-col min-h-0 data-[state=inactive]:hidden"
        >
          <AiTab
            roomId={roomId}
            language={language}
            currentCode={currentCode}
            entries={entries}
            readOnly={role === 'viewer'}
            onApplyCode={onApplyAiCode}
          />
        </TabsContent>

        <TabsContent value="history" className="flex flex-col min-h-0">
          <HistoryTab
            revisions={revisions}
            currentCode={currentCode}
            readOnly={role === 'viewer'}
            role={role}
            activitySignalsEnabled={activitySignalsEnabled}
            activityEvents={activityEvents}
            onClearActivityEvents={onClearActivityEvents}
            onSaveCheckpoint={onSaveCheckpoint}
            onRestoreRevision={onRestoreRevision}
          />
        </TabsContent>

        <TabsContent value="info" className="flex flex-col min-h-0">
          <RoomAccessTab
            roomId={roomId}
            userName={userName}
            userColor={userColor}
            peers={peers}
            accessMode={accessMode}
            timedMode={timedMode}
            activitySignalsEnabled={activitySignalsEnabled}
            hostOnline={hostOnline}
            timedRemainingMs={timedRemainingMs}
            syncMode={syncMode}
            signalingWsUrl={signalingWsUrl}
            activeSyncTransport={activeSyncTransport}
            manualP2pStatus={manualP2pStatus}
            manualP2pOfferUrl={manualP2pOfferUrl}
            manualP2pOfferCode={manualP2pOfferCode}
            manualP2pAnswerCode={manualP2pAnswerCode}
            manualP2pError={manualP2pError}
            role={role}
            pendingRequests={pendingRequests}
            approvedMembers={approvedMembers}
            pastSessions={pastSessions}
            onCopyRoomLink={onCopyRoomLink}
            onCopySnapshotLink={onCopySnapshotLink}
            onRenameUser={onRenameUser}
            onChangeUserColor={onChangeUserColor}
            onChangeAccessMode={onChangeAccessMode}
            onToggleTimedMode={onToggleTimedMode}
            onToggleActivitySignals={onToggleActivitySignals}
            onChangeSyncMode={onChangeSyncMode}
            onChangeSignalingWsUrl={onChangeSignalingWsUrl}
            onCreateManualP2pOffer={onCreateManualP2pOffer}
            onAcceptManualP2pOffer={onAcceptManualP2pOffer}
            onAcceptManualP2pAnswer={onAcceptManualP2pAnswer}
            onDisconnectManualP2p={onDisconnectManualP2p}
            onApproveRequest={onApproveRequest}
            onDenyRequest={onDenyRequest}
            onUpdateMemberRole={onUpdateMemberRole}
            onRevokeMember={onRevokeMember}
            onSwitchSession={onSwitchSession}
            onRenameSession={onRenameSession}
            onDeleteSession={onDeleteSession}
            onClearAllLocalSessions={onClearAllLocalSessions}
          />
        </TabsContent>
      </Tabs>
    </section>
  );
}
