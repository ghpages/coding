import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import {
  decryptBytes,
  deriveOpaqueTopic,
  encryptBytes,
  extractPacketIvKey,
  importRoomKey,
} from '../../src/lib/crypto';
import { MqttRelayTransport } from '../../src/lib/mqttTransport';

// 4-byte wire discriminator matching coding-pages MqttWebRtcTransport ("DAT\x01")
const MAGIC_DAT = [0x44, 0x41, 0x54, 0x01] as const;

function encodeMqttDataFrame(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + payload.byteLength);
  out.set(MAGIC_DAT, 0);
  out.set(payload, 4);
  return out;
}

function decodeMqttDataFrame(raw: Uint8Array): Uint8Array | null {
  if (
    raw.byteLength > 4 &&
    raw[0] === MAGIC_DAT[0] &&
    raw[1] === MAGIC_DAT[1] &&
    raw[2] === MAGIC_DAT[2] &&
    raw[3] === MAGIC_DAT[3]
  ) {
    return raw.subarray(4);
  }
  return null;
}
import { applyMinimalYTextDiff } from './textDiff';
import type { CodingPagesLanguage } from './roomUrl';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;
const MSG_QUERY_AWARENESS = 2;

const REMOTE_ORIGIN = 'vscode-collab-remote';
const LOCAL_ORIGIN = 'vscode-local-edit';
const MAX_SEEN_IVS = 2_048;
const AWARENESS_HEARTBEAT_MS = 20_000;
const PEER_STALE_TIMEOUT_MS = 45_000;

export type BridgeConnectionState = 'connecting' | 'connected' | 'disconnected';

export interface RemotePeerCursor {
  clientId: number;
  name: string;
  color: string;
  anchorOffset: number | null;
  headOffset: number | null;
}

export interface BridgeTransport {
  readonly isConnected: boolean;
  publish(payload: Uint8Array): void;
  destroy(): void;
}

export interface BridgeTransportFactoryParams {
  topic: string;
  senderId: number;
  onConnected: () => void;
  onDisconnected: () => void;
  onMessage: (payload: Uint8Array) => void;
}

export interface IncrementalTextChange {
  offset: number;
  deleteCount: number;
  insertText: string;
}

export interface VsCodeCollabBridgeOptions {
  roomId: string;
  roomKeyB64: string;
  userName: string;
  userColor: string;
  language: CodingPagesLanguage;
  filename: string;
  /** Initial file text to seed if hosting a new room */
  initialText?: string;
  /** True when hosting a new room from a local file; false when joining an existing remote room */
  isHost: boolean;
  onRemoteTextChange?: (nextText: string) => void;
  onPeersChange?: (peers: RemotePeerCursor[]) => void;
  onConnectionStateChange?: (state: BridgeConnectionState) => void;
  /** Optional custom transport factory for unit/integration tests */
  createTransport?: (params: BridgeTransportFactoryParams) => BridgeTransport;
}

/**
 * Headless Yjs + AES-256-GCM E2EE MQTT bridge that speaks the exact wire protocol of
 * coding-pages browser peers, enabling native VS Code local-file live collaboration.
 */
export class VsCodeCollabBridge {
  readonly doc: Y.Doc;
  readonly yText: Y.Text;
  readonly yMeta: Y.Map<string>;
  readonly awareness: awarenessProtocol.Awareness;
  readonly roomId: string;
  readonly roomKeyB64: string;

  private readonly language: CodingPagesLanguage;
  private readonly filename: string;
  private readonly isHost: boolean;
  private readonly onRemoteTextChange?: (nextText: string) => void;
  private readonly onPeersChange?: (peers: RemotePeerCursor[]) => void;
  private readonly onConnectionStateChange?: (state: BridgeConnectionState) => void;
  private readonly createTransport?: (params: BridgeTransportFactoryParams) => BridgeTransport;

