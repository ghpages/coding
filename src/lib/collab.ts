import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import { IndexeddbPersistence } from 'y-indexeddb';
import { joinRoom, type Room } from 'trystero';
import type { Language, PeerUser, SyncState } from '../types';

export const MSG_SYNC = 0;
export const MSG_AWARENESS = 1;
export const MSG_QUERY_AWARENESS = 2;

const APP_ID = 'coding-pages-yjs-v1';
const REMOTE_ORIGIN = 'collab-remote';

function isSupportedLanguage(value: string | undefined): value is Language {
  return (
    value === 'javascript' ||
    value === 'typescript' ||
    value === 'python' ||
    value === 'kotlin' ||
    value === 'dart'
  );
}

export function encodeSyncStep1Message(doc: Y.Doc): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  syncProtocol.writeSyncStep1(encoder, doc);
  return encoding.toUint8Array(encoder);
}

export function encodeDocUpdateMessage(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

export function encodeAwarenessMessage(
  awareness: awarenessProtocol.Awareness,
  clients: number[],
): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_AWARENESS);
  encoding.writeVarUint8Array(
    encoder,
    awarenessProtocol.encodeAwarenessUpdate(awareness, clients),
  );
  return encoding.toUint8Array(encoder);
}

export function encodeQueryAwarenessMessage(): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_QUERY_AWARENESS);
  return encoding.toUint8Array(encoder);
}

export interface IncomingMessageResult {
  reply?: Uint8Array;
  awarenessClientIds?: number[];
}

export function processCollabMessage(
  data: Uint8Array,
  doc: Y.Doc,
  awareness: awarenessProtocol.Awareness,
  origin: unknown = REMOTE_ORIGIN,
): IncomingMessageResult {
  if (data.byteLength === 0) return {};
  const decoder = decoding.createDecoder(data);
  const messageType = decoding.readVarUint(decoder);

  switch (messageType) {
    case MSG_SYNC: {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_SYNC);
      syncProtocol.readSyncMessage(decoder, encoder, doc, origin);
      if (encoding.length(encoder) > 1) {
        return { reply: encoding.toUint8Array(encoder) };
      }
      return {};
    }

    case MSG_AWARENESS: {
      const update = decoding.readVarUint8Array(decoder);
      // Extract client IDs before applying so caller can map peerId -> clientIds
      const clientIds: number[] = [];
      try {
        const inner = decoding.createDecoder(update);
        const len = decoding.readVarUint(inner);
        for (let i = 0; i < len; i++) {
          const clientId = decoding.readVarUint(inner);
          decoding.readVarUint(inner); // clock
          decoding.readVarString(inner); // state json
          clientIds.push(clientId);
        }
      } catch {
        // Ignore parse issues; applyAwarenessUpdate will handle validation
      }
      awarenessProtocol.applyAwarenessUpdate(awareness, update, origin);
      return { awarenessClientIds: clientIds };
    }

    case MSG_QUERY_AWARENESS: {
      const clients = Array.from(awareness.getStates().keys());
      return { reply: encodeAwarenessMessage(awareness, clients) };
    }

    default:
      return {};
  }
}

export interface CollabSessionOptions {
  roomId: string;
  userName: string;
  userColor: string;
  enableNetwork?: boolean;
  onSyncStateChange?: (state: SyncState) => void;
  onPeersChange?: (peers: PeerUser[]) => void;
  onLanguageChange?: (lang: Language) => void;
}

export class CollabSession {
  readonly roomId: string;
  readonly doc: Y.Doc;
  readonly yText: Y.Text;
  readonly yMeta: Y.Map<string>;
  readonly awareness: awarenessProtocol.Awareness;
  readonly undoManager: Y.UndoManager;
  readonly indexeddbReady: Promise<void>;

  private indexeddb: IndexeddbPersistence | null = null;
  private channel: BroadcastChannel | null = null;
  private room: Room | null = null;
  private sendMsg: ((data: Uint8Array, target?: string | null) => void) | null = null;
  private peerToClientIds = new Map<string, Set<number>>();
  private connectedPeerIds = new Set<string>();
  private unsubscribers: Array<() => void> = [];
  private destroyed = false;

  private readonly onSyncStateChange?: (state: SyncState) => void;
  private readonly onPeersChange?: (peers: PeerUser[]) => void;
  private readonly onLanguageChange?: (lang: Language) => void;

