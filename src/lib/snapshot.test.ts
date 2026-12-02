import { describe, expect, it } from 'vitest';
import {
  buildRoomUrl,
  buildSnapshotUrl,
  decodeSnapshot,
  encodeSnapshot,
  parseAccessModeFromSearch,
  parseKeyFromHash,
  parseRoomFromSearch,
  parseSnapshotFromHash,
  sanitizeRoomId,
} from './snapshot';

describe('snapshot encoding & URL helpers', () => {
  it('round-trips language and unicode code through compressed snapshots', () => {
    const code = 'const msg = "你好，coding-pages 🚀";\nconsole.log(msg);';
    const encoded = encodeSnapshot('typescript', code);
    const decoded = decodeSnapshot(encoded);

    expect(decoded).toEqual({
      v: 1,
      lang: 'typescript',
      code,
    });
  });

  it('builds and parses snapshot URLs without room parameter', () => {
    const url = buildSnapshotUrl(
      'https://ghpages.github.io/coding/?room=old-room',
      'python',
      'print(1 + 2)',
    );
    const parsedUrl = new URL(url);
    expect(parsedUrl.searchParams.has('room')).toBe(false);
    expect(parsedUrl.hash.startsWith('#s=')).toBe(true);

    const payload = parseSnapshotFromHash(parsedUrl.hash);
    expect(payload).toEqual({ v: 1, lang: 'python', code: 'print(1 + 2)' });
  });

  it('round-trips Kotlin and Dart snapshots cleanly', () => {
    const kt = decodeSnapshot(encodeSnapshot('kotlin', 'fun main() { println("ok") }'));
    const dart = decodeSnapshot(encodeSnapshot('dart', 'void main() => print("ok");'));

    expect(kt).toEqual({ v: 1, lang: 'kotlin', code: 'fun main() { println("ok") }' });
    expect(dart).toEqual({ v: 1, lang: 'dart', code: 'void main() => print("ok");' });
  });

  it('returns null for malformed or unknown-language snapshots', () => {
    expect(decodeSnapshot('')).toBeNull();
    expect(decodeSnapshot('not-valid-lz-data!!!')).toBeNull();
    expect(parseSnapshotFromHash('#other=123')).toBeNull();
  });

  it('sanitizes and parses room IDs safely', () => {
    expect(sanitizeRoomId('  My Room! @# 01  ')).toBe('my-room-01');
    expect(parseRoomFromSearch('?room=Swift_Fox-42')).toBe('swift_fox-42');
    expect(parseRoomFromSearch('?foo=bar')).toBeNull();
  });

  it('builds clean room URLs for E2EE link and Host Approval modes', () => {
    const bare = buildRoomUrl('https://ghpages.github.io/coding/#s=abc', 'demo-room');
    expect(bare).toBe('https://ghpages.github.io/coding/?room=demo-room');

    const sampleKey = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const e2ee = buildRoomUrl('https://ghpages.github.io/coding/?access=approval', 'demo-room', {
      keyB64: sampleKey,
      accessMode: 'e2ee-link',
    });
    expect(e2ee).toBe(`https://ghpages.github.io/coding/?room=demo-room#k=${sampleKey}`);
    expect(parseKeyFromHash(`#k=${sampleKey}`)).toBe(sampleKey);
    expect(parseKeyFromHash('#k=short')).toBeNull();
    expect(parseAccessModeFromSearch('?room=demo-room')).toBe('e2ee-link');

    const approval = buildRoomUrl(e2ee, 'demo-room', {
      keyB64: sampleKey,
      accessMode: 'approval',
    });
    expect(approval).toBe('https://ghpages.github.io/coding/?room=demo-room&access=approval');
    expect(parseAccessModeFromSearch('?room=demo-room&access=approval')).toBe('approval');
  });
});
