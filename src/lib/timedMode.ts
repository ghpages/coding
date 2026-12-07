/** Default audience retention window in Timed Mode: 4 hours after Host goes offline. */
export const TIMED_MODE_TTL_MS = 4 * 60 * 60 * 1000;

/**
 * Grace window on cold reopen of a previously expired timed room so the client can
 * connect to relays and verify whether the Host is currently online before purging.
 */
export const TIMED_MODE_RECHECK_GRACE_MS = 5_000;

export type TimedRetentionState =
  | 'inactive'
  | 'host'
  | 'host-online'
  | 'verifying-host'
  | 'counting-down'
  | 'expired';

export interface TimedRetentionInput {
  timedMode: boolean;
  isHost: boolean;
  hostOnline: boolean;
  lastHostSeenAt: number;
  now: number;
  ttlMs?: number;
  /** Optional timestamp until which a cold-reloaded room waits to verify if Host is online. */
  verifyHostUntil?: number | null;
}

export interface TimedRetentionResult {
  state: TimedRetentionState;
  expired: boolean;
  remainingMs: number;
  expiresAt: number;
}

/**
 * Evaluates whether an audience member's local copy of a Timed Mode room should be
 * retained, kept alive (Host online), verified, or automatically purged.
 *
 * Policy: Audience retains data for at most `ttlMs` (4 hours) since the Host was last
 * observed online. While the Host is actively online and has not deleted the room,
 * local retention never expires. Host copies are never auto-deleted by Timed Mode.
 */
export function evaluateTimedRetention(input: TimedRetentionInput): TimedRetentionResult {
  const ttlMs = input.ttlMs && input.ttlMs > 0 ? input.ttlMs : TIMED_MODE_TTL_MS;
  const expiresAt = input.lastHostSeenAt + ttlMs;

  if (!input.timedMode) {
    return { state: 'inactive', expired: false, remainingMs: ttlMs, expiresAt };
  }

  if (input.isHost) {
    return { state: 'host', expired: false, remainingMs: ttlMs, expiresAt: input.now + ttlMs };
  }

  if (input.hostOnline) {
    return {
      state: 'host-online',
      expired: false,
      remainingMs: ttlMs,
      expiresAt: input.now + ttlMs,
    };
  }

  const remainingMs = Math.max(0, expiresAt - input.now);
  if (remainingMs > 0) {
    return {
      state: 'counting-down',
      expired: false,
      remainingMs,
      expiresAt,
    };
  }

  if (input.verifyHostUntil && input.now < input.verifyHostUntil) {
    return {
      state: 'verifying-host',
      expired: false,
      remainingMs: 0,
      expiresAt,
    };
  }

  return {
    state: 'expired',
    expired: true,
    remainingMs: 0,
    expiresAt,
  };
}

/** Formats remaining milliseconds for compact badges (e.g. "3h 45m", "18m", "<1m"). */
export function formatTimedRemaining(remainingMs: number): string {
  if (remainingMs <= 0) return '0m';
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  if (totalMinutes < 1) return '<1m';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}
