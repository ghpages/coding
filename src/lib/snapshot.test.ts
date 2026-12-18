import { describe, expect, it } from 'vitest';
import {
  buildRoomUrl,
  buildSnapshotUrl,
  decodeSnapshot,
  encodeSnapshot,
  parseAccessModeFromSearch,
  parseGistUrlFromSearch,
  parseHostFingerprintFromHash,
  parseKeyFromHash,
  parseRoomFromLocation,
  parseRoomFromPath,
  parseRoomFromSearch,
  parseRoomFromUrl,
  parseSnapshotFromHash,
  parseSyncModeFromSearch,
  resolveAppAssetUrl,
  sanitizeRoomId,
} from './snapshot';

describe('snapshot encoding & URL helpers', () => {
  it('round-trips language and unicode code through compressed snapshots', () => {
    const code = 'const msg = "你好，coding-pages";\nconsole.log(msg);';
    const encoded = encodeSnapshot('typescript', code);
    const decoded = decodeSnapshot(encoded);

    expect(decoded).toEqual({
      v: 1,
      lang: 'typescript',
      code,
    });
  });

  it('builds and parses snapshot URLs without room path or query parameter', () => {
    const url = buildSnapshotUrl(
      'https://ghpages.github.io/coding/old-room?room=old-room',
      'python',
      'print(1 + 2)',
    );
    const parsedUrl = new URL(url);
    expect(parsedUrl.pathname).toBe('/coding/');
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

  it('rejects malformed, unknown-language, or oversized decompression-bomb snapshots [M-4]', () => {
    expect(decodeSnapshot('')).toBeNull();
    expect(decodeSnapshot('not-valid-lz-data!!!')).toBeNull();
    expect(parseSnapshotFromHash('#other=123')).toBeNull();

    // Oversized code > 256 KB
    const huge = encodeSnapshot('javascript', 'a'.repeat(300_000));
    expect(decodeSnapshot(huge)).toBeNull();

    // Oversized encoded string > 64 KB
    expect(decodeSnapshot('A'.repeat(70_000))).toBeNull();
  });

  it('sanitizes and parses room IDs from both /<roomId> paths and legacy ?room= queries', () => {
    expect(sanitizeRoomId('  My Room! @# 01  ')).toBe('my-room-01');
    expect(parseRoomFromSearch('?room=Swift_Fox-42')).toBe('swift_fox-42');
    expect(parseRoomFromSearch('?foo=bar')).toBeNull();

    // Path-based room URLs on GitHub Pages (/coding/) and root domains (/)
    expect(parseRoomFromPath('/coding/abc-defg-hij')).toBe('abc-defg-hij');
    expect(parseRoomFromPath('/coding/amber-panda-7k3m9p')).toBe('amber-panda-7k3m9p');
    expect(parseRoomFromPath('/coding/amber-panda-7k3m9p/')).toBe('amber-panda-7k3m9p');
    expect(parseRoomFromPath('/demo-room')).toBe('demo-room');
    expect(parseRoomFromPath('/coding/')).toBeNull();
    expect(parseRoomFromPath('/')).toBeNull();
    expect(parseRoomFromPath('/coding/index.html')).toBeNull();
    expect(parseRoomFromPath('/coding/docs.html')).toBeNull();
    expect(parseRoomFromPath('/coding/mcp.html')).toBeNull();
    expect(parseRoomFromPath('/coding/covpages')).toBeNull();
    expect(parseRoomFromPath('/coding/assets/main.js')).toBeNull();

    // Legacy ?room= query takes precedence and converts cleanly to path
    expect(
      parseRoomFromLocation('/coding/', '?room=legacy-room-123'),
    ).toBe('legacy-room-123');
    expect(
      parseRoomFromUrl('https://ghpages.github.io/coding/amber-panda-7k3m9p#k=abc'),
    ).toBe('amber-panda-7k3m9p');
    expect(
      parseRoomFromUrl('https://ghpages.github.io/coding/?room=amber-panda-7k3m9p'),
    ).toBe('amber-panda-7k3m9p');

    // Root static asset URLs resolve cleanly from nested room paths
    expect(
      resolveAppAssetUrl('docs.html', 'https://ghpages.github.io/coding/demo-room/'),
    ).toBe('/coding/docs.html');
    expect(resolveAppAssetUrl('mcp.html', 'http://localhost:5173/demo-room')).toBe('/mcp.html');
  });

  it('builds clean path-based room URLs for E2EE link (#k=) and signed Host Approval (#h=) modes', () => {
    const bare = buildRoomUrl('https://ghpages.github.io/coding/#s=abc', 'demo-room');
    expect(bare).toBe('https://ghpages.github.io/coding/demo-room');

    // Legacy ?room= base URL is automatically converted to clean path URL
    const converted = buildRoomUrl(
      'https://ghpages.github.io/coding/?room=old-room',
      'demo-room',
    );
    expect(converted).toBe('https://ghpages.github.io/coding/demo-room');

    // Root domain / localhost base URL
    const local = buildRoomUrl('http://localhost:5173/old-room', 'demo-room');
    expect(local).toBe('http://localhost:5173/demo-room');

    const sampleKey = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const e2ee = buildRoomUrl('https://ghpages.github.io/coding/?access=approval', 'demo-room', {
      keyB64: sampleKey,
      accessMode: 'e2ee-link',
    });
    expect(e2ee).toBe(`https://ghpages.github.io/coding/demo-room#k=${sampleKey}`);
    expect(parseKeyFromHash(`#k=${sampleKey}`)).toBe(sampleKey);
    expect(parseKeyFromHash('#k=short')).toBeNull();
    expect(parseAccessModeFromSearch('')).toBe('e2ee-link');

    const sampleHostFp = 'BBBBBBBBBBBBBBBBBBBBBB';
    const approval = buildRoomUrl(e2ee, 'demo-room', {
      keyB64: sampleKey,
      hostFingerprint: sampleHostFp,
      accessMode: 'approval',
    });
    expect(approval).toBe(
      `https://ghpages.github.io/coding/demo-room?access=approval#h=${sampleHostFp}`,
    );
    expect(parseHostFingerprintFromHash(`#h=${sampleHostFp}`)).toBe(sampleHostFp);
    expect(parseKeyFromHash(`#quick-tips&k=${sampleKey}&h=${sampleHostFp}`)).toBe(sampleKey);
    expect(parseHostFingerprintFromHash(`#quick-tips&k=${sampleKey}&h=${sampleHostFp}`)).toBe(
      sampleHostFp,
    );
    expect(parseHostFingerprintFromHash('#h=bad')).toBeNull();
    expect(parseAccessModeFromSearch('?access=approval')).toBe('approval');

    const viewOnly = buildRoomUrl(e2ee, 'demo-room', {
      keyB64: sampleKey,
      accessMode: 'e2ee-view',
    });
    expect(viewOnly).toBe(
      `https://ghpages.github.io/coding/demo-room?access=view#k=${sampleKey}`,
    );
    expect(parseAccessModeFromSearch('?access=view')).toBe('e2ee-view');
  });

  it('defaults sync mode to p2p, supports ?sync=mqtt, and round-trips ?gist-url= query param', () => {
    expect(parseSyncModeFromSearch('?room=demo-room')).toBe('p2p');
    expect(parseSyncModeFromSearch('?room=demo-room&sync=p2p')).toBe('p2p');
    expect(parseSyncModeFromSearch('?room=demo-room&sync=mqtt')).toBe('mqtt');
    expect(parseSyncModeFromSearch('?room=demo-room&sync=nostr')).toBe('nostr');

    const gist = 'https://gist.github.com/octocat/6cad326836d38bd3a7ae';
    const withGist = buildRoomUrl('https://ghpages.github.io/coding/', 'demo-room', {
      syncMode: 'p2p',
      gistUrl: gist,
    });
    const parsed = new URL(withGist);
    expect(parsed.searchParams.get('sync')).toBeNull();
    expect(parseGistUrlFromSearch(parsed.search)).toBe(gist);
    expect(parseGistUrlFromSearch('?gist=6cad326836d38bd3a7ae')).toBe('6cad326836d38bd3a7ae');

    const withMqtt = buildRoomUrl('https://ghpages.github.io/coding/', 'demo-room', {
      syncMode: 'mqtt',
    });
    expect(new URL(withMqtt).searchParams.get('sync')).toBe('mqtt');

    const withNostr = buildRoomUrl('https://ghpages.github.io/coding/', 'demo-room', {
      syncMode: 'nostr',
    });
    expect(new URL(withNostr).searchParams.get('sync')).toBe('nostr');

    // Security [#9]: Link/View URLs embed both #k=<roomKey>&h=<hostFingerprint> for Host pinning
    const key = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const fp = 'bbbbbbbbbbbbbbbbbbbbbb';
    const pinnedLink = buildRoomUrl('https://ghpages.github.io/coding/', 'demo-room', {
      accessMode: 'e2ee-link',
      keyB64: key,
      hostFingerprint: fp,
    });
    const pinnedHash = new URL(pinnedLink).hash;
    expect(pinnedHash).toBe(`#k=${key}&h=${fp}`);
    expect(parseKeyFromHash(pinnedHash)).toBe(key);
    expect(parseHostFingerprintFromHash(pinnedHash)).toBe(fp);
    // Legacy #k=<key> without &h= remains 100% compatible
    expect(parseKeyFromHash(`#k=${key}`)).toBe(key);
    expect(parseHostFingerprintFromHash(`#k=${key}`)).toBeNull();
  });
});