  private roomKey: CryptoKey | null = null;
  private transport: BridgeTransport | null = null;
  private seenIvs = new Set<string>();
  private peerLastSeen = new Map<number, number>();
  private lastQueryReplyAt = 0;
  private lastMissingSyncAt = 0;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private retrySyncTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  constructor(options: VsCodeCollabBridgeOptions) {
    this.roomId = options.roomId;
    this.roomKeyB64 = options.roomKeyB64;
    this.language = options.language;
    this.filename = options.filename;
    this.isHost = options.isHost;
    this.onRemoteTextChange = options.onRemoteTextChange;
    this.onPeersChange = options.onPeersChange;
    this.onConnectionStateChange = options.onConnectionStateChange;
    this.createTransport = options.createTransport;

    this.doc = new Y.Doc();
    this.yText = this.doc.getText('codemirror');
    this.yMeta = this.doc.getMap<string>('meta');
    this.awareness = new awarenessProtocol.Awareness(this.doc);

    const safeColor = /^#[0-9a-fA-F]{6}$/.test(options.userColor) ? options.userColor : '#2f81f7';
    this.awareness.setLocalStateField('user', {
      name: options.userName.trim().slice(0, 32) || 'VS Code',
      color: safeColor,
      colorLight: `${safeColor}33`,
    });

    if (this.isHost && typeof options.initialText === 'string') {
      this.doc.transact(() => {
        if (options.initialText) {
          this.yText.insert(0, options.initialText);
        }
        this.yMeta.set('language', this.language);
        this.yMeta.set('uploadedFilename', this.filename);
        if (this.language === 'markdown') {
          this.yMeta.set('mdAuthoritative', 'source');
          this.yMeta.set('sourceHost', 'vscode');
        }
      }, LOCAL_ORIGIN);
    }

    this.doc.on('update', this.handleDocUpdate);
    this.yText.observe(this.handleYTextObserve);
    this.awareness.on('update', this.handleAwarenessUpdate);
    this.awareness.on('change', this.handleAwarenessChange);
  }

  async connect(): Promise<void> {
    if (this.destroyed) return;
    this.onConnectionStateChange?.('connecting');

    const key = await importRoomKey(this.roomKeyB64);
    if (!key) {
      throw new Error('Invalid Coding Pages E2EE room key.');
    }
    this.roomKey = key;

    const topic = await deriveOpaqueTopic('room', this.roomId, this.roomKeyB64);
    if (this.destroyed) return;

    const factoryParams: BridgeTransportFactoryParams = {
      topic,
      senderId: this.doc.clientID,
      onConnected: () => {
        if (this.destroyed) return;
        this.onConnectionStateChange?.('connected');
        this.initiateHandshake();
        if (this.retrySyncTimer) clearTimeout(this.retrySyncTimer);
        this.retrySyncTimer = setTimeout(() => {
          if (!this.destroyed && this.transport?.isConnected && this.peerLastSeen.size === 0) {
            this.initiateHandshake();
          }
        }, 1200);
      },
      onDisconnected: () => {
        if (this.destroyed) return;
        this.onConnectionStateChange?.('disconnected');
      },
      onMessage: (payload) => {
        if (this.destroyed) return;
        void this.handleIncomingWire(payload);
      },
    };

    this.transport = this.createTransport
      ? this.createTransport(factoryParams)
      : (() => {
          const mqtt = new MqttRelayTransport({
            topic: factoryParams.topic,
            senderId: factoryParams.senderId,
            onConnected: () => factoryParams.onConnected(),
            onDisconnected: () => factoryParams.onDisconnected(),
            onMessage: (raw: Uint8Array) => {
              const data = decodeMqttDataFrame(raw);
              if (data) {
                factoryParams.onMessage(data);
              }
            },
          });
          return {
            get isConnected() {
              return mqtt.isConnected;
            },
            publish(payload: Uint8Array) {
              mqtt.publish(encodeMqttDataFrame(payload));
            },
            destroy() {
              mqtt.destroy();
            },
          };
        })();

    this.heartbeatTimer = setInterval(() => {
      if (this.destroyed) return;
      this.pruneStalePeers();
      if (this.transport?.isConnected) {
        const msg = this.encodeAwareness([this.doc.clientID]);
        void this.sendEncrypted(msg);
      }
    }, AWARENESS_HEARTBEAT_MS);
  }

  getText(): string {
    return this.yText.toString();
  }

