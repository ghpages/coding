import type { MessageAction, Room, Unsubscribe } from 'trystero';
import {
  MAX_MQTT_PAYLOAD_BYTES,
  frameWithSender,
  unframeWithSender,
} from './mqttTransport';
import { MqttWebRtcTransport } from './mqttWebRtcTransport';
import type { ActiveSyncTransport, SyncTransportMode } from '@/types';

export interface RelayTransport {
  readonly isConnected: boolean;
  publish(payload: Uint8Array): void;
  publishRetained?(payload: Uint8Array): void;
  clearRetained?(): void;
  destroy(): void;
}

export interface RelayTransportOptions {
  mode: SyncTransportMode;
  topic: string;
  retainedTopic?: string;
  senderId: number;
  onConnected?: (endpoint: string) => void;
  onDisconnected?: () => void;
  onPeerConnected?: (peerId: string) => void;
  onTransportChange?: (active: ActiveSyncTransport) => void;
  onMessage: (payload: Uint8Array, senderId: number) => void;
  onRetainedMessage?: (payload: Uint8Array, senderId: number) => void;
}

const TRYSTERO_APP_ID = 'coding-pages-v1';
const DEFAULT_P2P_FALLBACK_TIMEOUT_MS = 4500;

interface TrysteroInternalOptions extends Omit<RelayTransportOptions, 'mode' | 'onTransportChange'> {
  onFallbackHint?: (reason: string) => void;
}

/**
 * Decentralized WebRTC P2P mesh transport powered by Trystero (Nostr relay strategy).
 *
 * Uses multiple decentralized public Nostr relays strictly for WebRTC SDP/ICE signaling
 * on our opaque SHA-256 room topic; all Yjs CRDT & Awareness payloads remain E2EE
 * AES-256-GCM encrypted above this transport and flow peer-to-peer over RTCDataChannels.
 */
export class TrysteroRelayTransport implements RelayTransport {
  private readonly topic: string;
  private readonly senderId: number;
  private readonly onConnected?: (endpoint: string) => void;
  private readonly onDisconnected?: () => void;
  private readonly onPeerConnected?: (peerId: string) => void;
  private readonly onFallbackHint?: (reason: string) => void;
  private readonly onMessage: (payload: Uint8Array, senderId: number) => void;

  private room: Room | null = null;
  private action: MessageAction<Uint8Array> | null = null;
  private unsubs: Unsubscribe[] = [];
  private connectedPeers = new Set<string>();
  private pendingQueue: Uint8Array[] = [];
  private readyFlag = false;
  private destroyed = false;

  constructor(options: TrysteroInternalOptions) {
    this.topic = options.topic;
    this.senderId = options.senderId >>> 0;
    this.onConnected = options.onConnected;
    this.onDisconnected = options.onDisconnected;
    this.onPeerConnected = options.onPeerConnected;
    this.onFallbackHint = options.onFallbackHint;
    this.onMessage = options.onMessage;
    void this.init();
  }

  get isConnected(): boolean {
    return !this.destroyed && this.readyFlag;
  }

  get peerCount(): number {
    return this.connectedPeers.size;
  }