  constructor(options: CollabSessionOptions) {
    this.roomId = options.roomId;
    this.onSyncStateChange = options.onSyncStateChange;
    this.onPeersChange = options.onPeersChange;
    this.onLanguageChange = options.onLanguageChange;

    this.doc = new Y.Doc();
    this.yText = this.doc.getText('codemirror');
    this.yMeta = this.doc.getMap<string>('meta');
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.undoManager = new Y.UndoManager(this.yText);

    this.awareness.setLocalStateField('user', {
      name: options.userName,
      color: options.userColor,
      colorLight: `${options.userColor}33`,
    });

    // Local IndexedDB persistence
    if (typeof indexedDB !== 'undefined') {
      this.indexeddb = new IndexeddbPersistence(`coding-pages:${this.roomId}`, this.doc);
      this.indexeddbReady = this.indexeddb.whenSynced.then(() => undefined);
    } else {
      this.indexeddbReady = Promise.resolve();
    }

    // Observe language metadata synced across peers
    const handleMetaChange = () => {
      const lang = this.yMeta.get('language');
      if (isSupportedLanguage(lang)) {
        this.onLanguageChange?.(lang);
      }
    };
    this.yMeta.observe(handleMetaChange);
    this.unsubscribers.push(() => this.yMeta.unobserve(handleMetaChange));

    // Broadcast local Y.Doc updates to BroadcastChannel + WebRTC peers
    const handleDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE_ORIGIN || this.destroyed) return;
      const msg = encodeDocUpdateMessage(update);
      this.broadcast(msg);
    };
    this.doc.on('update', handleDocUpdate);
    this.unsubscribers.push(() => this.doc.off('update', handleDocUpdate));

    // Broadcast local Awareness changes & notify UI
    const handleAwarenessUpdate = (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      this.emitPeers();
      if (origin === REMOTE_ORIGIN || this.destroyed) return;
      const changedClients = [...added, ...updated, ...removed];
      if (changedClients.length > 0) {
        this.broadcast(encodeAwarenessMessage(this.awareness, changedClients));
      }
    };
    this.awareness.on('update', handleAwarenessUpdate);
    this.unsubscribers.push(() => this.awareness.off('update', handleAwarenessUpdate));

    // Same-browser tab sync via BroadcastChannel
    this.setupBroadcastChannel();

    // Cross-device serverless P2P sync via Trystero (WebRTC over Nostr relays)
    if (options.enableNetwork !== false) {
      this.setupTrystero();
    } else {
      this.onSyncStateChange?.('local');
    }

    // Clean up local awareness on tab close
    const handleBeforeUnload = () => {
      awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'window-unload');
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', handleBeforeUnload);
      this.unsubscribers.push(() => window.removeEventListener('beforeunload', handleBeforeUnload));
    }

    this.emitPeers();
  }

  private setupBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const channel = new BroadcastChannel(`coding-pages:room:${this.roomId}`);
      this.channel = channel;

      channel.onmessage = (event: MessageEvent<Uint8Array>) => {
        if (this.destroyed || !(event.data instanceof Uint8Array)) return;
        const result = processCollabMessage(event.data, this.doc, this.awareness, REMOTE_ORIGIN);
        if (result.reply) {
          channel.postMessage(result.reply);
        }
      };

      // Initiate sync with any already-open tabs for the same room
      channel.postMessage(encodeSyncStep1Message(this.doc));
      channel.postMessage(encodeAwarenessMessage(this.awareness, [this.doc.clientID]));
      channel.postMessage(encodeQueryAwarenessMessage());
    } catch {
      // BroadcastChannel unavailable in restricted contexts
    }
  }

  private setupTrystero(): void {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.onSyncStateChange?.('offline');
    } else {
      this.onSyncStateChange?.('connecting');
    }

    try {
      const room = joinRoom({ appId: APP_ID }, this.roomId);
      this.room = room;

      const wireAction = room.makeAction<Uint8Array>('yjs');
      this.sendMsg = (data: Uint8Array, target?: string | null) => {
        if (this.destroyed) return;
        const sendPromise = target
          ? wireAction.send(data, { target })
          : wireAction.send(data);
        sendPromise.catch(() => {
          // Ignore transient disconnect errors during send
        });
      };

      const unsubMessage = wireAction.onMessage((raw, context) => {
        if (this.destroyed) return;
        const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer);
        const result = processCollabMessage(bytes, this.doc, this.awareness, REMOTE_ORIGIN);

        if (result.awarenessClientIds && result.awarenessClientIds.length > 0) {
          let set = this.peerToClientIds.get(context.peerId);
          if (!set) {
            set = new Set();
            this.peerToClientIds.set(context.peerId, set);
          }
          for (const cid of result.awarenessClientIds) {
            if (cid !== this.doc.clientID) {
              set.add(cid);
            }
          }
        }

        if (result.reply) {
          this.sendMsg?.(result.reply, context.peerId);
        }
      });

      const unsubJoin = room.onPeerJoin(({ peerId }) => {
        if (this.destroyed) return;
        this.connectedPeerIds.add(peerId);
        this.updateSyncState();
        // Perform Yjs SyncStep1 + share our awareness with the newly joined peer
        this.sendMsg?.(encodeSyncStep1Message(this.doc), peerId);
        this.sendMsg?.(encodeAwarenessMessage(this.awareness, [this.doc.clientID]), peerId);
        this.sendMsg?.(encodeQueryAwarenessMessage(), peerId);
      });

      const unsubLeave = room.onPeerLeave(({ peerId }) => {
        if (this.destroyed) return;
        this.connectedPeerIds.delete(peerId);
        const clientIds = this.peerToClientIds.get(peerId);
        if (clientIds && clientIds.size > 0) {
          awarenessProtocol.removeAwarenessStates(
            this.awareness,
            Array.from(clientIds),
            REMOTE_ORIGIN,
          );
          this.peerToClientIds.delete(peerId);
        }
        this.updateSyncState();
      });

      const unsubError = room.onError(() => {
        if (this.destroyed) return;
        this.updateSyncState();
      });

      room.ready
        .then(() => {
          if (!this.destroyed) {
            this.updateSyncState();
          }
        })
        .catch(() => {
          if (!this.destroyed) {
            this.onSyncStateChange?.('local');
          }
        });

      this.unsubscribers.push(unsubMessage, unsubJoin, unsubLeave, unsubError);
    } catch {
      this.onSyncStateChange?.('local');
    }
  }

  private updateSyncState(): void {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.onSyncStateChange?.('offline');
      return;
    }
    if (this.connectedPeerIds.size > 0) {
      this.onSyncStateChange?.('connected');
    } else {
      this.onSyncStateChange?.('local');
    }
  }

  private broadcast(msg: Uint8Array): void {
    if (this.channel) {
      try {
        this.channel.postMessage(msg);
      } catch {
        // Ignore closed channel
      }
    }
    if (this.sendMsg && this.connectedPeerIds.size > 0) {
      this.sendMsg(msg);
    }
  }

  private emitPeers(): void {
    const peers: PeerUser[] = [];
    this.awareness.getStates().forEach((state, clientId) => {
      const user = state?.user as { name?: string; color?: string } | undefined;
      if (user?.name && user?.color) {
        peers.push({
          clientId,
          name: user.name,
          color: user.color,
          isSelf: clientId === this.doc.clientID,
        });
      }
    });
    // Keep self first for predictable UI order
    peers.sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || a.clientId - b.clientId);
    this.onPeersChange?.(peers);
  }

  updateLocalUser(name: string, color: string): void {
    this.awareness.setLocalStateField('user', {
      name,
      color,
      colorLight: `${color}33`,
    });
  }

  setLanguage(lang: Language): void {
    if (this.yMeta.get('language') !== lang) {
      this.doc.transact(() => {
        this.yMeta.set('language', lang);
      });
    }
  }

  getLanguage(): Language | null {
    const lang = this.yMeta.get('language');
    if (isSupportedLanguage(lang)) {
      return lang;
    }
    return null;
  }

  seedIfEmpty(initialCode: string, initialLanguage: Language): void {
    this.doc.transact(() => {
      if (this.yText.length === 0) {
        this.yText.insert(0, initialCode);
      }
      if (!this.yMeta.has('language')) {
        this.yMeta.set('language', initialLanguage);
      }
    });
  }

  replaceContent(code: string, lang: Language): void {
    this.doc.transact(() => {
      this.yText.delete(0, this.yText.length);
      this.yText.insert(0, code);
      this.yMeta.set('language', lang);
    });
  }

  getCode(): string {
    return this.yText.toString();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'session-destroy');
    for (const unsub of this.unsubscribers) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    this.unsubscribers = [];

    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }

    if (this.room) {
      this.room.leave().catch(() => undefined);
      this.room = null;
    }

    if (this.indexeddb) {
      this.indexeddb.destroy().catch(() => undefined);
      this.indexeddb = null;
    }

    this.undoManager.destroy();
    this.awareness.destroy();
    this.doc.destroy();
  }
}