  /**
   * Applies incremental VS Code TextDocumentContentChangeEvents into Y.Text.
   * Preserves CRDT convergence when local and remote users type simultaneously.
   */
  applyIncrementalLocalChanges(changes: IncrementalTextChange[]): void {
    if (this.destroyed || changes.length === 0) return;
    // VS Code emits changes relative to the pre-edit document; sort descending by offset
    // so earlier splices don't shift later offsets within the same transaction.
    const sorted = [...changes].sort((a, b) => b.offset - a.offset);
    this.doc.transact(() => {
      for (const ch of sorted) {
        const len = this.yText.length;
        const offset = Math.max(0, Math.min(ch.offset, len));
        const del = Math.max(0, Math.min(ch.deleteCount, len - offset));
        if (del > 0) this.yText.delete(offset, del);
        if (ch.insertText.length > 0) this.yText.insert(offset, ch.insertText);
      }
      if (this.language === 'markdown') {
        this.yMeta.set('mdAuthoritative', 'source');
        this.yMeta.set('sourceHost', 'vscode');
      }
    }, LOCAL_ORIGIN);
  }

  /**
   * Replaces Y.Text using a minimal prefix/suffix diff (fallback when incremental offsets are unavailable).
   */
  applyFullLocalText(nextText: string): void {
    if (this.destroyed) return;
    this.doc.transact(() => {
      const changed = applyMinimalYTextDiff(this.yText, nextText);
      if (changed && this.language === 'markdown') {
        this.yMeta.set('mdAuthoritative', 'source');
        this.yMeta.set('sourceHost', 'vscode');
      }
    }, LOCAL_ORIGIN);
  }

  setLocalCursor(anchorOffset: number, headOffset: number): void {
    if (this.destroyed) return;
    const len = this.yText.length;
    const anchor = Math.max(0, Math.min(anchorOffset, len));
    const head = Math.max(0, Math.min(headOffset, len));
    const anchorRel = Y.createRelativePositionFromTypeIndex(this.yText, anchor);
    const headRel = Y.createRelativePositionFromTypeIndex(this.yText, head);
    this.awareness.setLocalStateField('cursor', {
      anchor: anchorRel,
      head: headRel,
    });
  }

  getRemotePeers(): RemotePeerCursor[] {
    const peers: RemotePeerCursor[] = [];
    this.awareness.getStates().forEach((rawState, clientId) => {
      if (clientId === this.doc.clientID) return;
      const st = rawState as {
        user?: { name?: string; color?: string };
        cursor?: { anchor?: unknown; head?: unknown } | null;
        mdSourceCursor?: { anchor?: unknown; head?: unknown } | null;
      };
      if (!st?.user) return;

      const cursorSource = st.cursor ?? st.mdSourceCursor ?? null;
      let anchorOffset: number | null = null;
      let headOffset: number | null = null;
      if (cursorSource?.anchor && cursorSource?.head) {
        try {
          const anchorAbs = Y.createAbsolutePositionFromRelativePosition(
            Y.createRelativePositionFromJSON(cursorSource.anchor),
            this.doc,
          );
          const headAbs = Y.createAbsolutePositionFromRelativePosition(
            Y.createRelativePositionFromJSON(cursorSource.head),
            this.doc,
          );
          if (anchorAbs?.type === this.yText && headAbs?.type === this.yText) {
            anchorOffset = anchorAbs.index;
            headOffset = headAbs.index;
          }
        } catch {
          // ignore stale relative positions
        }
      }

      peers.push({
        clientId,
        name: typeof st.user.name === 'string' && st.user.name.trim() ? st.user.name.trim() : `Peer ${clientId}`,
        color:
          typeof st.user.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(st.user.color)
            ? st.user.color
            : '#2f81f7',
        anchorOffset,
        headOffset,
      });
    });
    return peers;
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

    // Best-effort awareness removal broadcast before closing transport
    try {
      awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'destroy');
    } catch {
      // ignore
    }

    this.doc.off('update', this.handleDocUpdate);
    this.yText.unobserve(this.handleYTextObserve);
    this.awareness.off('update', this.handleAwarenessUpdate);
    this.awareness.off('change', this.handleAwarenessChange);

