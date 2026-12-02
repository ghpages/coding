import { describe, expect, it } from 'vitest';
import {
  buildRoomUrl,
  buildSnapshotUrl,
  decodeSnapshot,
  encodeSnapshot,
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

  it('builds clean room URLs stripping snapshot hash', () => {
    const url = buildRoomUrl('https://ghpages.github.io/coding/#s=abc', 'demo-room');
    expect(url).toBe('https://ghpages.github.io/coding/?room=demo-room');
  });
});