  private async init(): Promise<void> {
    if (this.destroyed || typeof RTCPeerConnection === 'undefined') {
      this.onFallbackHint?.('webrtc-unavailable');
      this.onDisconnected?.();
      return;
    }

    try {
      const { joinRoom } = await import('trystero');
      if (this.destroyed) return;

      const room = joinRoom(
        {
          appId: TRYSTERO_APP_ID,
          identity: 'none',
          maxReceiveBytes: MAX_MQTT_PAYLOAD_BYTES,
          relayConfig: {
            warnOnRelayFailure: false,
          },
        },
        this.topic,
      );
      this.room = room;

      const action = room.makeAction<Uint8Array>('pkt');
      this.action = action;

      this.unsubs.push(
        action.onMessage((raw) => {
          if (this.destroyed) return;
          const unknownRaw: unknown = raw;
          const bytes =
            unknownRaw instanceof Uint8Array
              ? unknownRaw
              : ArrayBuffer.isView(unknownRaw)
                ? new Uint8Array(unknownRaw.buffer, unknownRaw.byteOffset, unknownRaw.byteLength)
                : unknownRaw instanceof ArrayBuffer
                  ? new Uint8Array(unknownRaw)
                  : null;
          if (!bytes || bytes.byteLength > MAX_MQTT_PAYLOAD_BYTES) return;
          const unframed = unframeWithSender(bytes);
          if (!unframed || unframed.senderId === this.senderId) return;
          this.onMessage(unframed.payload, unframed.senderId);
        }),
      );

      this.unsubs.push(
        room.onPeerJoin(({ peerId }) => {
          if (this.destroyed) return;
          this.connectedPeers.add(peerId);
          this.flushPendingTo(peerId);
          this.onPeerConnected?.(peerId);
        }),
      );

      this.unsubs.push(
        room.onPeerLeave(({ peerId }) => {
          if (this.destroyed) return;
          this.connectedPeers.delete(peerId);
        }),
      );

      this.unsubs.push(
        room.onError((err) => {
          if (this.destroyed) return;
          if (
            err.code === 'relay-failed' ||
            err.code === 'peer-connect-failed' ||
            err.code === 'handshake-failed'
          ) {
            this.onFallbackHint?.(err.code);
          }
        }),
      );

      await room.ready;
      if (this.destroyed) {
        void room.leave().catch(() => {});
        return;
      }

      this.readyFlag = true;
      this.onConnected?.('trystero:nostr');
      if (this.connectedPeers.size > 0) {
        this.flushPending();
      }
    } catch {
      if (!this.destroyed) {
        this.readyFlag = false;
        this.onFallbackHint?.('init-error');
        this.onDisconnected?.();
      }
    }
  }

  private flushPending(): void {
    if (!this.action || this.pendingQueue.length === 0 || this.connectedPeers.size === 0) return;
    const queued = this.pendingQueue.splice(0, this.pendingQueue.length);
    for (const framed of queued) {
      void this.action.send(framed).catch(() => {});
    }
  }

  private flushPendingTo(peerId: string): void {
    if (!this.action || this.pendingQueue.length === 0) return;
    const queued = this.pendingQueue.splice(0, this.pendingQueue.length);
    for (const framed of queued) {
      void this.action.send(framed, { target: peerId }).catch(() => {});
    }
  }

  publish(payload: Uint8Array): void {
    if (this.destroyed || payload.byteLength > MAX_MQTT_PAYLOAD_BYTES) return;
    const framed = frameWithSender(this.senderId, payload);
    if (!this.action || this.connectedPeers.size === 0) {
      if (this.pendingQueue.length < 32) {
        this.pendingQueue.push(framed);
      }
      return;
    }
    void this.action.send(framed).catch(() => {});
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.readyFlag = false;
    this.pendingQueue = [];
    this.connectedPeers.clear();
    for (const unsub of this.unsubs) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    this.unsubs = [];
    const room = this.room;
    this.room = null;
    this.action = null;
    if (room) {
      void room.leave().catch(() => {});
    }
  }
}

export interface HybridP2pFirstOptions extends Omit<RelayTransportOptions, 'mode'> {
  fallbackTimeoutMs?: number;
  createP2p?: (opts: TrysteroInternalOptions) => RelayTransport;
  createMqtt?: (opts: {
    topic: string;
    retainedTopic?: string;
    senderId: number;
    onConnected?: (endpoint: string) => void;
    onDisconnected?: () => void;
    onMessage: (payload: Uint8Array, senderId: number) => void;
    onRetainedMessage?: (payload: Uint8Array, senderId: number) => void;
  }) => RelayTransport;
}

/**
 * P2P-first transport with automatic MQTT-over-WSS failover:
 *  1. Starts decentralized Trystero (Nostr) WebRTC P2P immediately.
 *  2. Automatically activates MQTT fallback if:
 *     - WebRTC / Nostr fails to connect within `fallbackTimeoutMs` (4.5s), OR
 *     - Trystero reports `relay-failed` / `peer-connect-failed` / `handshake-failed`, OR
 *     - No P2P peer joins within `fallbackTimeoutMs` (starts quiet standby MQTT listener so
 *       firewall-blocked peers who fell back to MQTT can still seamlessly reach us!).
 *  3. While P2P peers are connected and no MQTT-only peer is active, traffic flows purely
 *     peer-to-peer over WebRTC DataChannels (zero MQTT publish traffic).
 */
