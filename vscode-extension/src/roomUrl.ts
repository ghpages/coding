import { randomId } from '../../src/lib/crypto';

export type CodingPagesLanguage =
  | 'markdown'
  | 'javascript'
  | 'typescript'
  | 'python'
  | 'html'
  | 'cpp'
  | 'go'
  | 'rust'
  | 'swift'
  | 'kotlin'
  | 'dart'
  | 'flutter';

export interface ParsedRoomLink {
  roomId: string;
  roomKey: string | null;
}

const ADJECTIVES = [
  'amber',
  'azure',
  'bright',
  'cedar',
  'coral',
  'crisp',
  'jade',
  'lunar',
  'maple',
  'mint',
  'nova',
  'olive',
  'solar',
  'swift',
];

const NOUNS = [
  'atlas',
  'brook',
  'comet',
  'crane',
  'delta',
  'falcon',
  'fjord',
  'grove',
  'harbor',
  'lynx',
  'otter',
  'panda',
  'ridge',
  'spark',
];

export function generateHumanRoomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(2));
  const adj = ADJECTIVES[bytes[0] % ADJECTIVES.length];
  const noun = NOUNS[bytes[1] % NOUNS.length];
  const suffix = randomId(4).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'room01';
  return `${adj}-${noun}-${suffix}`;
}

export function sanitizeRoomId(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return cleaned.length >= 3 && cleaned.length <= 64 ? cleaned : null;
}

/**
 * Parses a Coding Pages room URL (both `/<roomId>#k=<key>` and `?room=<roomId>#k=<key>`)
 * or a bare `roomId#k=<key>` / `roomId` string.
 */
export function parseCodingPagesRoomUrl(input: string): ParsedRoomLink | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const extractKeyFromHash = (hash: string): string | null => {
    const body = hash.startsWith('#') ? hash.slice(1) : hash;
    if (!body) return null;
    const params = new URLSearchParams(body);
    const k = params.get('k');
    if (k && /^[A-Za-z0-9_-]{32,64}$/.test(k)) return k;
    for (const part of body.split('&')) {
      if (part.startsWith('k=')) {
        const val = part.slice(2);
        if (/^[A-Za-z0-9_-]{32,64}$/.test(val)) return val;
      }
    }
    return null;
  };

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const roomKey = extractKeyFromHash(url.hash);
      const queryRoom = url.searchParams.get('room');
      if (queryRoom) {
        const id = sanitizeRoomId(queryRoom);
        if (id) return { roomId: id, roomKey };
      }
      const segments = url.pathname
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      const last = segments[segments.length - 1];
      if (last && !last.includes('.')) {
        const id = sanitizeRoomId(last);
        if (id) return { roomId: id, roomKey };
      }
      return null;
    } catch {
      return null;
    }
  }

  const [beforeHash, hashPart = ''] = trimmed.split('#');
  const roomId = sanitizeRoomId(beforeHash);
  if (!roomId) return null;
  return {
    roomId,
    roomKey: extractKeyFromHash(hashPart),
  };
}

/**
 * Builds a shareable Coding Pages URL with `?sync=mqtt` so browser peers connect
 * directly to the VS Code Extension Host over E2EE MQTT without waiting for WebRTC ICE timeout.
 */
export function buildCodingPagesShareUrl(
  baseUrl: string,
  roomId: string,
  roomKey: string,
): string {
  const normalizedBase = baseUrl.trim().replace(/\/+$/, '') || 'https://ghpages.github.io/coding';
  return `${normalizedBase}/${encodeURIComponent(roomId)}?sync=mqtt#k=${encodeURIComponent(roomKey)}`;
}

export function mapVsCodeLanguageToCodingPages(
  languageId: string,
  filename: string,
  sourceText?: string,
): CodingPagesLanguage {
  const id = languageId.toLowerCase();
  const lowerFile = filename.toLowerCase();

  if (id === 'markdown' || lowerFile.endsWith('.md') || lowerFile.endsWith('.mdx')) {
    return 'markdown';
  }
  if (id === 'typescript' || id === 'typescriptreact' || lowerFile.endsWith('.ts') || lowerFile.endsWith('.tsx')) {
    return 'typescript';
  }
  if (id === 'javascript' || id === 'javascriptreact' || lowerFile.endsWith('.js') || lowerFile.endsWith('.jsx') || lowerFile.endsWith('.mjs')) {
    return 'javascript';
  }
  if (id === 'python' || lowerFile.endsWith('.py')) return 'python';
  if (id === 'html' || lowerFile.endsWith('.html') || lowerFile.endsWith('.htm')) return 'html';
  if (id === 'cpp' || id === 'c' || lowerFile.endsWith('.cpp') || lowerFile.endsWith('.cc') || lowerFile.endsWith('.h')) {
    return 'cpp';
  }
  if (id === 'go' || lowerFile.endsWith('.go')) return 'go';
  if (id === 'rust' || lowerFile.endsWith('.rs')) return 'rust';
  if (id === 'swift' || lowerFile.endsWith('.swift')) return 'swift';
  if (id === 'kotlin' || lowerFile.endsWith('.kt') || lowerFile.endsWith('.kts')) return 'kotlin';
  if (id === 'dart' || lowerFile.endsWith('.dart')) {
    if (sourceText && /package:flutter\//.test(sourceText)) {
      return 'flutter';
    }
    return 'dart';
  }

  return 'markdown';
}
