import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { generateRoomKeyBase64Url } from '../../src/lib/crypto';
import {
  buildCodingPagesShareUrl,
  generateHumanRoomId,
  mapVsCodeLanguageToCodingPages,
  parseCodingPagesRoomUrl,
} from './roomUrl';
import {
  VsCodeCollabBridge,
  type BridgeTransport,
  type BridgeTransportFactoryParams,
  type RemotePeerCursor,
} from './sessionBridge';
import { applyMinimalYTextDiff, computeMinimalTextDiff } from './textDiff';

function createInMemoryBus() {
  const subscribers = new Map<string, Set<{ senderId: number; onMessage: (p: Uint8Array) => void }>>();

  return {
    createTransport(params: BridgeTransportFactoryParams): BridgeTransport {
      let connected = false;
      const entry = { senderId: params.senderId, onMessage: params.onMessage };
      if (!subscribers.has(params.topic)) {
        subscribers.set(params.topic, new Set());
      }
      subscribers.get(params.topic)!.add(entry);

      queueMicrotask(() => {
        connected = true;
        params.onConnected();
      });

      return {
        get isConnected() {
          return connected;
        },
        publish(payload: Uint8Array) {
          const peers = subscribers.get(params.topic);
          if (!peers) return;
          for (const peer of peers) {
            if (peer.senderId === params.senderId) continue;
            const copy = new Uint8Array(payload);
            queueMicrotask(() => peer.onMessage(copy));
          }
        },
        destroy() {
          connected = false;
          subscribers.get(params.topic)?.delete(entry);
          params.onDisconnected();
        },
      };
    },
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('Timed out waiting for condition');
}

describe('roomUrl & language mapping', () => {
  it('parses both path-based and query-based Coding Pages URLs with #k= keys', () => {
    const key = generateRoomKeyBase64Url();
    const shareUrl = buildCodingPagesShareUrl('https://ghpages.github.io/coding/', 'amber-fox-1234', key);
    expect(shareUrl).toBe(`https://ghpages.github.io/coding/amber-fox-1234?sync=mqtt#k=${key}`);

    expect(parseCodingPagesRoomUrl(shareUrl)).toEqual({
      roomId: 'amber-fox-1234',
      roomKey: key,
    });
    expect(
      parseCodingPagesRoomUrl(`https://example.com/?room=Swift_Panda-99#k=${key}`),
    ).toEqual({
      roomId: 'swift_panda-99',
      roomKey: key,
    });
    expect(generateHumanRoomId()).toMatch(/^[a-z]+-[a-z]+-[a-z0-9]+$/);
  });

  it('maps VS Code languageIds and Flutter Dart files accurately', () => {
    expect(mapVsCodeLanguageToCodingPages('markdown', 'README.md')).toBe('markdown');
    expect(mapVsCodeLanguageToCodingPages('typescriptreact', 'App.tsx')).toBe('typescript');
    expect(mapVsCodeLanguageToCodingPages('dart', 'main.dart', "import 'package:flutter/material.dart';")).toBe(
      'flutter',
    );
    expect(mapVsCodeLanguageToCodingPages('dart', 'cli.dart', 'void main() {}')).toBe('dart');
  });
});

describe('minimal text diff', () => {
  it('computes and applies minimal splices without wiping unchanged prefix/suffix', () => {
    const diff = computeMinimalTextDiff('# Title\n\nHello world\n', '# Title\n\nHello VS Code\n');
    expect(diff).toEqual({
      prefix: 15,
      deleteCount: 5,
      insertText: 'VS Code',
    });

    const doc = new Y.Doc();
    const yText = doc.getText('codemirror');
    yText.insert(0, '# Title\n\nHello world\n');
    expect(applyMinimalYTextDiff(yText, '# Title\n\nHello VS Code\n')).toBe(true);
    expect(yText.toString()).toBe('# Title\n\nHello VS Code\n');
    expect(applyMinimalYTextDiff(yText, '# Title\n\nHello VS Code\n')).toBe(false);
    doc.destroy();
  });
});

describe('VsCodeCollabBridge E2EE bidirectional sync', () => {
  it('syncs text edits, markdown metadata, and remote cursors over AES-256-GCM', async () => {
    const bus = createInMemoryBus();
    const roomId = 'vscode-test-room';
    const roomKeyB64 = generateRoomKeyBase64Url();

    let hostRemoteText = '';
    let guestRemoteText = '';
    let hostPeers: RemotePeerCursor[] = [];
    let guestPeers: RemotePeerCursor[] = [];

    const host = new VsCodeCollabBridge({
      roomId,
      roomKeyB64,
      userName: 'Host VS Code',
      userColor: '#2f81f7',
      language: 'markdown',
      filename: 'notes.md',
      initialText: '# Local Notes\n\nInitial line.\n',
      isHost: true,
      onRemoteTextChange: (txt) => {
        hostRemoteText = txt;
      },
      onPeersChange: (peers) => {
        hostPeers = peers;
      },
      createTransport: (p) => bus.createTransport(p),
    });

    const guest = new VsCodeCollabBridge({
      roomId,
      roomKeyB64,
      userName: 'Browser Peer',
      userColor: '#a371f7',
      language: 'markdown',
      filename: 'notes.md',
      isHost: false,
      onRemoteTextChange: (txt) => {
        guestRemoteText = txt;
      },
      onPeersChange: (peers) => {
        guestPeers = peers;
      },
      createTransport: (p) => bus.createTransport(p),
    });

    await host.connect();
    await guest.connect();

    // 1. Guest receives Host's initial local file content & metadata
    await waitFor(() => guest.getText() === '# Local Notes\n\nInitial line.\n');
    expect(guestRemoteText).toBe('# Local Notes\n\nInitial line.\n');
    expect(guest.yMeta.get('language')).toBe('markdown');
    expect(guest.yMeta.get('mdAuthoritative')).toBe('source');

    // 2. Guest edits text -> Host's local file receives the exact update
    guest.applyIncrementalLocalChanges([
      { offset: guest.getText().length, deleteCount: 0, insertText: 'Edited from browser!\n' },
    ]);
    await waitFor(() => hostRemoteText.includes('Edited from browser!'));
    expect(host.getText()).toBe('# Local Notes\n\nInitial line.\nEdited from browser!\n');

    // 3. Host edits locally -> Guest receives incremental update
    host.applyIncrementalLocalChanges([{ offset: 2, deleteCount: 5, insertText: 'VS Code' }]);
    await waitFor(() => guest.getText().startsWith('# VS Code Notes'));
    expect(guest.getText()).toBe('# VS Code Notes\n\nInitial line.\nEdited from browser!\n');

    // 4. Cursor sync in both directions
    guest.setLocalCursor(2, 9);
    host.setLocalCursor(17, 17);
    await waitFor(() => hostPeers.some((p) => p.name === 'Browser Peer' && p.anchorOffset === 2 && p.headOffset === 9));
    await waitFor(() => guestPeers.some((p) => p.name === 'Host VS Code' && p.headOffset === 17));

    host.destroy();
    guest.destroy();
  });
});
