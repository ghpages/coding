import { clearAllHostRoomRecords, deleteHostRoomRecord } from './accessControl';
import { sha256Bytes } from './crypto';
import type { EditRevision, SessionRecord } from '@/types';

async function keyScopedRoomDbName(roomId: string, roomKeyB64: string): Promise<string> {
  const hash = await sha256Bytes(new TextEncoder().encode(`coding-pages:idb:v1|${roomId}|${roomKeyB64}`));
  const suffix = Array.from(hash.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
  return `coding-pages:${roomId}:${suffix}`;
}

const DB_NAME = 'coding-pages-meta';
const DB_VERSION = 1;
const STORE_SESSIONS = 'sessions';
const STORE_REVISIONS = 'revisions';
const INDEX_REVISIONS_ROOM = 'by_room';
const DEFAULT_MAX_REVISIONS_PER_ROOM = 100;

// In-memory fallback for environments without IndexedDB (e.g. Node unit tests or restricted sandboxes)
const memorySessions = new Map<string, SessionRecord>();
const memoryRevisions = new Map<string, EditRevision[]>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
          db.createObjectStore(STORE_SESSIONS, { keyPath: 'roomId' });
        }
        if (!db.objectStoreNames.contains(STORE_REVISIONS)) {
          const revStore = db.createObjectStore(STORE_REVISIONS, { keyPath: 'id' });
          revStore.createIndex(INDEX_REVISIONS_ROOM, 'roomId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function extractCodePreview(code: string): string {
  const lines = code.split('\n');
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('// coding-pages') || trimmed.startsWith('# coding-pages')) continue;
    return trimmed.slice(0, 72);
  }
  const first = lines.find((l) => l.trim().length > 0)?.trim() ?? '';
  return first.slice(0, 72);
}

