import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import { IndexeddbPersistence } from 'y-indexeddb';
import { decryptBytes, encryptBytes } from './crypto';
import { MqttRelayTransport } from './mqttTransport';
import type {
  ConsoleEntry,
  Language,
  PeerUser,
  SharedOutputMeta,
  SharedOutputSnapshot,
  SyncState,
} from '../types';

export const MSG_SYNC = 0;
export const MSG_AWARENESS = 1;
export const MSG_QUERY_AWARENESS = 2;

const TOPIC_PREFIX = 'coding-pages/v1/room/';
const REMOTE_ORIGIN = 'collab-remote';
const AWARENESS_HEARTBEAT_MS = 20_000;
const PEER_STALE_TIMEOUT_MS = 45_000;
const MAX_SHARED_OUTPUT_ENTRIES = 500;

export const EMPTY_OUTPUT_META: SharedOutputMeta = {
  runToken: null,
  runnerName: null,
  runnerColor: null,
  language: null,
  status: 'idle',
  durationMs: null,
};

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
  replies?: Uint8Array[];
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
        const reply = encoding.toUint8Array(encoder);
        return { reply, replies: [reply] };
      }
      return {};
    }

    case MSG_AWARENESS: {
      const update = decoding.readVarUint8Array(decoder);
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
        // Ignore parse issues; applyAwarenessUpdate validates
      }
      awarenessProtocol.applyAwarenessUpdate(awareness, update, origin);
      return { awarenessClientIds: clientIds };
    }

    case MSG_QUERY_AWARENESS: {
      const awarenessReply = encodeAwarenessMessage(awareness, [doc.clientID]);
      const syncReply = encodeSyncStep1Message(doc);
      return {
        reply: awarenessReply,
        replies: [awarenessReply, syncReply],
      };
    }

    default:
      return {};
  }
}

export interface CollabSessionOptions {
  roomId: string;
  userName: string;
  userColor: string;
  roomKey?: CryptoKey | null;
  requireEncryption?: boolean;
  enableNetwork?: boolean;
  onSyncStateChange?: (state: SyncState) => void;
  onPeersChange?: (peers: PeerUser[]) => void;
  onLanguageChange?: (lang: Language) => void;
  onOutputChange?: (snapshot: SharedOutputSnapshot) => void;
}

export class CollabSession {
  readonly roomId: string;
  readonly doc: Y.Doc;
  readonly yText: Y.Text;
  readonly yMeta: Y.Map<string>;
  readonly yOutput: Y.Array<ConsoleEntry>;
  readonly yOutputMeta: Y.Map<unknown>;
  readonly awareness: awarenessProtocol.Awareness;
  readonly undoManager: Y.UndoManager;
  readonly indexeddbReady: Promise<void>;

  private roomKey: CryptoKey | null;
  private readonly requireEncryption: boolean;
  private indexeddb: IndexeddbPersistence | null = null;
  private channel: BroadcastChannel | null = null;
  private relay: MqttRelayTransport | null = null;
  private relayConnected = false;
  private peerLastSeen = new Map<number, number>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private retrySyncTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribers: Array<() => void> = [];
  private destroyed = false;

  private readonly onSyncStateChange?: (state: SyncState) => void;
  private readonly onPeersChange?: (peers: PeerUser[]) => void;
  private readonly onLanguageChange?: (lang: Language) => void;
  private readonly onOutputChange?: (snapshot: SharedOutputSnapshot) => void;

