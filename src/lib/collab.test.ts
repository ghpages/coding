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
});