export async function listSessions(): Promise<SessionRecord[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memorySessions.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  try {
    const tx = db.transaction(STORE_SESSIONS, 'readonly');
    const all = (await idbRequest(tx.objectStore(STORE_SESSIONS).getAll())) as SessionRecord[];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function getSession(roomId: string): Promise<SessionRecord | null> {
  const db = await openDb();
  if (!db) {
    return memorySessions.get(roomId) ?? null;
  }
  try {
    const tx = db.transaction(STORE_SESSIONS, 'readonly');
    const rec = (await idbRequest(tx.objectStore(STORE_SESSIONS).get(roomId))) as
      | SessionRecord
      | undefined;
    return rec ?? null;
  } catch {
    return null;
  }
}

export async function upsertSession(record: SessionRecord): Promise<void> {
  const db = await openDb();
  if (!db) {
    memorySessions.set(record.roomId, record);
    return;
  }
  try {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    const done = idbTransactionDone(tx);
    tx.objectStore(STORE_SESSIONS).put(record);
    await done;
  } catch {
    // ignore storage errors
  }
}

export async function renameSession(roomId: string, title: string): Promise<SessionRecord | null> {
  const existing = await getSession(roomId);
  if (!existing) return null;
  const cleanTitle = title.trim().slice(0, 48) || roomId;
  const updated: SessionRecord = {
    ...existing,
    title: cleanTitle,
    updatedAt: Date.now(),
  };
  await upsertSession(updated);
  return updated;
}

export async function listRevisions(roomId: string): Promise<EditRevision[]> {
  const db = await openDb();
  if (!db) {
    const list = memoryRevisions.get(roomId) ?? [];
    return [...list].sort((a, b) => b.timestamp - a.timestamp);
  }
  try {
    const tx = db.transaction(STORE_REVISIONS, 'readonly');
    const index = tx.objectStore(STORE_REVISIONS).index(INDEX_REVISIONS_ROOM);
    const items = (await idbRequest(index.getAll(roomId))) as EditRevision[];
    return items.sort((a, b) => b.timestamp - a.timestamp);
  } catch {
    return [];
  }
}

export async function addRevision(
  revision: EditRevision,
  maxPerRoom = DEFAULT_MAX_REVISIONS_PER_ROOM,
): Promise<EditRevision[]> {
  const db = await openDb();
  if (!db) {
    const list = [...(memoryRevisions.get(revision.roomId) ?? []), revision].sort(
      (a, b) => b.timestamp - a.timestamp,
    );
    const trimmed = list.slice(0, maxPerRoom);
    memoryRevisions.set(revision.roomId, trimmed);
    return trimmed;
  }

  try {
    // Always register tx completion listener BEFORE any async request
    const tx = db.transaction(STORE_REVISIONS, 'readwrite');
    const done = idbTransactionDone(tx);
    const store = tx.objectStore(STORE_REVISIONS);
    store.put(revision);

    const existing = (await idbRequest(
      store.index(INDEX_REVISIONS_ROOM).getAll(revision.roomId),
    )) as EditRevision[];
    const sorted = existing.sort((a, b) => b.timestamp - a.timestamp);
    if (sorted.length > maxPerRoom) {
      for (const stale of sorted.slice(maxPerRoom)) {
        store.delete(stale.id);
      }
    }
    await done;
    return sorted.slice(0, maxPerRoom);
  } catch {
    return [revision];
  }
}

export async function clearRevisionsForRoom(roomId: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryRevisions.delete(roomId);
    return;
  }
  try {
    const tx = db.transaction(STORE_REVISIONS, 'readwrite');
    const done = idbTransactionDone(tx);
    const store = tx.objectStore(STORE_REVISIONS);
    const existing = (await idbRequest(
      store.index(INDEX_REVISIONS_ROOM).getAllKeys(roomId),
    )) as IDBValidKey[];
    for (const key of existing) {
      store.delete(key);
    }
    await done;
  } catch {
    // ignore
  }
}

export async function deleteSessionAndRoomData(roomId: string): Promise<void> {
  const existing = await getSession(roomId);
  deleteHostRoomRecord(roomId);
  await clearRevisionsForRoom(roomId);

  const db = await openDb();
  if (!db) {
    memorySessions.delete(roomId);
    return;
  }

  try {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    const done = idbTransactionDone(tx);
    tx.objectStore(STORE_SESSIONS).delete(roomId);
    await done;
  } catch {
    // ignore
  }

  if (hasIndexedDb()) {
    if (existing?.roomKeyB64) {
      try {
        const scoped = await keyScopedRoomDbName(roomId, existing.roomKeyB64);
        indexedDB.deleteDatabase(scoped);
      } catch {
        // ignore
      }
    }
    try {
      indexedDB.deleteDatabase(`coding-pages:${roomId}`);
    } catch {
      // ignore
    }
  }
}

/**
 * Purges inactive saved audience sessions that were marked as Timed Mode and have
 * exceeded their 4-hour offline retention deadline. Host sessions and the currently
 * open active room (which performs a live Host-online check first) are preserved.
 */
export async function pruneExpiredTimedSessions(
  activeRoomId?: string | null,
  now = Date.now(),
): Promise<string[]> {
  const sessions = await listSessions();
  const purged: string[] = [];
  for (const s of sessions) {
    if (s.role === 'host') continue;
    if (activeRoomId && s.roomId === activeRoomId) continue;
    if (s.timedMode && typeof s.expiresAt === 'number' && s.expiresAt <= now) {
      await deleteSessionAndRoomData(s.roomId);
      purged.push(s.roomId);
    }
  }
  return purged;
}

export async function clearAllLocalData(): Promise<void> {
  const sessions = await listSessions();
  clearAllHostRoomRecords();

  for (const s of sessions) {
    if (hasIndexedDb()) {
      if (s.roomKeyB64) {
        try {
          const scoped = await keyScopedRoomDbName(s.roomId, s.roomKeyB64);
          indexedDB.deleteDatabase(scoped);
        } catch {
          // ignore
        }
      }
      try {
        indexedDB.deleteDatabase(`coding-pages:${s.roomId}`);
      } catch {
        // ignore
      }
    }
  }

  const db = await openDb();
  if (!db) {
    memorySessions.clear();
    memoryRevisions.clear();
    return;
  }

  try {
    const tx = db.transaction([STORE_SESSIONS, STORE_REVISIONS], 'readwrite');
    const done = idbTransactionDone(tx);
    tx.objectStore(STORE_SESSIONS).clear();
    tx.objectStore(STORE_REVISIONS).clear();
    await done;
  } catch {
    // ignore
  }
}

export function resetMemorySessionStoreForTests(): void {
  memorySessions.clear();
  memoryRevisions.clear();
}
