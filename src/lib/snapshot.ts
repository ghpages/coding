import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import { isSupportedLanguage } from './defaults';
import type { AccessMode, Language, SnapshotPayload, SyncTransportMode } from '../types';

const SNAPSHOT_HASH_PREFIX = '#s=';
const HOST_HASH_PREFIX = '#h=';
const MANUAL_P2P_HASH_PREFIX = '#p2p=';
const KNOWN_REPO_BASE = '/coding/';
const RESERVED_PATH_SEGMENTS = new Set([
  '',
  'index.html',
  'docs.html',
  'mcp.html',
  '404.html',
  'covpages',
  'assets',
  'web',
]);

function getConfiguredBase(): string | undefined {
  const envBase = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL;
  return typeof envBase === 'string' ? envBase : undefined;
}

/**
 * Resolves the app root base path (always starts and ends with `/`), e.g.:
 * - `/coding/` on GitHub Pages project site
 * - `/` on localhost or a dedicated custom domain
 */
export function resolveAppBasePath(
  pathname: string,
  configuredBase: string | undefined = getConfiguredBase(),
): string {
  if (configuredBase && configuredBase.startsWith('/') && configuredBase !== '/') {
    const normalized = configuredBase.endsWith('/') ? configuredBase : `${configuredBase}/`;
    if (pathname === normalized.slice(0, -1) || pathname.startsWith(normalized)) {
      return normalized;
    }
  }
  if (pathname === '/coding' || pathname.startsWith(KNOWN_REPO_BASE)) {
    return KNOWN_REPO_BASE;
  }
  return '/';
}

/** Resolves a root-level static asset/page (e.g. `docs.html`, `mcp.html`) safely from any room path. */
export function resolveAppAssetUrl(
  asset: string,
  baseHref = typeof window !== 'undefined' ? window.location.href : 'https://ghpages.github.io/coding/',
): string {
  try {
    const url = new URL(baseHref);
    const basePath = resolveAppBasePath(url.pathname);
    return `${basePath}${asset.replace(/^\/+/, '')}`;
  } catch {
    return `./${asset.replace(/^\/+/, '')}`;
  }
}

const MAX_ENCODED_SNAPSHOT_CHARS = 32_768;
const MAX_DECOMPRESSED_SNAPSHOT_CHARS = 256_000;
const MAX_SNAPSHOT_CODE_CHARS = 200_000;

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

function parseHashParam(hash: string, key: 'k' | 'h'): string | null {
  const clean = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!clean || clean.startsWith('s=') || clean.startsWith('p2p=')) return null;
  for (const part of clean.split('&')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq) === key) {
      return part.slice(eq + 1).trim();
    }
  }
  return null;
}

export function parseKeyFromHash(hash: string): string | null {
  const candidate = parseHashParam(hash, 'k');
  if (!candidate || !/^[A-Za-z0-9_-]{32,64}$/.test(candidate)) return null;
  return candidate;
}

export function parseHostFingerprintFromHash(hash: string): string | null {
  const candidate = parseHashParam(hash, 'h');
  if (!candidate || !/^[A-Za-z0-9_-]{16,64}$/.test(candidate)) return null;
  return candidate;
}

export function parseManualP2pFromHash(hash: string): string | null {
  if (!hash.startsWith(MANUAL_P2P_HASH_PREFIX)) return null;
  const candidate = hash.slice(MANUAL_P2P_HASH_PREFIX.length).trim();
  if (!candidate || candidate.length > 12_288) return null;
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
  const raw = params.get('gist') ?? params.get('gist-url');
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

export function parseGistFileFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  const raw = params.get('file');
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

export function buildSnapshotUrl(baseHref: string, lang: Language, code: string): string {
  const url = new URL(baseHref);
  url.pathname = resolveAppBasePath(url.pathname);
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
  const basePath = resolveAppBasePath(url.pathname);
  const cleanRoom = sanitizeRoomId(roomId);
  url.pathname = `${basePath}${cleanRoom}`;
  url.searchParams.delete('room');

  if (options?.syncMode === 'mqtt' || options?.syncMode === 'nostr') {
    url.searchParams.set('sync', options.syncMode);
  } else {
    url.searchParams.delete('sync');
  }

  if (options?.gistUrl !== undefined) {
    url.searchParams.delete('gist-url');
    if (options.gistUrl) {
      url.searchParams.set('gist', options.gistUrl);
    } else {
      url.searchParams.delete('gist');
    }
  }

  if (options?.accessMode === 'approval') {
    url.searchParams.set('access', 'approval');
    url.hash = options?.hostFingerprint ? `${HOST_HASH_PREFIX}${options.hostFingerprint}` : '';
  } else if (options?.accessMode === 'e2ee-view') {
    url.searchParams.set('access', 'view');
    const hashParts: string[] = [];
    if (options?.keyB64) hashParts.push(`k=${options.keyB64}`);
    if (options?.hostFingerprint) hashParts.push(`h=${options.hostFingerprint}`);
    url.hash = hashParts.length > 0 ? `#${hashParts.join('&')}` : '';
  } else {
    url.searchParams.delete('access');
    const hashParts: string[] = [];
    if (options?.keyB64) hashParts.push(`k=${options.keyB64}`);
    if (options?.hostFingerprint) hashParts.push(`h=${options.hostFingerprint}`);
    url.hash = hashParts.length > 0 ? `#${hashParts.join('&')}` : '';
  }
  return url.toString();
}

export function sanitizeRoomId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function parseRoomFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  const room = params.get('room');
  if (!room) return null;
  const clean = sanitizeRoomId(room);
  return clean || null;
}

export function parseRoomFromPath(
  pathname: string,
  configuredBase: string | undefined = getConfiguredBase(),
): string | null {
  const basePath = resolveAppBasePath(pathname, configuredBase);
  if (!pathname.startsWith(basePath)) return null;
  const remainder = pathname.slice(basePath.length).replace(/^\/+|\/+$/g, '');
  if (!remainder || remainder.includes('/') || remainder.includes('.')) return null;
  if (RESERVED_PATH_SEGMENTS.has(remainder.toLowerCase())) return null;
  const clean = sanitizeRoomId(remainder);
  return clean || null;
}

/**
 * Parses roomId from either legacy `?room=<id>` query string or clean `/<id>` path segment.
 * Legacy `?room=` takes precedence when present so old bookmarks convert seamlessly to `/<id>`.
 */
export function parseRoomFromLocation(
  pathname: string,
  search: string,
  configuredBase: string | undefined = getConfiguredBase(),
): string | null {
  return parseRoomFromSearch(search) ?? parseRoomFromPath(pathname, configuredBase);
}

export function parseRoomFromUrl(
  href: string,
  configuredBase: string | undefined = getConfiguredBase(),
): string | null {
  try {
    const url = new URL(href);
    return parseRoomFromLocation(url.pathname, url.search, configuredBase);
  } catch {
    return null;
  }
}
