import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import type { AccessMode, Language, SnapshotPayload } from '../types';

const VALID_LANGUAGES: ReadonlySet<string> = new Set([
  'javascript',
  'typescript',
  'python',
  'kotlin',
  'dart',
]);
const SNAPSHOT_HASH_PREFIX = '#s=';
const KEY_HASH_PREFIX = '#k=';

export function encodeSnapshot(lang: Language, code: string): string {
  const payload: SnapshotPayload = { v: 1, lang, code };
  return compressToEncodedURIComponent(JSON.stringify(payload));
}

export function decodeSnapshot(encoded: string): SnapshotPayload | null {
  if (!encoded) return null;
  try {
    const raw = decompressFromEncodedURIComponent(encoded);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SnapshotPayload>;
    if (
      parsed.v === 1 &&
      typeof parsed.lang === 'string' &&
      VALID_LANGUAGES.has(parsed.lang) &&
      typeof parsed.code === 'string'
    ) {
      return {
        v: 1,
        lang: parsed.lang as Language,
        code: parsed.code,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function parseSnapshotFromHash(hash: string): SnapshotPayload | null {
  if (!hash.startsWith(SNAPSHOT_HASH_PREFIX)) return null;
  return decodeSnapshot(hash.slice(SNAPSHOT_HASH_PREFIX.length));
}

export function parseKeyFromHash(hash: string): string | null {
  if (!hash.startsWith(KEY_HASH_PREFIX)) return null;
  const candidate = hash.slice(KEY_HASH_PREFIX.length).trim();
  if (!candidate || !/^[A-Za-z0-9_-]{32,64}$/.test(candidate)) return null;
  return candidate;
}

export function parseAccessModeFromSearch(search: string): AccessMode {
  const params = new URLSearchParams(search);
  return params.get('access') === 'approval' ? 'approval' : 'e2ee-link';
}

export function buildSnapshotUrl(baseHref: string, lang: Language, code: string): string {
  const url = new URL(baseHref);
  url.searchParams.delete('room');
  url.searchParams.delete('access');
  url.hash = `${SNAPSHOT_HASH_PREFIX}${encodeSnapshot(lang, code)}`;
  return url.toString();
}

export interface BuildRoomUrlOptions {
  keyB64?: string | null;
  accessMode?: AccessMode;
}

export function buildRoomUrl(
  baseHref: string,
  roomId: string,
  options?: BuildRoomUrlOptions,
): string {
  const url = new URL(baseHref);
  url.searchParams.set('room', roomId);

  if (options?.accessMode === 'approval') {
    url.searchParams.set('access', 'approval');
    url.hash = '';
  } else {
    url.searchParams.delete('access');
    url.hash = options?.keyB64 ? `${KEY_HASH_PREFIX}${options.keyB64}` : '';
  }
  return url.toString();
}

export function sanitizeRoomId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function parseRoomFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  const room = params.get('room');
  if (!room) return null;
  const clean = sanitizeRoomId(room);
  return clean || null;
}