  constructor(options: CollabSessionOptions) {
    this.roomId = options.roomId;
    this.roomKey = options.roomKey ?? null;
    this.requireEncryption = options.requireEncryption ?? true;
    this.onSyncStateChange = options.onSyncStateChange;
    this.onPeersChange = options.onPeersChange;
    this.onLanguageChange = options.onLanguageChange;
    this.onOutputChange = options.onOutputChange;

    this.doc = new Y.Doc();
    this.yText = this.doc.getText('codemirror');
    this.yMeta = this.doc.getMap<string>('meta');
    this.yOutput = this.doc.getArray<ConsoleEntry>('output');
    this.yOutputMeta = this.doc.getMap<unknown>('outputMeta');
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.undoManager = new Y.UndoManager(this.yText);

    this.awareness.setLocalStateField('user', {
      name: options.userName,
      color: options.userColor,
      colorLight: `${options.userColor}33`,
    });

    // 1. Local IndexedDB persistence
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

    // Observe shared console output & run telemetry synced across peers
    const handleOutputChange = () => {
      this.emitOutput();
    };
    this.yOutput.observe(handleOutputChange);
    this.yOutputMeta.observe(handleOutputChange);
    this.unsubscribers.push(() => {
      this.yOutput.unobserve(handleOutputChange);
      this.yOutputMeta.unobserve(handleOutputChange);
    });

    // Broadcast local Y.Doc updates to BroadcastChannel + MQTT WSS relay
    const handleDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE_ORIGIN || this.destroyed) return;
      this.broadcast(encodeDocUpdateMessage(update));
    };
    this.doc.on('update', handleDocUpdate);
    this.unsubscribers.push(() => this.doc.off('update', handleDocUpdate));

    // Broadcast local Awareness changes & notify UI
    const handleAwarenessUpdate = (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      const now = Date.now();
      for (const cid of [...added, ...updated]) {
        if (cid !== this.doc.clientID) {
          this.peerLastSeen.set(cid, now);
        }
      }
      for (const cid of removed) {
        this.peerLastSeen.delete(cid);
      }
      this.emitPeers();
      if (origin === REMOTE_ORIGIN || this.destroyed) return;
      const changedClients = [...added, ...updated, ...removed];
      if (changedClients.length > 0) {
        this.broadcast(encodeAwarenessMessage(this.awareness, changedClients));
      }
    };
    this.awareness.on('update', handleAwarenessUpdate);
    this.unsubscribers.push(() => this.awareness.off('update', handleAwarenessUpdate));

    // 2. Same-browser instant tab sync via BroadcastChannel
    this.setupBroadcastChannel();

    // 3. Cross-device / cross-network real-time sync via MQTT over WSS (AES-256-GCM E2EE)
    if (options.enableNetwork !== false) {
      this.setupMqttRelay();
    } else {
      this.onSyncStateChange?.('local');
    }

    // Periodic awareness heartbeat + stale-peer cleanup
    if (options.enableNetwork !== false && typeof setInterval !== 'undefined') {
      this.heartbeatTimer = setInterval(() => {
        if (this.destroyed || !this.canTransmit()) return;
        this.pruneStalePeers();
        this.broadcast(encodeAwarenessMessage(this.awareness, [this.doc.clientID]));
      }, AWARENESS_HEARTBEAT_MS);
    }

    if (typeof window !== 'undefined') {
      const handleUnload = () => {
        awarenessProtocol.removeAwarenessStates(
          this.awareness,
          [this.doc.clientID],
          'window-unload',
        );
      };
      const handleOnline = () => this.updateSyncState();
      const handleOffline = () => this.updateSyncState();
      window.addEventListener('beforeunload', handleUnload);
      window.addEventListener('pagehide', handleUnload);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      this.unsubscribers.push(() => {
        window.removeEventListener('beforeunload', handleUnload);
        window.removeEventListener('pagehide', handleUnload);
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      });
    }

    this.emitPeers();
  }

  private canTransmit(): boolean {
    return !this.requireEncryption || this.roomKey !== null;
  }

  setRoomKey(key: CryptoKey | null): void {
    if (this.destroyed) return;
    const hadKey = this.roomKey !== null;
    this.roomKey = key;

    if (key) {
      // Immediately initiate encrypted sync handshake once unlocked or rotated
      this.initiateHandshake();
      if (!hadKey && this.retrySyncTimer) {
        clearTimeout(this.retrySyncTimer);
      }
      this.retrySyncTimer = setTimeout(() => {
        if (!this.destroyed && this.roomKey && this.peerLastSeen.size === 0) {
          this.initiateHandshake();
        }
      }, 1200);
    } else {
      // Revoked: clear remote peers immediately
      const remoteIds = Array.from(this.peerLastSeen.keys());
      if (remoteIds.length > 0) {
        awarenessProtocol.removeAwarenessStates(this.awareness, remoteIds, REMOTE_ORIGIN);
      }
    }
  }

  private async encodeWire(plaintext: Uint8Array): Promise<Uint8Array | null> {
    if (this.requireEncryption) {
      if (!this.roomKey) return null;
      return encryptBytes(this.roomKey, plaintext);
    }
    return this.roomKey ? encryptBytes(this.roomKey, plaintext) : plaintext;
  }

  private async decodeWire(wire: Uint8Array): Promise<Uint8Array | null> {
    if (this.requireEncryption) {
      if (!this.roomKey) return null;
      return decryptBytes(this.roomKey, wire);
    }
    return this.roomKey ? decryptBytes(this.roomKey, wire) : wire;
  }

  private setupBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const channel = new BroadcastChannel(`coding-pages:room:${this.roomId}`);
      this.channel = channel;

      channel.onmessage = (event: MessageEvent<Uint8Array>) => {
        if (this.destroyed || !(event.data instanceof Uint8Array)) return;
        void this.handleIncomingWire(event.data, 'channel');
      };

      if (this.canTransmit()) {
        this.initiateHandshake();
      }
    } catch {
      // BroadcastChannel unavailable in restricted contexts
    }
  }

  private setupMqttRelay(): void {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.onSyncStateChange?.('offline');
    } else {
      this.onSyncStateChange?.('connecting');
    }

    this.relay = new MqttRelayTransport({
      topic: `${TOPIC_PREFIX}${this.roomId}`,
      senderId: this.doc.clientID,
      onConnected: () => {
        if (this.destroyed) return;
        this.relayConnected = true;
        this.updateSyncState();
        if (this.canTransmit()) {
          this.initiateHandshake();
          if (this.retrySyncTimer) clearTimeout(this.retrySyncTimer);
          this.retrySyncTimer = setTimeout(() => {
            if (!this.destroyed && this.relayConnected && this.canTransmit() && this.peerLastSeen.size === 0) {
              this.initiateHandshake();
            }
          }, 1200);
        }
      },
      onDisconnected: () => {
        if (this.destroyed) return;
        this.relayConnected = false;
        this.updateSyncState();
      },
      onMessage: (payload) => {
        if (this.destroyed) return;
        void this.handleIncomingWire(payload, 'relay');
      },
    });
  }

  private async handleIncomingWire(
    wire: Uint8Array,
    source: 'channel' | 'relay',
  ): Promise<void> {
    if (this.destroyed || !this.canTransmit()) return;
    const plain = await this.decodeWire(wire);
    if (!plain || this.destroyed) return;

    const result = processCollabMessage(plain, this.doc, this.awareness, REMOTE_ORIGIN);
    if (!result.replies) return;

    for (const reply of result.replies) {
      const encoded = await this.encodeWire(reply);
      if (!encoded || this.destroyed) continue;
      if (source === 'channel') {
        try {
          this.channel?.postMessage(encoded);
        } catch {
          // ignore
        }
      } else {
        this.relay?.publish(encoded);
      }
    }
  }

  private initiateHandshake(): void {
    if (!this.canTransmit()) return;
    this.broadcast(encodeSyncStep1Message(this.doc));
    this.broadcast(encodeAwarenessMessage(this.awareness, [this.doc.clientID]));
    this.broadcast(encodeQueryAwarenessMessage());
  }

  private pruneStalePeers(): void {
    const cutoff = Date.now() - PEER_STALE_TIMEOUT_MS;
    const stale: number[] = [];
    this.peerLastSeen.forEach((lastSeen, clientId) => {
      if (lastSeen < cutoff && clientId !== this.doc.clientID) {
        stale.push(clientId);
      }
    });
    if (stale.length > 0) {
      awarenessProtocol.removeAwarenessStates(this.awareness, stale, REMOTE_ORIGIN);
    }
  }

  private updateSyncState(): void {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.onSyncStateChange?.('offline');
      return;
    }
    if (this.relayConnected) {
      this.onSyncStateChange?.('connected');
    } else if (this.relay) {
      this.onSyncStateChange?.('connecting');
    } else {
      this.onSyncStateChange?.('local');
    }
  }

  private broadcast(msg: Uint8Array): void {
    if (!this.canTransmit() || this.destroyed) return;
    void this.encodeWire(msg).then((encoded) => {
      if (!encoded || this.destroyed) return;
      if (this.channel) {
        try {
          this.channel.postMessage(encoded);
        } catch {
          // Ignore closed channel
        }
      }
      if (this.relay) {
        this.relay.publish(encoded);
      }
    });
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

  getOutputSnapshot(): SharedOutputSnapshot {
    const rawLang = this.yOutputMeta.get('language');
    const rawStatus = this.yOutputMeta.get('status');
    const rawDuration = this.yOutputMeta.get('durationMs');
    const meta: SharedOutputMeta = {
      runToken: typeof this.yOutputMeta.get('runToken') === 'string'
        ? (this.yOutputMeta.get('runToken') as string)
        : null,
      runnerName: typeof this.yOutputMeta.get('runnerName') === 'string'
        ? (this.yOutputMeta.get('runnerName') as string)
        : null,
      runnerColor: typeof this.yOutputMeta.get('runnerColor') === 'string'
        ? (this.yOutputMeta.get('runnerColor') as string)
        : null,
      language: typeof rawLang === 'string' && isSupportedLanguage(rawLang) ? rawLang : null,
      status:
        rawStatus === 'running' ||
        rawStatus === 'ok' ||
        rawStatus === 'error' ||
        rawStatus === 'aborted'
          ? rawStatus
          : 'idle',
      durationMs: typeof rawDuration === 'number' ? rawDuration : null,
    };
    return {
      entries: this.yOutput.toArray(),
      meta,
    };
  }

  private emitOutput(): void {
    this.onOutputChange?.(this.getOutputSnapshot());
  }

  startSharedRun(params: { runnerName: string; runnerColor: string; language: Language }): string {
    const runToken = `${this.doc.clientID}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.doc.transact(() => {
      if (this.yOutput.length > 0) {
        this.yOutput.delete(0, this.yOutput.length);
      }
      this.yOutputMeta.set('runToken', runToken);
      this.yOutputMeta.set('runnerName', params.runnerName);
      this.yOutputMeta.set('runnerColor', params.runnerColor);
      this.yOutputMeta.set('language', params.language);
      this.yOutputMeta.set('status', 'running');
      this.yOutputMeta.set('durationMs', null);
    });
    return runToken;
  }

  appendSharedOutput(entry: ConsoleEntry, expectedRunToken?: string): void {
    if (expectedRunToken && this.yOutputMeta.get('runToken') !== expectedRunToken) {
      return;
    }
    this.doc.transact(() => {
      if (this.yOutput.length >= MAX_SHARED_OUTPUT_ENTRIES) {
        this.yOutput.delete(0, this.yOutput.length - MAX_SHARED_OUTPUT_ENTRIES + 1);
      }
      this.yOutput.push([entry]);
    });
  }

  finishSharedRun(
    result: { ok: boolean; durationMs: number; aborted?: boolean },
    expectedRunToken?: string,
  ): void {
    if (expectedRunToken && this.yOutputMeta.get('runToken') !== expectedRunToken) {
      return;
    }
    this.doc.transact(() => {
      this.yOutputMeta.set(
        'status',
        result.aborted ? 'aborted' : result.ok ? 'ok' : 'error',
      );
      this.yOutputMeta.set('durationMs', result.durationMs);
    });
  }

  clearSharedOutput(): void {
    this.doc.transact(() => {
      if (this.yOutput.length > 0) {
        this.yOutput.delete(0, this.yOutput.length);
      }
      this.yOutputMeta.set('runToken', null);
      this.yOutputMeta.set('runnerName', null);
      this.yOutputMeta.set('runnerColor', null);
      this.yOutputMeta.set('status', 'idle');
      this.yOutputMeta.set('durationMs', null);
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.retrySyncTimer) {
      clearTimeout(this.retrySyncTimer);
      this.retrySyncTimer = null;
    }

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

    if (this.relay) {
      this.relay.destroy();
      this.relay = null;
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
