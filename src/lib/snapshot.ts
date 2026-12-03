import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import { isSupportedLanguage } from './defaults';
import type { AccessMode, Language, SnapshotPayload, SyncTransportMode } from '../types';

const SNAPSHOT_HASH_PREFIX = '#s=';
const KEY_HASH_PREFIX = '#k=';
const HOST_HASH_PREFIX = '#h=';
const MANUAL_P2P_HASH_PREFIX = '#p2p=';

const MAX_ENCODED_SNAPSHOT_CHARS = 65_536;
const MAX_DECOMPRESSED_SNAPSHOT_CHARS = 512_000;
const MAX_SNAPSHOT_CODE_CHARS = 256_000;

export function encodeSnapshot(lang: Language, code: string): string {
  const payload: SnapshotPayload = { v: 1, lang, code };
  return compressToEncodedURIComponent(JSON.stringify(payload));
}

export function decodeSnapshot(encoded: string): SnapshotPayload | null {
  if (!encoded || encoded.length > MAX_ENCODED_SNAPSHOT_CHARS) return null;
  try {
    const raw = decompressFromEncodedURIComponent(encoded);
    if (!raw || raw.length > MAX_DECOMPRESSED_SNAPSHOT_CHARS) return null;
    const parsed = JSON.parse(raw) as Partial<SnapshotPayload>;
    if (
      parsed.v === 1 &&
      isSupportedLanguage(parsed.lang) &&
      typeof parsed.code === 'string' &&
      parsed.code.length <= MAX_SNAPSHOT_CODE_CHARS
    ) {
      return {
        v: 1,
        lang: parsed.lang,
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

export function parseHostFingerprintFromHash(hash: string): string | null {
  if (!hash.startsWith(HOST_HASH_PREFIX)) return null;
  const candidate = hash.slice(HOST_HASH_PREFIX.length).trim();
  if (!candidate || !/^[A-Za-z0-9_-]{16,64}$/.test(candidate)) return null;
  return candidate;
}

export function parseManualP2pFromHash(hash: string): string | null {
  if (!hash.startsWith(MANUAL_P2P_HASH_PREFIX)) return null;
  const candidate = hash.slice(MANUAL_P2P_HASH_PREFIX.length).trim();
  if (!candidate || candidate.length > 32_768) return null;
  return candidate;
}

export function parseAccessModeFromSearch(search: string): AccessMode {
  const params = new URLSearchParams(search);
  const raw = params.get('access');
  if (raw === 'approval') return 'approval';
  if (raw === 'view') return 'e2ee-view';
  return 'e2ee-link';
}

export function parseSyncModeFromSearch(search: string): SyncTransportMode {
  const params = new URLSearchParams(search);
  const raw = params.get('sync');
  if (raw === 'mqtt') return 'mqtt';
  if (raw === 'nostr') return 'nostr';
  return 'p2p';
}

export function parseGistUrlFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  const raw = params.get('gist-url') ?? params.get('gist');
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

export function buildSnapshotUrl(baseHref: string, lang: Language, code: string): string {
  const url = new URL(baseHref);
  url.searchParams.delete('room');
  url.searchParams.delete('access');
  url.searchParams.delete('sync');
  url.searchParams.delete('gist-url');
  url.searchParams.delete('gist');
  url.hash = `${SNAPSHOT_HASH_PREFIX}${encodeSnapshot(lang, code)}`;
  return url.toString();
}

export interface BuildRoomUrlOptions {
  keyB64?: string | null;
  hostFingerprint?: string | null;
  accessMode?: AccessMode;
  syncMode?: SyncTransportMode;
  gistUrl?: string | null;
}

export function buildRoomUrl(
  baseHref: string,
  roomId: string,
  options?: BuildRoomUrlOptions,
): string {
  const url = new URL(baseHref);
  url.searchParams.set('room', roomId);

  if (options?.syncMode === 'mqtt' || options?.syncMode === 'nostr') {
    url.searchParams.set('sync', options.syncMode);
  } else {
    url.searchParams.delete('sync');
  }

  if (options?.gistUrl !== undefined) {
    url.searchParams.delete('gist');
    if (options.gistUrl) {
      url.searchParams.set('gist-url', options.gistUrl);
    } else {
      url.searchParams.delete('gist-url');
    }
  }

  if (options?.accessMode === 'approval') {
    url.searchParams.set('access', 'approval');
    url.hash = options?.hostFingerprint ? `${HOST_HASH_PREFIX}${options.hostFingerprint}` : '';
  } else if (options?.accessMode === 'e2ee-view') {
    url.searchParams.set('access', 'view');
    url.hash = options?.keyB64 ? `${KEY_HASH_PREFIX}${options.keyB64}` : '';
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
