import { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Clock,
  Copy,
  Eye,
  FolderClock,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Network,
  Pencil,
  Radio,
  ShieldCheck,
  Trash2,
  Unplug,
  Wifi,
} from 'lucide-react';
import { ApprovalActions } from '@/components/ApprovalActions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/hooks/useI18n';
import { copyText } from '@/lib/clipboard';
import { LANGUAGE_META, PEER_COLORS } from '@/lib/defaults';
import { resolveAppAssetUrl } from '@/lib/snapshot';
import { formatTimedRemaining } from '@/lib/timedMode';
import type {
  AccessMode,
  ActiveSyncTransport,
  ApprovedMember,
  GuestRole,
  JoinRequest,
  ManualP2pStatus,
  ParticipantRole,
  PeerUser,
  SessionRecord,
  SyncTransportMode,
} from '@/types';

const VIM_EX_COMMANDS: Array<{ cmd: string; desc: string }> = [
  { cmd: 'u  /  Ctrl+r', desc: 'Undo / redo via Y.UndoManager (supports counts like 3u, :u, :redo)' },
  { cmd: ':w  /  :run', desc: 'Execute current buffer in browser runtime' },
  { cmd: ':clear', desc: 'Clear console output' },
  { cmd: ':lang js|ts|py|kt|dart', desc: 'Switch runtime (synced across room peers)' },
  { cmd: ':set rnu  /  :set nornu', desc: 'Toggle relative line numbers (:set rnu!)' },
  { cmd: ':set nu  /  :set nonu', desc: 'Show or hide line numbers' },
  { cmd: ':set wrap  /  :set nowrap', desc: 'Toggle soft line wrapping' },
  { cmd: ':set ts=4', desc: 'Set indentation tab width (1–8 spaces)' },
  { cmd: ':set vim  /  :set novim', desc: 'Enable or disable Vim keybindings' },
  { cmd: ':set bg=light|dark', desc: 'Switch between Primer Light and Dark' },
  { cmd: ':share', desc: 'Copy compressed offline snapshot URL' },
  { cmd: ':help', desc: 'Open this Room & Access tab' },
];

interface RoomAccessTabProps {
  roomId: string;
  userName: string;
  userColor: string;
  peers: PeerUser[];
  accessMode: AccessMode;
  timedMode: boolean;
  activitySignalsEnabled: boolean;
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
  onCopyRoomLink: () => Promise<boolean>;
  onCopySnapshotLink: () => Promise<boolean>;
  onRenameUser: (name: string) => void;
  onChangeUserColor: (color: string) => void;
  onChangeAccessMode: (mode: AccessMode) => void;
  onToggleTimedMode: (enabled: boolean) => void;
  onToggleActivitySignals: (enabled: boolean) => void;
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
}

function formatSessionAge(ts: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ts).toLocaleDateString();
}

