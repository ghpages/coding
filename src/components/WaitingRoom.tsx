import { useState } from 'react';
import { Clock, KeyRound, Loader2, Lock, Plus, RefreshCw, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AccessGateState } from '@/types';

interface WaitingRoomProps {
  roomId: string;
  gateState: Exclude<AccessGateState, 'granted'>;
  userName: string;
  sasCode: string | null;
  hasPinnedHost?: boolean;
  onRequestAccess: (displayName: string) => void;
  onCreateNewRoom: () => void;
}

export function WaitingRoom({
  roomId,
  gateState,
  userName,
  sasCode,
  hasPinnedHost = true,
  onRequestAccess,
  onCreateNewRoom,
}: WaitingRoomProps) {
  const [nameDraft, setNameDraft] = useState(userName);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameDraft.trim().slice(0, 24) || userName;
    onRequestAccess(clean);
  };

  const isWaiting = gateState === 'waiting';
  const isDenied = gateState === 'denied';
  const isRevoked = gateState === 'revoked';
  const isMissingKey = gateState === 'missing-key';
  const isClosed = gateState === 'closed';
  const isExpired = gateState === 'expired';

  return (
    <main className="flex flex-1 min-h-0 items-center justify-center bg-[var(--bg-canvas-default)] p-6">
      <div className="w-full max-w-[440px] rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] overflow-hidden">
        {/* Primer Box Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-4 py-3">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--fg-default)]">
            {isDenied || isRevoked || isClosed ? (
              <ShieldX className="h-4 w-4 text-[var(--danger-fg)]" aria-hidden="true" />
            ) : isExpired ? (
              <Clock className="h-4 w-4 text-[var(--attention-fg)]" aria-hidden="true" />
            ) : isMissingKey ? (
              <KeyRound className="h-4 w-4 text-[var(--attention-fg)]" aria-hidden="true" />
            ) : (
              <Lock className="h-4 w-4 text-[var(--accent-fg)]" aria-hidden="true" />
            )}
            <span>
              {isClosed
                ? 'Session deleted by host'
                : isExpired
                  ? 'Timed session expired'
                  : isDenied
                    ? 'Access denied'
                    : isRevoked
                      ? 'Access revoked'
                      : isMissingKey
                        ? 'Encrypted room'
                        : 'Waiting for host approval'}
            </span>
          </div>
          <span className="font-mono text-[11.5px] text-[var(--fg-muted)] truncate max-w-[160px]">
            {roomId}
          </span>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4">
          {isWaiting && (
            <div className="space-y-2.5">
              <div className="flex items-start gap-2.5 rounded-[6px] border border-[var(--accent-muted)] bg-[var(--accent-subtle)] px-3 py-2.5 text-[12.5px] text-[var(--fg-default)]">
                <Loader2
                  className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[var(--accent-fg)]"
                  aria-hidden="true"
                />
                <p className="m-0 leading-relaxed">
                  Your access request has been sent. Once the host approves, the room encryption key
                  is transferred via signed ECDH P-256 + HKDF and the editor unlocks automatically.
                </p>
              </div>

              {sasCode ? (
                <div className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2 text-[12px]">
                  <span className="inline-flex items-center gap-1.5 text-[var(--fg-muted)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--success-fg)]" aria-hidden="true" />
                    <span>Verification code (match with host)</span>
                  </span>
                  <code className="font-mono text-[13px] font-semibold tracking-[0.08em] text-[var(--fg-default)] tabular-nums">
                    {sasCode}
                  </code>
                </div>
              ) : (
                !hasPinnedHost && (
                  <div className="flex items-start gap-2 rounded-[6px] border border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-3 py-2 text-[11.5px] text-[var(--fg-default)]">
                    <ShieldAlert
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--attention-fg)]"
                      aria-hidden="true"
                    />
                    <p className="m-0 leading-relaxed">
                      Host fingerprint (<code className="font-mono">#h=</code>) is missing from
                      this link, so the SAS code cannot be pre-verified. For full MITM protection,
                      ask the host for the complete invite link.
                    </p>
                  </div>
                )
              )}
            </div>
          )}

          {isDenied && (
            <div className="flex items-start gap-2.5 rounded-[6px] border border-[var(--danger-muted)] bg-[var(--danger-subtle)] px-3 py-2.5 text-[12.5px] text-[var(--danger-fg)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="m-0 leading-relaxed">
                The room host declined your request. You can request access again or start your own
                private room.
              </p>
            </div>
          )}

          {isRevoked && (
            <div className="flex items-start gap-2.5 rounded-[6px] border border-[var(--danger-muted)] bg-[var(--danger-subtle)] px-3 py-2.5 text-[12.5px] text-[var(--danger-fg)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="m-0 leading-relaxed">
                Your access to this room was revoked, the encryption key was rotated, and local room
                data was cleared from this browser.
              </p>
            </div>
          )}

          {isMissingKey && (
            <div className="flex items-start gap-2.5 rounded-[6px] border border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-3 py-2.5 text-[12.5px] text-[var(--attention-fg)]">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="m-0 leading-relaxed">
                This URL does not include an encryption key (<code className="font-mono">#k=...</code>
                ) or host approval signature (<code className="font-mono">#h=...</code>). Ask the
                host for the full invite link, or request host approval below.
              </p>
            </div>
          )}

          {isClosed && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-[6px] border border-[var(--danger-muted)] bg-[var(--danger-subtle)] px-3 py-2.5 text-[12.5px] text-[var(--danger-fg)]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p className="m-0 leading-relaxed">
                  The room host deleted this session. Your editor buffer, local edit history, AI
                  chat history, and room keys for this session have been reset.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="accent" onClick={onCreateNewRoom}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Start a New Room</span>
                </Button>
              </div>
            </div>
          )}

          {isExpired && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-[6px] border border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-3 py-2.5 text-[12.5px] text-[var(--fg-default)]">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--attention-fg)]" aria-hidden="true" />
                <p className="m-0 leading-relaxed">
                  This room was in <strong>Timed Mode (4h)</strong> and the host has been offline
                  for over 4 hours. Your local editor cache, edit history, AI chat history, and room
                  keys have been automatically deleted.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="accent" onClick={onCreateNewRoom}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Start a New Room</span>
                </Button>
              </div>
            </div>
          )}

          {!isClosed && !isExpired && (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="waiting-room-name"
                  className="block text-[12px] font-medium text-[var(--fg-muted)]"
                >
                  Display name shown to the host
                </label>
                <Input
                  id="waiting-room-name"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  maxLength={24}
                  placeholder="Your name"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button type="submit" variant="accent">
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isWaiting ? 'Update Name & Re-send' : 'Request Host Approval'}</span>
                </Button>
                <Button type="button" variant="default" onClick={onCreateNewRoom}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Create New Room</span>
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
