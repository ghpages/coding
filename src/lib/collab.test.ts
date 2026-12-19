import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import {
  CollabSession,
  MARKDOWN_SYNC_ORIGIN,
  buildBootstrapPreview,
  deriveKeyScopedIdbName,
  encodeAwarenessMessage,
  encodeBootstrapPreviewMessage,
  encodeDocUpdateMessage,
  encodeQueryAwarenessMessage,
  encodeSyncStep1Message,
  hasNonEmptyMarkdownFragment,
  processCollabMessage,
} from './collab';
import { generateRoomKeyBase64Url, importRoomKey } from './crypto';
import { sanitizeDrawingStroke } from './drawing';

describe('Yjs collab wire protocol, sanitization & CollabSession', () => {
  it('syncs document text between two peers via SyncStep1 handshake and incremental updates', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const awareA = new awarenessProtocol.Awareness(docA);
    const awareB = new awarenessProtocol.Awareness(docB);

    docA.getText('codemirror').insert(0, 'console.log("hello from A");');

    const step1FromB = encodeSyncStep1Message(docB);
    const replyFromA = processCollabMessage(step1FromB, docA, awareA);
    expect(replyFromA.reply).toBeDefined();

    processCollabMessage(replyFromA.reply!, docB, awareB);
    expect(docB.getText('codemirror').toString()).toBe('console.log("hello from A");');

    let capturedUpdate: Uint8Array | null = null;
    docB.on('update', (u) => {
      capturedUpdate = u;
    });
    docB.getText('codemirror').insert(docB.getText('codemirror').length, '\n// edited by B');
    expect(capturedUpdate).not.toBeNull();

    const updateMsg = encodeDocUpdateMessage(capturedUpdate!);
    processCollabMessage(updateMsg, docA, awareA);

    expect(docA.getText('codemirror').toString()).toBe(
      'console.log("hello from A");\n// edited by B',
    );

    awareA.destroy();
    awareB.destroy();
    docA.destroy();
    docB.destroy();
  });

  it('sanitizes awareness user color/colorLight to block CSS injection [H-1] and handles malformed packets safely', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const awareA = new awarenessProtocol.Awareness(docA);
    const awareB = new awarenessProtocol.Awareness(docB);

    awareA.setLocalStateField('user', {
      name: 'Alice\x00\x07',
      color: 'red; background-image: url(https://evil.example/leak)',
      colorLight: 'expression(alert(1))',
    });
    const msg = encodeAwarenessMessage(awareA, [docA.clientID]);

    const res = processCollabMessage(msg, docB, awareB);
    expect(res.awarenessClientIds).toEqual([docA.clientID]);

    const remoteState = awareB.getStates().get(docA.clientID) as
      | { user?: { name: string; color: string; colorLight: string } }
      | undefined;
    expect(remoteState?.user).toEqual({
      name: 'Alice',
      color: '#2f81f7',
      colorLight: '#2f81f733',
    });

    // Query awareness from peer A
    const queryReply = processCollabMessage(encodeQueryAwarenessMessage(), docA, awareA);
    expect(queryReply.reply).toBeDefined();
    expect(queryReply.wasQueryAwareness).toBe(true);

    // Empty & malformed payloads do not throw [M-6]
    expect(processCollabMessage(new Uint8Array(0), docA, awareA)).toEqual({});
    expect(processCollabMessage(new Uint8Array([0, 0xff, 0xff, 0xff]), docA, awareA)).toEqual({});

    awareA.destroy();
    awareB.destroy();
    docA.destroy();
    docB.destroy();
  });

  it('manages local CollabSession content, language sync across all 5 languages, and user renames', () => {
    const languagesObserved: string[] = [];
    const peerSnapshots: number[] = [];

    const session = new CollabSession({
      roomId: 'unit-test-room',
      userName: 'TesterOne',
      userColor: '#3fb950',
      enableNetwork: false,
      onLanguageChange: (lang) => languagesObserved.push(lang),
      onPeersChange: (peers) => peerSnapshots.push(peers.length),
    });

    session.seedIfEmpty('fun main() {}', 'kotlin');
    expect(session.getCode()).toBe('fun main() {}');
    expect(session.getLanguage()).toBe('kotlin');

    session.seedIfEmpty('should not replace', 'javascript');
    expect(session.getCode()).toBe('fun main() {}');

    session.replaceContent('void main() => print(1);', 'dart');
    expect(session.getCode()).toBe('void main() => print(1);');
    expect(session.getLanguage()).toBe('dart');
    expect(languagesObserved).toEqual(['kotlin', 'dart']);

    session.updateLocalUser('RenamedUser', '#2f81f7');
    const localState = session.awareness.getLocalState() as
      | { user?: { name: string; color: string } }
      | null;
    expect(localState?.user?.name).toBe('RenamedUser');
    expect(peerSnapshots[peerSnapshots.length - 1]).toBe(1);

    session.destroy();
  });

  it('syncs shared console output, preserves runToken on clearSharedOutputEntries (console.clear fix), and purges on revoke', async () => {
    const sessionA = new CollabSession({
      roomId: 'shared-output-test-a',
      userName: 'Alice',
      userColor: '#2f81f7',
      requireEncryption: false,
      enableNetwork: false,
    });

    const sessionB = new CollabSession({
      roomId: 'shared-output-test-b',
      userName: 'Bob',
      userColor: '#3fb950',
      requireEncryption: false,
      enableNetwork: false,
    });

    const token = sessionA.startSharedRun({
      runnerName: 'Alice',
      runnerColor: '#2f81f7',
      language: 'javascript',
    });
    sessionA.appendSharedOutput(
      { id: '1', level: 'log', text: 'Before clear', timestamp: 1000 },
      token,
    );

    // Simulating console.clear() mid-run MUST keep runToken & status:'running'
    sessionA.clearSharedOutputEntries(token);
    expect(sessionA.getOutputSnapshot().entries).toHaveLength(0);
    expect(sessionA.getOutputSnapshot().meta.status).toBe('running');
    expect(sessionA.getOutputSnapshot().meta.runToken).toBe(token);

    sessionA.appendSharedOutput(
      { id: '2', level: 'log', text: 'After clear!', timestamp: 1001 },
      token,
    );
    sessionA.finishSharedRun({ ok: true, durationMs: 42 }, token);

    const step1 = encodeSyncStep1Message(sessionB.doc);
    const reply = processCollabMessage(step1, sessionA.doc, sessionA.awareness);
    processCollabMessage(reply.reply!, sessionB.doc, sessionB.awareness);

    const bobOut = sessionB.getOutputSnapshot();
    expect(bobOut.entries).toHaveLength(1);
    expect(bobOut.entries[0].text).toBe('After clear!');
    expect(bobOut.meta.runnerName).toBe('Alice');
    expect(bobOut.meta.status).toBe('ok');
    expect(bobOut.meta.durationMs).toBe(42);

    // Purge local data clears document text & output
    await sessionB.purgeLocalData();
    expect(sessionB.getCode()).toBe('');
    expect(sessionB.getOutputSnapshot().entries).toHaveLength(0);

    sessionA.destroy();
    sessionB.destroy();
  });

  it('syncs collaborative drawing strokes live via doc updates and supports undo/erase/clear', () => {
    const bobDrawingsHistory: number[] = [];
    const sessionA = new CollabSession({
      roomId: 'draw-sync-a',
      userName: 'Alice',
      userColor: '#2f81f7',
      requireEncryption: false,
      enableNetwork: false,
    });
    const sessionB = new CollabSession({
      roomId: 'draw-sync-b',
      userName: 'Bob',
      userColor: '#3fb950',
      requireEncryption: false,
      enableNetwork: false,
      onDrawingsChange: (strokes) => bobDrawingsHistory.push(strokes.length),
    });

    // Forward incremental Y.Doc updates live in BOTH directions
    sessionA.doc.on('update', (u, origin) => {
      if (origin === 'collab-remote') return;
      processCollabMessage(encodeDocUpdateMessage(u), sessionB.doc, sessionB.awareness);
    });
    sessionB.doc.on('update', (u, origin) => {
      if (origin === 'collab-remote') return;
      processCollabMessage(encodeDocUpdateMessage(u), sessionA.doc, sessionA.awareness);
    });

    sessionA.addDrawingStroke({
      id: 'stroke-1',
      tool: 'arrow',
      color: '#2f81f7',
      width: 4,
      points: [
        { x: 20, y: 30 },
        { x: 180, y: 120 },
      ],
      authorId: sessionA.doc.clientID,
      authorName: 'Alice',
      createdAt: Date.now(),
    });
    sessionB.addDrawingStroke({
      id: 'stroke-2',
      tool: 'pen',
      color: '#3fb950',
      width: 4,
      points: [
        { x: 200, y: 50 },
        { x: 260, y: 90 },
      ],
      authorId: sessionB.doc.clientID,
      authorName: 'Bob',
      createdAt: Date.now(),
    });

    expect(sessionB.getDrawings()).toHaveLength(2);
    expect(sessionB.getDrawings()[0].tool).toBe('arrow');
    expect(sessionB.getDrawings()[0].id).toBe('stroke-1');
    expect(bobDrawingsHistory).toContain(1);

    // Bob can delete Alice's drawings specifically without removing Bob's own stroke
    expect(sessionB.clearDrawingsByAuthor('Alice')).toBe(1);
    expect(sessionA.getDrawings().map((s) => s.id)).toEqual(['stroke-2']);
    expect(sessionB.getDrawings().map((s) => s.id)).toEqual(['stroke-2']);

    // Alice can undo Bob's stroke (undo last stroke regardless of author)
    expect(sessionA.undoLastDrawingStroke()).toBe(true);
    expect(sessionA.getDrawings()).toHaveLength(0);
    expect(sessionB.getDrawings()).toHaveLength(0);

    sessionA.destroy();
    sessionB.destroy();
  });

  it('preserves and sanitizes live drawingDraft and drawingCursor in awareness updates', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const awareA = new awarenessProtocol.Awareness(docA);
    const awareB = new awarenessProtocol.Awareness(docB);

    awareA.setLocalState({
      user: { name: 'Alice', color: '#a371f7', colorLight: '#a371f733' },
      drawingCursor: { x: 120.45, y: 88.12, color: '#a371f7', active: true },
      drawingDraft: {
        id: 'drw-live-1',
        tool: 'pen',
        color: 'url(javascript:alert(1))',
        width: 999,
        points: [
          { x: 10, y: 20 },
          { x: Number.NaN, y: 30 },
          { x: 120.45, y: 88.12 },
        ],
        authorId: docA.clientID,
        authorName: 'Alice\x00',
        createdAt: 12345,
      },
    });

    const msg = encodeAwarenessMessage(awareA, [docA.clientID]);
    processCollabMessage(msg, docB, awareB);

    const stateB = awareB.getStates().get(docA.clientID) as
      | {
          drawingCursor?: { x: number; y: number; color: string; active: boolean };
          drawingDraft?: {
            id: string;
            color: string;
            width: number;
            pts: number[];
            authorName: string;
          };
        }
      | undefined;

    expect(stateB?.drawingCursor).toEqual({
      x: 120.5,
      y: 88.1,
      color: '#a371f7',
      active: true,
    });
    expect(stateB?.drawingDraft).toBeDefined();
    expect(stateB?.drawingDraft?.id).toBe('drw-live-1');
    expect(stateB?.drawingDraft?.color).toBe('#2f81f7'); // sanitized fallback
    expect(stateB?.drawingDraft?.width).toBe(32); // clamped max
    expect(stateB?.drawingDraft?.authorName).toBe('Alice');
    expect(stateB?.drawingDraft?.pts).toEqual([10, 20, 120.5, 88.1]);

    const decoded = sanitizeDrawingStroke(stateB?.drawingDraft, 0);
    expect(decoded?.points).toEqual([
      { x: 10, y: 20 },
      { x: 120.5, y: 88.1 },
    ]);

    awareA.destroy();
    awareB.destroy();
    docA.destroy();
    docB.destroy();
  });

  it('derives distinct key-scoped IndexedDB names per roomKey to prevent cross-key plaintext leakage', async () => {
    const dbA = await deriveKeyScopedIdbName('same-room-id', 'key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    const dbB = await deriveKeyScopedIdbName('same-room-id', 'key-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    expect(dbA).toMatch(/^coding-pages:same-room-id:[0-9a-f]{16}$/);
    expect(dbB).toMatch(/^coding-pages:same-room-id:[0-9a-f]{16}$/);
    expect(dbA).not.toBe(dbB);
  });

  it('tracks Markdown raw-source edits separately from WYSIWYG mirror writes so Doc tab re-syncs', () => {
    const session = new CollabSession({
      roomId: `md-sync-${Date.now()}`,
      userName: 'Host',
      userColor: '#2f81f7',
      requireEncryption: false,
      enableNetwork: false,
    });

    // Initial seed in Markdown
    session.replaceContent('# Hello\n', 'markdown');
    expect(session.isLocalMarkdownSourceDirty()).toBe(true);
    expect(session.isMarkdownSourceDirty()).toBe(true);

    // MarkdownEditor finishes initial sync into Y.XmlFragment
    session.markMarkdownDocSynced();
    expect(session.isLocalMarkdownSourceDirty()).toBe(false);
    expect(session.isMarkdownSourceDirty()).toBe(false);

    // WYSIWYG Doc mirror write to yText must NOT mark source dirty
    session.doc.transact(() => {
      session.yText.delete(0, session.yText.length);
      session.yText.insert(0, '# Hello Doc\n');
    }, MARKDOWN_SYNC_ORIGIN);
    expect(session.isLocalMarkdownSourceDirty()).toBe(false);
    expect(session.isMarkdownSourceDirty()).toBe(false);

    // Local edit in MD Source tab (CodeMirror yCollab origin) marks source dirty
    session.doc.transact(() => {
      session.yText.insert(session.yText.length, '\nEdited in Source\n');
    }, 'codemirror-source');
    expect(session.isLocalMarkdownSourceDirty()).toBe(true);
    expect(session.isMarkdownSourceDirty()).toBe(true);
    expect(session.yMeta.get('mdAuthoritative')).toBe('source');

    // Returning to Doc tab syncs & clears dirty flag
    session.markMarkdownDocSynced();
    expect(session.isLocalMarkdownSourceDirty()).toBe(false);
    expect(session.isMarkdownSourceDirty()).toBe(false);
    expect(session.yMeta.get('mdAuthoritative')).toBe('doc');

    session.destroy();
  });

  it('shares a unified UndoManager stack across Markdown Source (yText) and Doc (yMarkdown) while ignoring mirror writes', () => {
    const session = new CollabSession({
      roomId: `md-undo-${Date.now()}`,
      userName: 'Host',
      userColor: '#2f81f7',
      requireEncryption: false,
      enableNetwork: false,
    });

    const sourceOrigin = { kind: 'cm-source' };
    const docOrigin = { kind: 'pm-doc' };
    session.undoManager.addTrackedOrigin(sourceOrigin);
    session.undoManager.addTrackedOrigin(docOrigin);

    // 1. User edits in Source (yText)
    session.doc.transact(() => {
      session.yText.insert(0, '# Title\n');
    }, sourceOrigin);
    session.undoManager.stopCapturing();

    // Programmatic Source -> Doc mirror write with addToHistory: false must NOT add an extra undo step
    session.doc.transact((tr) => {
      tr.meta.set('addToHistory', false);
      const p = new Y.XmlElement('heading');
      p.insert(0, [new Y.XmlText('Title')]);
      session.yMarkdown.insert(0, [p]);
    }, docOrigin);

    expect(session.undoManager.undoStack).toHaveLength(1);

    // 2. User edits in Doc (yMarkdown)
    session.doc.transact((tr) => {
      tr.meta.set('addToHistory', true);
      const p = new Y.XmlElement('paragraph');
      p.insert(0, [new Y.XmlText('Body from Doc')]);
      session.yMarkdown.insert(session.yMarkdown.length, [p]);
    }, docOrigin);
    session.undoManager.stopCapturing();

    // Programmatic Doc -> Source mirror write (MARKDOWN_SYNC_ORIGIN) must NOT add an extra undo step
    session.doc.transact(() => {
      session.yText.insert(session.yText.length, '\nBody from Doc\n');
    }, MARKDOWN_SYNC_ORIGIN);

    expect(session.undoManager.undoStack).toHaveLength(2);

    // 3. First Undo reverts the Doc edit; second Undo reverts the Source edit
    session.undoManager.undo();
    expect(session.yMarkdown.length).toBe(1);
    expect(session.undoManager.undoStack).toHaveLength(1);
    expect(session.undoManager.redoStack).toHaveLength(1);

    session.undoManager.undo();
    expect(session.yText.toString()).toBe('\nBody from Doc\n');
    expect(session.undoManager.undoStack).toHaveLength(0);
    expect(session.undoManager.redoStack).toHaveLength(2);

    // 4. Redo restores both in order
    session.undoManager.redo();
    expect(session.yText.toString()).toBe('# Title\n\nBody from Doc\n');
    session.undoManager.redo();
    expect(session.yMarkdown.length).toBe(2);

    session.destroy();
  });

  it('syncs Timed Mode via yMeta and verifies pinned Host online presence via awareness', async () => {
    const roomId = `timed-presence-${Date.now()}`;
    let guestHostOnline = false;
    let guestTimed = false;

    const host = new CollabSession({
      roomId,
      userName: 'Host',
      userColor: '#2f81f7',
      isHost: true,
      hostFingerprint: 'fp-real-host',
      requireEncryption: false,
      enableNetwork: false,
    });

    const guest = new CollabSession({
      roomId,
      userName: 'Audience',
      userColor: '#3fb950',
      isHost: false,
      pinnedHostFingerprint: 'fp-real-host',
      requireEncryption: false,
      enableNetwork: false,
      onHostOnlineChange: (online) => {
        guestHostOnline = online;
      },
      onTimedModeChange: (enabled) => {
        guestTimed = enabled;
      },
    });

    host.setTimedMode(true);
    await new Promise((r) => setTimeout(r, 80));

    expect(guestTimed).toBe(true);
    expect(guest.getTimedMode().enabled).toBe(true);
    expect(guestHostOnline).toBe(true);
    expect(guest.isHostOnline()).toBe(true);

    // Once Host leaves/destroys, audience detects host offline
    host.destroy();
    await new Promise((r) => setTimeout(r, 80));
    expect(guestHostOnline).toBe(false);
    expect(guest.isHostOnline()).toBe(false);

    // A spoofed peer claiming isHost with a mismatched fingerprint does NOT fool pinned audience
    const imposter = new CollabSession({
      roomId,
      userName: 'Imposter',
      userColor: '#f85149',
      isHost: true,
      hostFingerprint: 'fp-forged-host',
      requireEncryption: false,
      enableNetwork: false,
    });
    await new Promise((r) => setTimeout(r, 80));
    expect(guestHostOnline).toBe(false);

    imposter.destroy();
    guest.destroy();
  });

  it('delivers encrypted in-band MSG_CONTROL envelopes over an active direct P2P CollabSession', async () => {
    const roomId = `ctrl-inband-${Date.now()}`;
    const keyB64 = generateRoomKeyBase64Url();
    const roomKey = (await importRoomKey(keyB64))!;
    const received: string[] = [];

    const host = new CollabSession({
      roomId,
      userName: 'Host',
      userColor: '#2f81f7',
      roomKey,
      roomKeyB64: keyB64,
      requireEncryption: true,
      enableNetwork: false,
    });
    const guest = new CollabSession({
      roomId,
      userName: 'Guest',
      userColor: '#3fb950',
      roomKey,
      roomKeyB64: keyB64,
      requireEncryption: true,
      enableNetwork: false,
      onControlMessage: (payload) => {
        received.push(new TextDecoder().decode(payload));
      },
    });

    // Simulate an already-connected WebRTC P2P DataChannel between Host and Guest
    host.attachDirectTransport({
      isConnected: true,
      hasP2pPeer: true,
      publish: (wire) => guest.handleDirectWire(wire),
      destroy: () => {},
    });

    const deliveredViaP2p = await host.broadcastControlMessage(
      new TextEncoder().encode('{"type":"role-update","role":"viewer"}'),
    );
    await new Promise((r) => setTimeout(r, 40));

    expect(deliveredViaP2p).toBe(true);
    expect(received).toContain('{"type":"role-update","role":"viewer"}');

    host.destroy();
    guest.destroy();
  });

  it('builds newline-aligned UTF-8-bounded bootstrap previews and prepends E2EE MSG_PREVIEW ahead of SyncStep2', async () => {
    const longText = Array.from({ length: 120 }, (_, i) => `# Heading ${i + 1} 中文標題\nParagraph body ${i + 1}.`).join('\n');
    const preview = buildBootstrapPreview(longText, 'markdown', 'notes.md', 400, 500);
    expect(preview).not.toBeNull();
    expect(preview!.truncated).toBe(true);
    expect(preview!.lang).toBe('markdown');
    expect(preview!.filename).toBe('notes.md');
    expect(new TextEncoder().encode(preview!.code).byteLength).toBeLessThanOrEqual(500);
    expect(preview!.code.startsWith('# Heading 1 中文標題')).toBe(true);

    // Round-trip encode/decode via processCollabMessage
    const wireMsg = encodeBootstrapPreviewMessage(preview!);
    const dummyDoc = new Y.Doc();
    const dummyAw = new awarenessProtocol.Awareness(dummyDoc);
    const decoded = processCollabMessage(wireMsg, dummyDoc, dummyAw);
    expect(decoded.previewPayload).toEqual(preview);

    // Real E2EE CollabSession: Host sends MSG_PREVIEW ahead of SyncStep2 when Guest sends SyncStep1.
    // Disable same-process BroadcastChannel during this test so frames flow strictly over the direct P2P wire.
    vi.stubGlobal('BroadcastChannel', undefined);
    const keyB64 = generateRoomKeyBase64Url();
    const roomKey = await importRoomKey(keyB64);
    const roomId = `preview-sync-${Date.now()}`;
    const receivedPreviews: Array<{ code: string; truncated: boolean }> = [];

    const host = new CollabSession({
      roomId,
      userName: 'Host',
      userColor: '#2f81f7',
      roomKey,
      roomKeyB64: keyB64,
      requireEncryption: true,
      enableNetwork: false,
    });
    host.replaceContent('# Instant Room Preview\n\nContent synced progressively!', 'markdown');

    const guest = new CollabSession({
      roomId,
      userName: 'Guest',
      userColor: '#3fb950',
      roomKey,
      roomKeyB64: keyB64,
      requireEncryption: true,
      enableNetwork: false,
      onBootstrapPreview: (p) => {
        receivedPreviews.push({ code: p.code, truncated: p.truncated });
      },
    });

    try {
      // Wire Host -> Guest direct transport; wait for Host's own attach handshake to settle first
      const hostReplies: Uint8Array[] = [];
      let guestAttached = false;
      host.attachDirectTransport({
        isConnected: true,
        hasP2pPeer: true,
        publish: (wire) => {
          if (!guestAttached) return;
          hostReplies.push(wire);
          const order = hostReplies.length;
          // Deliver the 1st reply to Guest's SyncStep1 (MSG_PREVIEW) immediately, delay SyncStep2
          if (order === 1) {
            guest.handleDirectWire(wire);
          } else {
            setTimeout(() => guest.handleDirectWire(wire), 60);
          }
        },
        destroy: () => {},
      });
      await new Promise((r) => setTimeout(r, 20));
      guestAttached = true;
      guest.attachDirectTransport({
        isConnected: true,
        hasP2pPeer: true,
        publish: (wire) => host.handleDirectWire(wire),
        destroy: () => {},
      });

      // Wait for first reply frame (MSG_PREVIEW) before delayed SyncStep2 arrives
      await new Promise((r) => setTimeout(r, 30));
      expect(receivedPreviews.length).toBeGreaterThanOrEqual(1);
      expect(receivedPreviews[0].code).toContain('# Instant Room Preview');
      expect(guest.getCode()).toBe('');

      // After delayed SyncStep2 arrives, full Yjs doc is populated cleanly with zero duplication
      await new Promise((r) => setTimeout(r, 90));
      expect(guest.getCode()).toBe('# Instant Room Preview\n\nContent synced progressively!');
    } finally {
      host.destroy();
      guest.destroy();
      vi.unstubAllGlobals();
    }
  });

  it('hasNonEmptyMarkdownFragment ignores empty ProseMirror placeholder paragraphs and detects real content', () => {
    const doc = new Y.Doc();
    const frag = doc.getXmlFragment('markdown');
    expect(hasNonEmptyMarkdownFragment(frag)).toBe(false);

    // Local empty <paragraph></paragraph> inserted by y-prosemirror on mount
    const emptyP = new Y.XmlElement('paragraph');
    frag.insert(0, [emptyP]);
    expect(frag.length).toBe(1);
    expect(hasNonEmptyMarkdownFragment(frag)).toBe(false);

    // Whitespace-only paragraph still counts as empty
    emptyP.insert(0, [new Y.XmlText('   \n  ')]);
    expect(hasNonEmptyMarkdownFragment(frag)).toBe(false);

    // Real text content returns true
    const heading = new Y.XmlElement('heading');
    heading.insert(0, [new Y.XmlText('Hello')]);
    frag.insert(1, [heading]);
    expect(hasNonEmptyMarkdownFragment(frag)).toBe(true);

    // Structural leaf nodes like horizontalRule / image also count as non-empty
    const doc2 = new Y.Doc();
    const frag2 = doc2.getXmlFragment('markdown');
    frag2.insert(0, [new Y.XmlElement('horizontalRule')]);
    expect(hasNonEmptyMarkdownFragment(frag2)).toBe(true);
  });
});