export function RoomAccessTab({
  roomId,
  userName,
  userColor,
  peers,
  accessMode,
  timedMode,
  activitySignalsEnabled,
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
  onCopyRoomLink,
  onCopySnapshotLink,
  onRenameUser,
  onChangeUserColor,
  onChangeAccessMode,
  onToggleTimedMode,
  onToggleActivitySignals,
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
}: RoomAccessTabProps) {
  const { t } = useI18n();
  const [nameInput, setNameInput] = useState(userName);
  const [renamingRoomId, setRenamingRoomId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [showWorkerConfig, setShowWorkerConfig] = useState(false);
  const [workerUrlDraft, setWorkerUrlDraft] = useState(signalingWsUrl);
  const [showManualP2p, setShowManualP2p] = useState(false);
  const [remoteSignalInput, setRemoteSignalInput] = useState('');
  const [copiedManualField, setCopiedManualField] = useState<'url' | 'offer' | 'answer' | null>(null);

  useEffect(() => {
    if (manualP2pStatus !== 'idle') {
      setShowManualP2p(true);
    }
  }, [manualP2pStatus]);

  const copyManualText = async (field: 'url' | 'offer' | 'answer', text: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedManualField(field);
      window.setTimeout(() => setCopiedManualField(null), 1600);
    }
  };

  useEffect(() => {
    setNameInput(userName);
  }, [userName]);

  useEffect(() => {
    setWorkerUrlDraft(signalingWsUrl);
  }, [signalingWsUrl]);

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameInput.trim().slice(0, 24);
    if (clean && clean !== userName) {
      onRenameUser(clean);
    }
  };

  const commitSessionRename = async (targetRoomId: string) => {
    const clean = renameDraft.trim().slice(0, 48);
    setRenamingRoomId(null);
    if (clean) {
      await onRenameSession(targetRoomId, clean);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-auto p-4 space-y-5 text-[13px]">
      {/* Privacy & Access Control Box */}
      <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--success-fg)]" aria-hidden="true" />
            <h2 className="text-[12.5px] font-semibold text-[var(--fg-default)]">
              Privacy &amp; Access Control
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge variant="success">AES-256-GCM</Badge>
            <Badge
              variant={role === 'host' ? 'accent' : role === 'viewer' ? 'attention' : 'default'}
            >
              {role === 'host' ? 'Host' : role === 'viewer' ? 'View-only' : 'Editor'}
            </Badge>
          </div>
        </div>

        <div className="p-3 space-y-3 bg-[var(--bg-canvas-default)]">
          {role === 'host' ? (
            <div className="space-y-2">
              <p className="text-[12px] font-medium text-[var(--fg-muted)] m-0">
                Who can join this room
              </p>
              <div
                className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                role="radiogroup"
                aria-label="Room access mode"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={accessMode === 'approval'}
                  onClick={() => onChangeAccessMode('approval')}
                  className={`flex flex-col items-start gap-1 rounded-[6px] border p-2.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                    accessMode === 'approval'
                      ? 'border-[var(--accent-emphasis)] bg-[var(--accent-subtle)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] hover:border-[var(--fg-subtle)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--fg-default)]">
                    <Lock className="h-3.5 w-3.5 text-[var(--attention-fg)]" aria-hidden="true" />
                    <span>Host Approval</span>
                  </span>
                  <span className="text-[11px] text-[var(--fg-muted)] leading-snug">
                    Waiting room (<code className="font-mono">#h=...</code>). Approve each guest.
                  </span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={accessMode === 'e2ee-view'}
                  onClick={() => onChangeAccessMode('e2ee-view')}
                  className={`flex flex-col items-start gap-1 rounded-[6px] border p-2.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                    accessMode === 'e2ee-view'
                      ? 'border-[var(--accent-emphasis)] bg-[var(--accent-subtle)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] hover:border-[var(--fg-subtle)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--fg-default)]">
                    <Eye className="h-3.5 w-3.5 text-[var(--success-fg)]" aria-hidden="true" />
                    <span>Anyone · View</span>
                  </span>
                  <span className="text-[11px] text-[var(--fg-muted)] leading-snug">
                    Anyone with the room link can view live (read-only).
                  </span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={accessMode === 'e2ee-link'}
                  onClick={() => onChangeAccessMode('e2ee-link')}
                  className={`flex flex-col items-start gap-1 rounded-[6px] border p-2.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                    accessMode === 'e2ee-link'
                      ? 'border-[var(--accent-emphasis)] bg-[var(--accent-subtle)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] hover:border-[var(--fg-subtle)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--fg-default)]">
                    <KeyRound className="h-3.5 w-3.5 text-[var(--accent-fg)]" aria-hidden="true" />
                    <span>Anyone · Edit</span>
                  </span>
                  <span className="text-[11px] text-[var(--fg-muted)] leading-snug">
                    Anyone with the room link can edit without approval.
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[12px] leading-relaxed text-[var(--fg-muted)] m-0">
              All edits, cursors, and shared outputs are end-to-end encrypted with AES-256-GCM
              before leaving your browser.
            </p>
          )}

          {/* Timed Mode (4-hour audience auto-delete when Host is offline) */}
          <div className="flex items-start justify-between gap-3 pt-2 border-t border-[var(--border-muted)]">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5">
                <Clock
                  className={`h-3.5 w-3.5 shrink-0 ${
                    timedMode ? 'text-[var(--attention-fg)]' : 'text-[var(--fg-muted)]'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-[12px] font-semibold text-[var(--fg-default)]">
                  Timed Mode (4h)
                </span>
                {timedMode && (
                  <Badge
                    variant={role === 'host' || hostOnline ? 'success' : 'attention'}
                    className="font-mono text-[10.5px] tabular-nums"
                  >
                    {role === 'host'
                      ? 'Active'
                      : hostOnline
                        ? 'Host online'
                        : timedRemainingMs !== null
                          ? `${formatTimedRemaining(timedRemainingMs)} left`
                          : '4h limit'}
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-[var(--fg-muted)] leading-snug m-0">
                {role === 'host'
                  ? 'Audience local copies auto-delete 4 hours after you go offline (kept alive while you stay online and have not deleted the room).'
                  : timedMode
                    ? hostOnline
                      ? 'Host is online — your local copy stays available and resets the 4h timer while the host remains connected.'
                      : 'Host is offline — your local copy, history & keys will auto-delete once 4 hours pass unless the host returns.'
                    : 'Standard local retention. The host has not enabled 4-hour Timed Mode.'}
              </p>
            </div>
            {role === 'host' && (
              <Button
                type="button"
                variant={timedMode ? 'accent' : 'default'}
                size="sm"
                role="switch"
                aria-checked={timedMode}
                onClick={() => onToggleTimedMode(!timedMode)}
                className="shrink-0 h-[26px] px-2.5 text-[11.5px]"
              >
                {timedMode ? 'On · 4h' : 'Off'}
              </Button>
            )}
          </div>

          {/* Activity Signals (transparent paste / tab-switch / provenance logging for interviews) */}
          <div className="flex items-start justify-between gap-3 pt-2 border-t border-[var(--border-muted)]">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5">
                <Activity
                  className={`h-3.5 w-3.5 shrink-0 ${
                    activitySignalsEnabled ? 'text-[var(--accent-fg)]' : 'text-[var(--fg-muted)]'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-[12px] font-semibold text-[var(--fg-default)]">
                  {t('activity.title')}
                </span>
                {activitySignalsEnabled && (
                  <Badge variant="accent" className="font-mono text-[10.5px]">
                    On
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-[var(--fg-muted)] leading-snug m-0">
                {role === 'host'
                  ? t('activity.toggleDescHost')
                  : activitySignalsEnabled
                    ? t('activity.toggleDescPeerOn')
                    : t('activity.toggleDescPeerOff')}
              </p>
            </div>
            {role === 'host' && (
              <Button
                type="button"
                data-testid="toggle-activity-signals"
                variant={activitySignalsEnabled ? 'accent' : 'default'}
                size="sm"
                role="switch"
                aria-checked={activitySignalsEnabled}
                onClick={() => onToggleActivitySignals(!activitySignalsEnabled)}
                className="shrink-0 h-[26px] px-2.5 text-[11.5px]"
              >
                {activitySignalsEnabled ? 'On' : 'Off'}
              </Button>
            )}
          </div>

          {/* Sync Transport Mode (Default: MQTT Signaling -> WebRTC P2P with MQTT E2EE fallback) */}
          <div className="space-y-2 pt-2 border-t border-[var(--border-muted)]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-medium text-[var(--fg-muted)] m-0">
                Sync transport mode
              </p>
              <Badge
                variant={
                  (syncMode === 'p2p' || syncMode === 'nostr') && activeSyncTransport === 'mqtt'
                    ? 'attention'
                    : activeSyncTransport === 'p2p' || activeSyncTransport === 'p2p+mqtt'
                      ? 'done'
                      : 'default'
                }
                className="font-mono text-[10.5px]"
              >
                {syncMode === 'mqtt'
                  ? activeSyncTransport === 'p2p'
                    ? 'P2P · MQTT sig'
                    : activeSyncTransport === 'p2p+mqtt'
                      ? 'P2P + MQTT'
                      : 'MQTT · WSS'
                  : syncMode === 'nostr'
                    ? activeSyncTransport === 'mqtt'
                      ? 'MQTT fallback'
                      : activeSyncTransport === 'p2p+mqtt'
                        ? 'P2P + MQTT'
                        : 'P2P · Nostr sig'
                    : activeSyncTransport === 'mqtt'
                      ? 'MQTT fallback'
                      : activeSyncTransport === 'p2p+mqtt'
                        ? 'P2P + MQTT'
                        : 'P2P · Worker sig'}
              </Badge>
            </div>
            <div
              className="grid grid-cols-1 sm:grid-cols-3 gap-2"
              role="radiogroup"
              aria-label="WebRTC signaling transport option"
            >
              <button
                type="button"
                role="radio"
                aria-checked={syncMode === 'p2p'}
                onClick={() => onChangeSyncMode('p2p')}
                className={`flex flex-col items-start gap-1 rounded-[6px] border p-2.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                  syncMode === 'p2p'
                    ? 'border-[var(--accent-emphasis)] bg-[var(--accent-subtle)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] hover:border-[var(--fg-subtle)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--fg-default)]">
                  <Network className="h-3.5 w-3.5 text-[var(--done-fg)] shrink-0" aria-hidden="true" />
                  <span>CF Worker</span>
                </span>
                <span className="text-[11px] text-[var(--fg-muted)] leading-snug">
                  Dedicated Cloudflare Worker signaling → P2P WebRTC (auto MQTT fallback).
                </span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={syncMode === 'mqtt'}
                onClick={() => onChangeSyncMode('mqtt')}
                className={`flex flex-col items-start gap-1 rounded-[6px] border p-2.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                  syncMode === 'mqtt'
                    ? 'border-[var(--accent-emphasis)] bg-[var(--accent-subtle)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] hover:border-[var(--fg-subtle)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--fg-default)]">
                  <Wifi className="h-3.5 w-3.5 text-[var(--success-fg)] shrink-0" aria-hidden="true" />
                  <span>MQTT → P2P</span>
                </span>
                <span className="text-[11px] text-[var(--fg-muted)] leading-snug">
                  Zero-Worker. Public MQTT WSS signaling → P2P WebRTC (auto MQTT fallback).
                </span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={syncMode === 'nostr'}
                onClick={() => onChangeSyncMode('nostr')}
                className={`flex flex-col items-start gap-1 rounded-[6px] border p-2.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] ${
                  syncMode === 'nostr'
                    ? 'border-[var(--accent-emphasis)] bg-[var(--accent-subtle)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] hover:border-[var(--fg-subtle)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--fg-default)]">
                  <Globe className="h-3.5 w-3.5 text-[var(--accent-fg)] shrink-0" aria-hidden="true" />
                  <span>Nostr → P2P</span>
                </span>
                <span className="text-[11px] text-[var(--fg-muted)] leading-snug">
                  Zero-Worker. Curated decentralized Nostr relays → P2P WebRTC.
                </span>
              </button>
            </div>

            {syncMode === 'p2p' && (
              <div className="rounded-[6px] border border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)] px-2.5 py-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] text-[var(--fg-muted)] truncate">
                    Worker:{' '}
                    <code className="font-mono text-[11px] text-[var(--fg-default)]">
                      {signalingWsUrl}
                    </code>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-[22px] px-2 text-[11px] shrink-0"
                    onClick={() => setShowWorkerConfig((v) => !v)}
                  >
                    {showWorkerConfig ? 'Hide' : 'Custom URL'}
                  </Button>
                </div>
                {showWorkerConfig && (
                  <form
                    className="flex flex-wrap items-center gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      onChangeSignalingWsUrl(workerUrlDraft);
                    }}
                  >
                    <Input
                      value={workerUrlDraft}
                      onChange={(e) => setWorkerUrlDraft(e.target.value)}
                      placeholder="wss://coding-pages-signaling.example.workers.dev"
                      aria-label="Custom Cloudflare Worker signaling URL"
                      className="h-[28px] flex-1 min-w-[180px] font-mono text-[11.5px]"
                    />
                    <Button type="submit" variant="default" size="sm" className="h-[28px] text-[11.5px]">
                      Save
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-[28px] text-[11.5px]"
                      onClick={() => onChangeSignalingWsUrl('')}
                    >
                      Reset
                    </Button>
                  </form>
                )}
              </div>
            )}

            <p className="m-0 text-[11px] text-[var(--fg-muted)] leading-relaxed">
              All signaling options upgrade to direct E2EE WebRTC DataChannels. Document snapshots
              stay in the browser; MQTT RETAIN carries signed control commands (e.g. room deletion)
              only.
            </p>

            {/* 1-on-1 Direct P2P via Compressed URL Hash Fallback (zero relay) */}
            <div className="rounded-[6px] border border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)] p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Radio
                    className={`h-3.5 w-3.5 shrink-0 ${
                      manualP2pStatus === 'connected'
                        ? 'text-[var(--success-fg)]'
                        : 'text-[var(--fg-muted)]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-[12px] font-semibold text-[var(--fg-default)]">
                    1-on-1 Direct P2P Fallback (URL Hash)
                  </span>
                  {manualP2pStatus === 'connected' && (
                    <Badge variant="success" className="text-[10.5px]">
                      Connected
                    </Badge>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-[24px] px-2 text-[11.5px]"
                  onClick={() => setShowManualP2p((v) => !v)}
                >
                  {showManualP2p ? 'Hide' : 'Configure'}
                </Button>
              </div>

              {showManualP2p && (
                <div className="space-y-2.5 pt-1 border-t border-[var(--border-muted)] text-[12px]">
                  <p className="m-0 text-[11.5px] leading-relaxed text-[var(--fg-muted)]">
                    Zero-relay 1-on-1 WebRTC handshake via compressed{' '}
                    <code className="font-mono">#p2p=...</code> URL hash. Works even on offline LANs
                    when signaling Workers &amp; public MQTT brokers are unreachable.
                  </p>

                  {manualP2pStatus === 'connected' ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--success-muted)] bg-[var(--success-subtle)] px-2.5 py-2">
                      <span className="text-[12px] text-[var(--success-fg)] font-medium">
                        Direct WebRTC DataChannel active (E2EE, zero relay).
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-[24px] text-[11.5px]"
                        onClick={onDisconnectManualP2p}
                      >
                        <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Disconnect</span>
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {accessMode === 'approval' && role === 'host' && (
                        <p className="m-0 rounded-[5px] border border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-2 py-1.5 text-[11px] leading-snug text-[var(--fg-default)]">
                          Note: Creating a 1-on-1 Offer link embeds the room key for that direct
                          recipient (bypasses online Host Approval).
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {role !== 'viewer' && (accessMode !== 'approval' || role === 'host') ? (
                          <Button
                            variant="default"
                            size="sm"
                            disabled={
                              manualP2pStatus === 'creating-offer' ||
                              manualP2pStatus === 'creating-answer'
                            }
                            onClick={() => void onCreateManualP2pOffer()}
                          >
                            {manualP2pStatus === 'creating-offer' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>
                              {accessMode === 'e2ee-view'
                                ? 'Create View-only Offer'
                                : 'Create Offer Link'}
                            </span>
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[var(--fg-muted)]">
                            {role === 'viewer'
                              ? 'View-only members can accept an Offer but cannot mint new Offer links.'
                              : 'Only the Host can create Direct P2P Offer links in Host Approval mode.'}
                          </span>
                        )}
                        {(manualP2pOfferCode || manualP2pAnswerCode) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={onDisconnectManualP2p}
                          >
                            Reset
                          </Button>
                        )}
                      </div>

                      {manualP2pOfferUrl && manualP2pOfferCode && (
                        <div className="space-y-1.5 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] p-2">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-[11.5px] font-medium text-[var(--fg-default)]">
                              1. Share Offer with your peer:
                            </span>
                            <div className="flex items-center gap-1">
                              <Button
                                variant="accent"
                                size="sm"
                                className="h-[24px] px-2 text-[11px]"
                                onClick={() => void copyManualText('url', manualP2pOfferUrl)}
                              >
                                {copiedManualField === 'url' ? (
                                  <Check className="h-3 w-3" aria-hidden="true" />
                                ) : (
                                  <Copy className="h-3 w-3" aria-hidden="true" />
                                )}
                                <span>
                                  {copiedManualField === 'url' ? 'Copied URL' : 'Copy Offer URL'}
                                </span>
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-[24px] px-2 text-[11px]"
                                onClick={() => void copyManualText('offer', manualP2pOfferCode)}
                              >
                                {copiedManualField === 'offer' ? 'Copied' : 'Copy Code'}
                              </Button>
                            </div>
                          </div>
                          <div className="text-[11px] font-mono text-[var(--fg-muted)] truncate">
                            {manualP2pOfferUrl}
                          </div>
                        </div>
                      )}

                      {manualP2pAnswerCode && (
                        <div className="space-y-1.5 rounded-[6px] border border-[var(--accent-muted)] bg-[var(--accent-subtle)] p-2">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-[11.5px] font-medium text-[var(--fg-default)]">
                              Send this Answer Code back to the Host:
                            </span>
                            <Button
                              variant="accent"
                              size="sm"
                              className="h-[24px] px-2 text-[11px]"
                              onClick={() => void copyManualText('answer', manualP2pAnswerCode)}
                            >
                              {copiedManualField === 'answer' ? (
                                <Check className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3 w-3" aria-hidden="true" />
                              )}
                              <span>
                                {copiedManualField === 'answer' ? 'Copied' : 'Copy Answer Code'}
                              </span>
                            </Button>
                          </div>
                          <div className="text-[11px] font-mono text-[var(--fg-muted)] truncate">
                            {manualP2pAnswerCode}
                          </div>
                        </div>
                      )}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = remoteSignalInput.trim();
                          if (!trimmed) return;
                          if (manualP2pStatus === 'awaiting-answer') {
                            void onAcceptManualP2pAnswer(trimmed);
                          } else {
                            void onAcceptManualP2pOffer(trimmed);
                          }
                          setRemoteSignalInput('');
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <Input
                          value={remoteSignalInput}
                          onChange={(e) => setRemoteSignalInput(e.target.value)}
                          placeholder={
                            manualP2pStatus === 'awaiting-answer'
                              ? '2. Paste Peer Answer code…'
                              : 'Or paste Host Offer URL / code…'
                          }
                          aria-label={
                            manualP2pStatus === 'awaiting-answer'
                              ? 'Paste Peer Answer code'
                              : 'Paste Host Offer URL or code'
                          }
                          className="h-[28px] flex-1 font-mono text-[11.5px]"
                        />
                        <Button
                          type="submit"
                          variant="default"
                          size="sm"
                          disabled={!remoteSignalInput.trim()}
                          className="h-[28px]"
                        >
                          {manualP2pStatus === 'awaiting-answer' ? 'Connect' : 'Accept Offer'}
                        </Button>
                      </form>

                      {manualP2pError && (
                        <p className="m-0 text-[11.5px] text-[var(--danger-fg)]" role="alert">
                          {manualP2pError}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Pending Approval Requests (Host only) */}
          {role === 'host' && pendingRequests.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[var(--border-muted)]">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[var(--attention-fg)] tabular-nums">
                  Pending approval ({pendingRequests.length})
                </span>
              </div>
              <div className="space-y-2">
                {pendingRequests.map((req) => (
                  <div
                    key={req.guestId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-2.5 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: req.color }}
                        aria-hidden="true"
                      />
                      <span className="text-[12.5px] font-medium text-[var(--fg-default)] truncate">
                        {req.name}
                      </span>
                      <Badge variant="default" className="font-mono text-[11px] tabular-nums">
                        SAS {req.sasCode}
                      </Badge>
                    </div>
                    <ApprovalActions
                      guestId={req.guestId}
                      guestName={req.name}
                      compact
                      onApprove={onApproveRequest}
                      onDeny={onDenyRequest}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Approved Members (Host only) */}
          {role === 'host' && approvedMembers.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[var(--border-muted)]">
              <span className="text-[12px] font-semibold text-[var(--fg-muted)] tabular-nums">
                Approved guests ({approvedMembers.length})
              </span>
              <div className="divide-y divide-[var(--border-muted)] rounded-[6px] border border-[var(--border-default)]">
                {approvedMembers.map((member) => (
                  <div
                    key={member.guestId}
                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2"
                  >
                    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--fg-default)]">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: member.color }}
                        aria-hidden="true"
                      />
                      <span>{member.name}</span>
                      <Badge variant={member.role === 'viewer' ? 'attention' : 'default'}>
                        {member.role === 'viewer' ? 'View-only' : 'Editor'}
                      </Badge>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="default"
                        size="sm"
                        onClick={() =>
                          onUpdateMemberRole(
                            member.guestId,
                            member.role === 'editor' ? 'viewer' : 'editor',
                          )
                        }
                      >
                        {member.role === 'editor' ? (
                          <>
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            <span>Make View-only</span>
                          </>
                        ) : (
                          <>
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            <span>Make Editor</span>
                          </>
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onRevokeMember(member.guestId)}
                        className="text-[var(--danger-fg)] hover:text-[var(--danger-fg)]"
                      >
                        Revoke
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Saved Sessions (IndexedDB) Box */}
      <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2">
          <div className="flex items-center gap-2">
            <FolderClock className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
            <h2 className="text-[12.5px] font-semibold text-[var(--fg-default)]">
              Saved Sessions (IndexedDB)
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge variant="counter" className="tabular-nums">
              {pastSessions.length}
            </Badge>
            {pastSessions.length > 0 && !confirmClearAll && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmClearAll(true)}
                className="h-[22px] px-1.5 text-[11px] text-[var(--danger-fg)] hover:text-[var(--danger-fg)]"
              >
                Clear all
              </Button>
            )}
            {confirmClearAll && (
              <div className="flex items-center gap-1">
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    setConfirmClearAll(false);
                    void onClearAllLocalSessions();
                  }}
                  className="h-[22px] px-2 text-[11px]"
                >
                  Confirm wipe
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmClearAll(false)}
                  className="h-[22px] px-1.5 text-[11px]"
                >
                  Cancel
                </Button>
              </div>
            )}
          </div>
        </div>

        <div className="divide-y divide-[var(--border-muted)] bg-[var(--bg-canvas-default)]">
          {pastSessions.length === 0 ? (
            <div className="px-3 py-4 text-center text-[12px] text-[var(--fg-muted)]">
              Rooms you open or create are remembered automatically in this browser.
            </div>
          ) : (
            pastSessions.map((item) => {
              const isCurrent = item.roomId === roomId;
              const isRenaming = renamingRoomId === item.roomId;

              return (
                <div
                  key={item.roomId}
                  className={`flex items-center justify-between gap-2 px-3 py-2 ${
                    isCurrent ? 'bg-[var(--accent-subtle)]' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    {isRenaming ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void commitSessionRename(item.roomId);
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <Input
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => void commitSessionRename(item.roomId)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setRenamingRoomId(null);
                          }}
                          autoFocus
                          maxLength={48}
                          className="h-[24px] text-[12px]"
                        />
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSwitchSession(item)}
                        disabled={isCurrent}
                        className={`flex items-center gap-1.5 text-left w-full min-w-0 ${
                          isCurrent ? 'cursor-default' : 'cursor-pointer hover:underline'
                        }`}
                      >
                        <span className="font-mono text-[12px] font-semibold text-[var(--fg-default)] truncate">
                          {item.title}
                        </span>
                        <Badge variant="default" className="font-mono text-[11px] shrink-0">
                          {LANGUAGE_META[item.language].short}
                        </Badge>
                        {isCurrent && (
                          <Badge variant="accent" className="text-[11px] shrink-0">
                            Current
                          </Badge>
                        )}
                      </button>
                    )}

                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--fg-muted)] min-w-0">
                      <span className="font-mono truncate">
                        {item.preview || 'Empty buffer'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0 tabular-nums">
                        {formatSessionAge(item.updatedAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setRenamingRoomId(item.roomId);
                        setRenameDraft(item.title);
                      }}
                      aria-label={`Rename session ${item.title}`}
                      className="h-[24px] w-[24px]"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => void onDeleteSession(item.roomId)}
                      aria-label={`Delete session ${item.title}`}
                      className="h-[24px] w-[24px] text-[var(--danger-fg)] hover:text-[var(--danger-fg)]"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Room & Sharing Box */}
      <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2">
          <h2 className="text-[12.5px] font-semibold text-[var(--fg-default)]">
            Room &amp; Sharing
          </h2>
          <Badge variant="default" className="font-mono tabular-nums">
            {peers.length} online
          </Badge>
        </div>
        <div className="p-3 space-y-3 bg-[var(--bg-canvas-default)]">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="default" size="sm" onClick={() => void onCopyRoomLink()}>
              <Copy className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
              <span>
                {accessMode === 'approval'
                  ? `Copy Signed Invite (/${roomId})`
                  : accessMode === 'e2ee-view'
                    ? `Copy View-Only Link (/${roomId})`
                    : `Copy Editable Link (/${roomId})`}
              </span>
            </Button>
            <Button variant="default" size="sm" onClick={() => void onCopySnapshotLink()}>
              <Link2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
              <span>Copy Offline Snapshot (#s=...)</span>
            </Button>
          </div>

          <form onSubmit={handleRenameSubmit} className="space-y-2.5">
            <div className="flex items-center gap-2">
              <label
                htmlFor="peer-display-name"
                className="text-[12px] text-[var(--fg-muted)] whitespace-nowrap"
              >
                {t('profile.displayName')}
              </label>
              <Input
                id="peer-display-name"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                maxLength={24}
                className="max-w-[180px]"
              />
              <Button type="submit" variant="default" size="sm">
                {t('profile.save')}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] text-[var(--fg-muted)] whitespace-nowrap">
                {t('profile.color')}
              </span>
              <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t('profile.color')}>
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
                        selected ? 'ring-2 ring-[var(--fg-default)] ring-offset-2 ring-offset-[var(--bg-canvas-default)]' : ''
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 text-white drop-shadow-xs" aria-hidden="true" />}
                    </button>
                  );
                })}
                <label
                  title={t('profile.customColor')}
                  aria-label={t('profile.customColor')}
                  className={`relative inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border border-[var(--border-default)] cursor-pointer overflow-hidden transition-transform hover:scale-110 ${
                    !PEER_COLORS.some((c) => c.toLowerCase() === userColor.toLowerCase())
                      ? 'ring-2 ring-[var(--fg-default)] ring-offset-2 ring-offset-[var(--bg-canvas-default)]'
                      : ''
                  }`}
                  style={{
                    background: !PEER_COLORS.some((c) => c.toLowerCase() === userColor.toLowerCase())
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

          <p className="text-[12px] leading-relaxed text-[var(--fg-muted)] m-0">
            Live rooms encrypt Yjs CRDT updates with AES-256-GCM over opaque hashed MQTT topics;
            keys in <code className="font-mono">#k=</code> and host fingerprints in{' '}
            <code className="font-mono">#h=</code> never leave the browser over HTTP.
          </p>
        </div>
      </div>

      {/* Vim Ex Commands Box */}
      <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
        <div className="border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2">
          <h2 className="text-[12.5px] font-semibold text-[var(--fg-default)]">
            Vim Ex Commands
          </h2>
        </div>
        <div className="divide-y divide-[var(--border-muted)] bg-[var(--bg-canvas-default)]">
          {VIM_EX_COMMANDS.map((item) => (
            <div
              key={item.cmd}
              className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 px-3 py-2"
            >
              <code className="font-mono text-[12px] font-medium text-[var(--accent-fg)] whitespace-nowrap">
                {item.cmd}
              </code>
              <span className="text-[12px] text-[var(--fg-muted)] sm:text-right">
                {item.desc}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Global Shortcuts Box */}
      <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
        <div className="border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2">
          <h2 className="text-[12.5px] font-semibold text-[var(--fg-default)]">
            Global Shortcuts
          </h2>
        </div>
        <div className="divide-y divide-[var(--border-muted)] bg-[var(--bg-canvas-default)]">
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-[12.5px] text-[var(--fg-default)]">Run code</span>
            <span className="flex items-center gap-1">
              <kbd className="primer-kbd">Ctrl</kbd>
              <span className="text-[var(--fg-subtle)]">/</span>
              <kbd className="primer-kbd">⌘</kbd>
              <span className="text-[var(--fg-subtle)]">+</span>
              <kbd className="primer-kbd">Enter</kbd>
            </span>
          </div>
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-[12.5px] text-[var(--fg-default)]">Clear output</span>
            <span className="flex items-center gap-1">
              <kbd className="primer-kbd">Ctrl</kbd>
              <span className="text-[var(--fg-subtle)]">/</span>
              <kbd className="primer-kbd">⌘</kbd>
              <span className="text-[var(--fg-subtle)]">+</span>
              <kbd className="primer-kbd">K</kbd>
            </span>
          </div>
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-[12.5px] text-[var(--fg-default)]">Undo / Redo</span>
            <span className="flex items-center gap-1">
              <kbd className="primer-kbd">Ctrl</kbd>
              <span className="text-[var(--fg-subtle)]">/</span>
              <kbd className="primer-kbd">⌘</kbd>
              <span className="text-[var(--fg-subtle)]">+</span>
              <kbd className="primer-kbd">Z</kbd>
              <span className="text-[var(--fg-subtle)]">/</span>
              <kbd className="primer-kbd">⇧Z</kbd>
            </span>
          </div>
        </div>
      </div>

      {/* MCP Pages (WebMCP) Box */}
      <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2">
          <h2 className="text-[12.5px] font-semibold text-[var(--fg-default)]">
            MCP Pages (WebMCP)
          </h2>
          <a
            href={resolveAppAssetUrl('mcp.html')}
            className="text-[12px] font-medium text-[var(--accent-fg)] hover:underline"
          >
            MCP Page
          </a>
        </div>
        <div className="bg-[var(--bg-canvas-default)] p-3 space-y-2 text-[12px] text-[var(--fg-muted)]">
          <p className="m-0">
            Connect local AI assistants via <code>ai-proxy</code> (read-only tools; room keys are
            never exposed):
          </p>
          <code className="block overflow-x-auto rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-2.5 py-1.5 font-mono text-[11.5px] text-[var(--fg-default)]">
            npx ai-proxy add https://ghpages.github.io/coding/mcp.html
          </code>
        </div>
      </div>
    </div>
  );
}
