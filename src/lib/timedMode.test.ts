import { describe, expect, it } from 'vitest';
import {
  TIMED_MODE_RECHECK_GRACE_MS,
  TIMED_MODE_TTL_MS,
  evaluateTimedRetention,
  formatTimedRemaining,
} from './timedMode';

describe('timedMode 4-hour audience retention policy', () => {
  const T0 = 1_700_000_000_000;

  it('never expires when timedMode is disabled or for the Host', () => {
    expect(
      evaluateTimedRetention({
        timedMode: false,
        isHost: false,
        hostOnline: false,
        lastHostSeenAt: T0,
        now: T0 + TIMED_MODE_TTL_MS * 10,
      }),
    ).toMatchObject({ state: 'inactive', expired: false });

    expect(
      evaluateTimedRetention({
        timedMode: true,
        isHost: true,
        hostOnline: false,
        lastHostSeenAt: T0,
        now: T0 + TIMED_MODE_TTL_MS * 10,
      }),
    ).toMatchObject({ state: 'host', expired: false });
  });

  it('keeps audience session alive indefinitely while Host is online', () => {
    const res = evaluateTimedRetention({
      timedMode: true,
      isHost: false,
      hostOnline: true,
      lastHostSeenAt: T0,
      now: T0 + TIMED_MODE_TTL_MS + 60_000,
    });
    expect(res.state).toBe('host-online');
    expect(res.expired).toBe(false);
    expect(res.remainingMs).toBe(TIMED_MODE_TTL_MS);
    expect(res.expiresAt).toBe(T0 + TIMED_MODE_TTL_MS + 60_000 + TIMED_MODE_TTL_MS);
  });

  it('counts down for 4 hours after Host goes offline and expires automatically at 4h', () => {
    const mid = evaluateTimedRetention({
      timedMode: true,
      isHost: false,
      hostOnline: false,
      lastHostSeenAt: T0,
      now: T0 + 2.5 * 60 * 60 * 1000,
    });
    expect(mid.state).toBe('counting-down');
    expect(mid.expired).toBe(false);
    expect(mid.remainingMs).toBe(1.5 * 60 * 60 * 1000);

    const end = evaluateTimedRetention({
      timedMode: true,
      isHost: false,
      hostOnline: false,
      lastHostSeenAt: T0,
      now: T0 + TIMED_MODE_TTL_MS,
    });
    expect(end.state).toBe('expired');
    expect(end.expired).toBe(true);
    expect(end.remainingMs).toBe(0);
  });

  it('honors cold-reload grace period while checking if Host is online, then expires if Host stays offline', () => {
    const reopenAt = T0 + TIMED_MODE_TTL_MS + 3_600_000;
    const graceUntil = reopenAt + TIMED_MODE_RECHECK_GRACE_MS;

    const verifying = evaluateTimedRetention({
      timedMode: true,
      isHost: false,
      hostOnline: false,
      lastHostSeenAt: T0,
      now: reopenAt + 1_000,
      verifyHostUntil: graceUntil,
    });
    expect(verifying.state).toBe('verifying-host');
    expect(verifying.expired).toBe(false);

    // If Host shows up during grace period, session is immediately rescued
    const rescued = evaluateTimedRetention({
      timedMode: true,
      isHost: false,
      hostOnline: true,
      lastHostSeenAt: T0,
      now: reopenAt + 2_000,
      verifyHostUntil: graceUntil,
    });
    expect(rescued.state).toBe('host-online');
    expect(rescued.expired).toBe(false);

    // If Host never appears before grace ends, expire and purge
    const expired = evaluateTimedRetention({
      timedMode: true,
      isHost: false,
      hostOnline: false,
      lastHostSeenAt: T0,
      now: graceUntil,
      verifyHostUntil: graceUntil,
    });
    expect(expired.state).toBe('expired');
    expect(expired.expired).toBe(true);
  });

  it('formats remaining countdown cleanly', () => {
    expect(formatTimedRemaining(4 * 60 * 60 * 1000)).toBe('4h');
    expect(formatTimedRemaining(3 * 60 * 60 * 1000 + 15 * 60 * 1000)).toBe('3h 15m');
    expect(formatTimedRemaining(42 * 60 * 1000)).toBe('42m');
    expect(formatTimedRemaining(0)).toBe('0m');
  });
});