export class HybridP2pFirstTransport implements RelayTransport {
  private readonly topic: string;
  private readonly retainedTopic?: string;
  private readonly senderId: number;
  private readonly fallbackTimeoutMs: number;
  private readonly onConnected?: (endpoint: string) => void;
  private readonly onDisconnected?: () => void;
  private readonly onPeerConnected?: (peerId: string) => void;
  private readonly onTransportChange?: (active: ActiveSyncTransport) => void;
  private readonly onMessage: (payload: Uint8Array, senderId: number) => void;
  private readonly onRetainedMessage?: (payload: Uint8Array, senderId: number) => void;
  private readonly createMqttFactory: NonNullable<HybridP2pFirstOptions['createMqtt']>;

  private p2p: RelayTransport | null = null;
  private mqtt: RelayTransport | null = null;
  private p2pReady = false;
  private p2pHasPeer = false;
  private p2pFailed = false;
  private mqttReady = false;
  private mqttPublishActive = false;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPayloads: Uint8Array[] = [];
  private lastReportedTransport: ActiveSyncTransport | null = null;
  private destroyed = false;

  constructor(options: HybridP2pFirstOptions) {
    this.topic = options.topic;
    this.retainedTopic = options.retainedTopic;
    this.senderId = options.senderId >>> 0;
    this.fallbackTimeoutMs = options.fallbackTimeoutMs ?? DEFAULT_P2P_FALLBACK_TIMEOUT_MS;
    this.onConnected = options.onConnected;
    this.onDisconnected = options.onDisconnected;
    this.onPeerConnected = options.onPeerConnected;
    this.onTransportChange = options.onTransportChange;
    this.onMessage = options.onMessage;
    this.onRetainedMessage = options.onRetainedMessage;
    this.createMqttFactory =
      options.createMqtt ??
      ((mqttOpts) =>
        new MqttWebRtcTransport({
          ...mqttOpts,
          onPeerConnected: (peerId) => {
            if (!this.destroyed) {
              this.onPeerConnected?.(peerId);
            }
          },
          onTransportChange: (innerTransport) => {
            if (!this.destroyed && this.mqttPublishActive) {
              this.reportTransport(innerTransport);
            }
          },
        }));

    const createP2p = options.createP2p ?? ((p2pOpts) => new TrysteroRelayTransport(p2pOpts));

    this.reportTransport('p2p');

    this.p2p = createP2p({
      topic: this.topic,
      senderId: this.senderId,
      onConnected: (endpoint) => {
        if (this.destroyed) return;
        this.p2pReady = true;
        this.p2pFailed = false;
        this.updateTransportMode();
        this.onConnected?.(endpoint);
      },
      onDisconnected: () => {
        if (this.destroyed) return;
        this.p2pReady = false;
        this.activateMqttFallback(true);
        if (!this.mqttReady) {
          this.onDisconnected?.();
        }
      },
      onPeerConnected: (peerId) => {
        if (this.destroyed) return;
        this.p2pHasPeer = true;
        this.updateTransportMode();
        this.onPeerConnected?.(peerId);
      },
      onFallbackHint: () => {
        if (this.destroyed) return;
        this.p2pFailed = true;
        this.activateMqttFallback(true);
      },
      onMessage: (payload, senderId) => {
        if (this.destroyed) return;
        this.p2pHasPeer = true;
        this.onMessage(payload, senderId);
      },
    });

    // If a retained snapshot topic is configured, quietly attach the standby MQTT listener
    // (publish remains P2P-only unless P2P fails) so offline RETAIN=1 snapshots restore fast.
    if (this.retainedTopic) {
      this.activateMqttFallback(false);
    }

    // After fallbackTimeoutMs:
    //  - If P2P failed to become ready -> immediately switch active publishing to MQTT fallback.
    //  - If P2P is ready but no P2P peer has joined yet -> open quiet MQTT standby listener so
    //    any remote peer behind a strict firewall that fell back to MQTT can still connect to us.
    this.fallbackTimer = setTimeout(() => {
      if (this.destroyed) return;
      if (!this.p2pReady) {
        this.p2pFailed = true;
        this.activateMqttFallback(true);
      } else if (!this.p2pHasPeer) {
        this.activateMqttFallback(false);
      }
    }, this.fallbackTimeoutMs);
  }

  get isConnected(): boolean {
    if (this.destroyed) return false;
    return this.p2pReady || this.mqttReady;
  }

