import { beforeEach, describe, expect, it } from 'vitest';
import {
  addRevision,
  clearAllLocalData,
  deleteSessionAndRoomData,
  extractCodePreview,
  getSession,
  listRevisions,
  listSessions,
  pruneExpiredTimedSessions,
  renameSession,
  resetMemorySessionStoreForTests,
  upsertSession,
} from './sessionStore';
import type { EditRevision, SessionRecord } from '@/types';

function makeSession(roomId: string, updatedAt: number): SessionRecord {
  return {
    roomId,
    title: roomId,
    language: 'javascript',
    preview: `console.log("${roomId}")`,
    accessMode: 'approval',
    role: 'host',
    roomKeyB64: 'key-' + roomId,
    hostFingerprint: 'fp-' + roomId,
    createdAt: updatedAt - 1000,
    updatedAt,
  };
}

function makeRevision(roomId: string, id: string, timestamp: number): EditRevision {
  return {
    id,
    roomId,
    shortHash: id.slice(0, 7).padEnd(7, '0'),
    timestamp,
    authorName: 'Alice',
    authorColor: '#2f81f7',
    language: 'javascript',
    code: `// rev ${id}`,
    trigger: 'idle',
    summary: `Edit ${id}`,
    additions: 1,
    deletions: 0,
  };
}

describe('sessionStore (IndexedDB / memory fallback)', () => {
  beforeEach(() => {
    resetMemorySessionStoreForTests();
  });

  it('extracts the first meaningful non-banner code line as preview', () => {
    const sample = '// coding-pages banner\n\nconst answer = 42;\nconsole.log(answer);';
    expect(extractCodePreview(sample)).toBe('const answer = 42;');
  });

  it('persists, sorts, renames, and deletes past coding sessions', async () => {
    await upsertSession(makeSession('room-old', 1000));
    await upsertSession(makeSession('room-new', 5000));

    const list = await listSessions();
    expect(list.map((s) => s.roomId)).toEqual(['room-new', 'room-old']);

    const renamed = await renameSession('room-old', 'Interview Prep');
    expect(renamed?.title).toBe('Interview Prep');

    const loaded = await getSession('room-old');
    expect(loaded?.title).toBe('Interview Prep');

    await deleteSessionAndRoomData('room-old');
    expect(await getSession('room-old')).toBeNull();
    expect((await listSessions()).map((s) => s.roomId)).toEqual(['room-new']);
  });

  it('stores per-room revisions newest-first, enforces max cap, and clears on wipe', async () => {
    await addRevision(makeRevision('room-a', 'rev1', 100), 2);
    await addRevision(makeRevision('room-a', 'rev2', 200), 2);
    await addRevision(makeRevision('room-a', 'rev3', 300), 2);
    await addRevision(makeRevision('room-b', 'revb', 150), 2);

    const revsA = await listRevisions('room-a');
    expect(revsA.map((r) => r.id)).toEqual(['rev3', 'rev2']);

    const revsB = await listRevisions('room-b');
    expect(revsB.map((r) => r.id)).toEqual(['revb']);

    await clearAllLocalData();
    expect(await listSessions()).toHaveLength(0);
    expect(await listRevisions('room-a')).toHaveLength(0);
  });

  it('prunes expired inactive audience timed sessions while keeping host, active, and non-expired sessions', async () => {
    const now = 2_000_000_000;
    await upsertSession({
      ...makeSession('guest-expired', now - 10_000),
      role: 'viewer',
      timedMode: true,
      expiresAt: now - 1,
    });
    await addRevision(makeRevision('guest-expired', 'rev-exp', now - 10_000));

    await upsertSession({
      ...makeSession('guest-active-expired', now - 10_000),
      role: 'editor',
      timedMode: true,
      expiresAt: now - 1,
    });
    await upsertSession({
      ...makeSession('guest-fresh', now - 10_000),
      role: 'viewer',
      timedMode: true,
      expiresAt: now + 60_000,
    });
    await upsertSession({
      ...makeSession('host-timed', now - 10_000),
      role: 'host',
      timedMode: true,
      expiresAt: now - 1,
    });

    const purged = await pruneExpiredTimedSessions('guest-active-expired', now);
    expect(purged).toEqual(['guest-expired']);
    expect(await getSession('guest-expired')).toBeNull();
    expect(await listRevisions('guest-expired')).toHaveLength(0);

    const remaining = (await listSessions()).map((s) => s.roomId).sort();
    expect(remaining).toEqual(['guest-active-expired', 'guest-fresh', 'host-timed']);
  });
});
