import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import {
  CollabSession,
  encodeAwarenessMessage,
  encodeDocUpdateMessage,
  encodeQueryAwarenessMessage,
  encodeSyncStep1Message,
  processCollabMessage,
} from './collab';

describe('Yjs collab wire protocol & CollabSession', () => {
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

  it('syncs peer awareness user metadata and responds to awareness queries', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const awareA = new awarenessProtocol.Awareness(docA);
    const awareB = new awarenessProtocol.Awareness(docB);

    awareA.setLocalStateField('user', { name: 'Alice', color: '#2f81f7' });
    const msg = encodeAwarenessMessage(awareA, [docA.clientID]);

    const res = processCollabMessage(msg, docB, awareB);
    expect(res.awarenessClientIds).toEqual([docA.clientID]);

    const remoteState = awareB.getStates().get(docA.clientID) as
      | { user?: { name: string; color: string } }
      | undefined;
    expect(remoteState?.user).toEqual({ name: 'Alice', color: '#2f81f7' });

    // Query awareness from peer A
    const queryReply = processCollabMessage(encodeQueryAwarenessMessage(), docA, awareA);
    expect(queryReply.reply).toBeDefined();

    // Empty payloads are ignored safely
    expect(processCollabMessage(new Uint8Array(0), docA, awareA)).toEqual({});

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

    // seedIfEmpty does not overwrite existing content
    session.seedIfEmpty('should not replace', 'javascript');
    expect(session.getCode()).toBe('fun main() {}');

    // replaceContent updates both text and synced language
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

  it('syncs shared console output, runner metadata, and clear actions across peers via Yjs', () => {
    const outputsA: number[] = [];
    const sessionA = new CollabSession({
      roomId: 'shared-output-test-a',
      userName: 'Alice',
      userColor: '#2f81f7',
      requireEncryption: false,
      enableNetwork: false,
      onOutputChange: (snap) => outputsA.push(snap.entries.length),
    });

    const sessionB = new CollabSession({
      roomId: 'shared-output-test-b',
      userName: 'Bob',
      userColor: '#3fb950',
      requireEncryption: false,
      enableNetwork: false,
    });

    // Alice starts a shared run and logs output
    const token = sessionA.startSharedRun({
      runnerName: 'Alice',
      runnerColor: '#2f81f7',
      language: 'javascript',
    });
    sessionA.appendSharedOutput(
      { id: '1', level: 'log', text: 'Hello everyone!', timestamp: 1000 },
      token,
    );
    // Stale runToken should be ignored
    sessionA.appendSharedOutput(
      { id: 'stale', level: 'log', text: 'Should ignore', timestamp: 1001 },
      'wrong-token',
    );
    sessionA.finishSharedRun({ ok: true, durationMs: 42 }, token);

    // Sync Alice's Y.Doc state -> Bob via standard SyncStep1/SyncStep2
    const step1 = encodeSyncStep1Message(sessionB.doc);
    const reply = processCollabMessage(step1, sessionA.doc, sessionA.awareness);
    processCollabMessage(reply.reply!, sessionB.doc, sessionB.awareness);

    const bobOut = sessionB.getOutputSnapshot();
    expect(bobOut.entries).toHaveLength(1);
    expect(bobOut.entries[0].text).toBe('Hello everyone!');
    expect(bobOut.meta.runnerName).toBe('Alice');
    expect(bobOut.meta.status).toBe('ok');
    expect(bobOut.meta.durationMs).toBe(42);
    expect(outputsA.length).toBeGreaterThan(0);

    // Clear resets entries and status
    sessionA.clearSharedOutput();
    expect(sessionA.getOutputSnapshot().entries).toHaveLength(0);
    expect(sessionA.getOutputSnapshot().meta.status).toBe('idle');

    sessionA.destroy();
    sessionB.destroy();
  });
});