  private reportTransport(next: ActiveSyncTransport): void {
    if (this.lastReportedTransport !== next) {
      this.lastReportedTransport = next;
      this.onTransportChange?.(next);
    }
  }

  private updateTransportMode(): void {
    if (this.mqttPublishActive && this.p2pReady && this.p2pHasPeer && !this.p2pFailed) {
      this.reportTransport('p2p+mqtt');
    } else if (this.mqttPublishActive && (this.mqttReady || this.p2pFailed || !this.p2pReady)) {
      this.reportTransport('mqtt');
    } else {
      this.reportTransport('p2p');
    }
  }

  private activateMqttFallback(enablePublishImmediately: boolean): void {
    if (this.destroyed) return;
    if (enablePublishImmediately) {
      this.mqttPublishActive = true;
      this.updateTransportMode();
    }
    if (this.mqtt) {
      if (enablePublishImmediately && this.mqttReady) {
        this.flushPendingToMqtt();
      }
      return;
    }

    this.mqtt = this.createMqttFactory({
      topic: this.topic,
      retainedTopic: this.retainedTopic,
      senderId: this.senderId,
      onConnected: (brokerUrl) => {
        if (this.destroyed) return;
        this.mqttReady = true;
        if (this.mqttPublishActive) {
          this.flushPendingToMqtt();
          this.updateTransportMode();
          this.onConnected?.(brokerUrl);
        } else if (!this.p2pReady) {
          this.mqttPublishActive = true;
          this.flushPendingToMqtt();
          this.updateTransportMode();
          this.onConnected?.(brokerUrl);
        }
      },
      onDisconnected: () => {
        if (this.destroyed) return;
        this.mqttReady = false;
        if (!this.p2pReady) {
          this.onDisconnected?.();
        }
      },
      onMessage: (payload, senderId) => {
        if (this.destroyed) return;
        // A remote peer reached us via MQTT fallback -> enable MQTT replies seamlessly!
        if (!this.mqttPublishActive) {
          this.mqttPublishActive = true;
          this.updateTransportMode();
        }
        this.onMessage(payload, senderId);
      },
      onRetainedMessage: (payload, senderId) => {
        if (this.destroyed) return;
        this.onRetainedMessage?.(payload, senderId);
      },
    });
  }

  private flushPendingToMqtt(): void {
    if (!this.mqtt || !this.mqttReady || this.pendingPayloads.length === 0) return;
    const queued = this.pendingPayloads.splice(0, this.pendingPayloads.length);
    for (const payload of queued) {
      this.mqtt.publish(payload);
    }
  }

  publish(payload: Uint8Array): void {
    if (this.destroyed || payload.byteLength > MAX_MQTT_PAYLOAD_BYTES) return;
    this.p2p?.publish(payload);

    if (this.mqttPublishActive) {
      if (this.mqtt && this.mqttReady) {
        this.mqtt.publish(payload);
      } else if (this.pendingPayloads.length < 32) {
        this.pendingPayloads.push(payload);
      }
    } else if (!this.p2pHasPeer && this.pendingPayloads.length < 16) {
      // Keep recent handshake/updates buffered in case P2P falls back to MQTT shortly
      this.pendingPayloads.push(payload);
    }
  }

  publishRetained(payload: Uint8Array): void {
    if (this.destroyed || !this.retainedTopic) return;
    if (!this.mqtt) {
      this.activateMqttFallback(false);
    }
    this.mqtt?.publishRetained?.(payload);
  }

  clearRetained(): void {
    if (this.destroyed || !this.retainedTopic) return;
    if (!this.mqtt) {
      this.activateMqttFallback(false);
    }
    this.mqtt?.clearRetained?.();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    this.pendingPayloads = [];
    this.p2p?.destroy();
    this.p2p = null;
    this.mqtt?.destroy();
    this.mqtt = null;
  }
}

export function createRelayTransport(options: RelayTransportOptions): RelayTransport {
  if (options.mode === 'mqtt') {
    return new MqttWebRtcTransport({
      topic: options.topic,
      retainedTopic: options.retainedTopic,
      senderId: options.senderId,
      onConnected: options.onConnected,
      onDisconnected: options.onDisconnected,
      onPeerConnected: options.onPeerConnected,
      onTransportChange: options.onTransportChange,
      onMessage: options.onMessage,
      onRetainedMessage: options.onRetainedMessage,
    });
  }
  return new HybridP2pFirstTransport(options);
}