    this.transport?.destroy();
    this.transport = null;
    this.awareness.destroy();
    this.doc.destroy();
  }

  private initiateHandshake(): void {
    if (this.destroyed || !this.transport?.isConnected) return;
    const syncStep1 = this.encodeSyncStep1();
    const awarenessMsg = this.encodeAwareness([this.doc.clientID]);
    const queryAwareness = this.encodeQueryAwareness();
    void this.sendEncrypted(syncStep1);
    void this.sendEncrypted(awarenessMsg);
    void this.sendEncrypted(queryAwareness);
  }

  private handleDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (this.destroyed || origin === REMOTE_ORIGIN) return;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    void this.sendEncrypted(encoding.toUint8Array(encoder));
  };

  private handleYTextObserve = (_event: Y.YTextEvent, tr: Y.Transaction): void => {
    if (this.destroyed || tr.origin !== REMOTE_ORIGIN) return;
    this.onRemoteTextChange?.(this.yText.toString());
  };

  private handleAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void => {
    if (this.destroyed || origin === REMOTE_ORIGIN) return;
    const changed = added.concat(updated, removed);
    if (changed.length === 0) return;
    void this.sendEncrypted(this.encodeAwareness(changed));
  };

  private handleAwarenessChange = (): void => {
    if (this.destroyed) return;
    const now = Date.now();
    this.awareness.getStates().forEach((_st, clientId) => {
      if (clientId !== this.doc.clientID) {
        this.peerLastSeen.set(clientId, now);
      }
    });
    this.onPeersChange?.(this.getRemotePeers());
  };

  private pruneStalePeers(): void {
    const now = Date.now();
    const stale: number[] = [];
    for (const [clientId, lastSeen] of this.peerLastSeen.entries()) {
      if (now - lastSeen > PEER_STALE_TIMEOUT_MS) {
        stale.push(clientId);
        this.peerLastSeen.delete(clientId);
      }
    }
    if (stale.length > 0) {
      awarenessProtocol.removeAwarenessStates(this.awareness, stale, REMOTE_ORIGIN);
      this.onPeersChange?.(this.getRemotePeers());
    }
  }

  private encodeSyncStep1(): Uint8Array {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    syncProtocol.writeSyncStep1(encoder, this.doc);
    return encoding.toUint8Array(encoder);
  }

  private encodeAwareness(clients: number[]): Uint8Array {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_AWARENESS);
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(this.awareness, clients),
    );
    return encoding.toUint8Array(encoder);
  }

  private encodeQueryAwareness(): Uint8Array {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_QUERY_AWARENESS);
    return encoding.toUint8Array(encoder);
  }

  private async sendEncrypted(plaintext: Uint8Array): Promise<void> {
    if (this.destroyed || !this.roomKey || !this.transport) return;
    const ciphertext = await encryptBytes(this.roomKey, plaintext, this.roomId);
    if (this.destroyed || !this.transport) return;
    this.transport.publish(ciphertext);
  }

  private async handleIncomingWire(wire: Uint8Array): Promise<void> {
    if (this.destroyed || !this.roomKey) return;

    const ivKey = extractPacketIvKey(wire);
    if (ivKey) {
      if (this.seenIvs.has(ivKey)) return;
      this.seenIvs.add(ivKey);
      if (this.seenIvs.size > MAX_SEEN_IVS) {
        const first = this.seenIvs.values().next().value;
        if (first) this.seenIvs.delete(first);
      }
    }

    const plaintext = await decryptBytes(this.roomKey, wire, this.roomId);
    if (!plaintext || this.destroyed) return;

    const decoder = decoding.createDecoder(plaintext);
    const msgType = decoding.readVarUint(decoder);

    if (msgType === MSG_SYNC) {
      const replyEncoder = encoding.createEncoder();
      encoding.writeVarUint(replyEncoder, MSG_SYNC);
      syncProtocol.readSyncMessage(decoder, replyEncoder, this.doc, REMOTE_ORIGIN);
      if (encoding.length(replyEncoder) > 1) {
        void this.sendEncrypted(encoding.toUint8Array(replyEncoder));
      }
      // Self-heal dropped QoS-0 MQTT packets: if Yjs buffered out-of-order updates,
      // send SyncStep1 (rate-limited) so the remote peer fills the missing clock range.
      const store = this.doc.store as { pendingStructs?: unknown };
      if (store.pendingStructs) {
        const now = Date.now();
        if (now - this.lastMissingSyncAt > 800) {
          this.lastMissingSyncAt = now;
          void this.sendEncrypted(this.encodeSyncStep1());
        }
      }
    } else if (msgType === MSG_AWARENESS) {
      const update = decoding.readVarUint8Array(decoder);
      awarenessProtocol.applyAwarenessUpdate(this.awareness, update, REMOTE_ORIGIN);
    } else if (msgType === MSG_QUERY_AWARENESS) {
      const now = Date.now();
      if (now - this.lastQueryReplyAt < 1000) return;
      this.lastQueryReplyAt = now;
      void this.sendEncrypted(this.encodeAwareness([this.doc.clientID]));
      void this.sendEncrypted(this.encodeSyncStep1());
    }
  }
}
