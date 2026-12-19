import type { MessageAction, Room, Unsubscribe } from 'trystero';
import {
  MAX_MQTT_PAYLOAD_BYTES,
  frameWithSender,
  unframeWithSender,
} from './mqttTransport';
import { MqttWebRtcTransport } from './mqttWebRtcTransport';
import { WorkerWebRtcTransport } from './workerWebRtcTransport';
import type { ActiveSyncTransport, SyncTransportMode } from '@/types';

export interface RelayTransport {
  readonly isConnected: boolean;
  /** True when at least one direct WebRTC P2P DataChannel is currently open. */
  readonly hasP2pPeer?: boolean;
  publish(payload: Uint8Array): void;
  publishRetained?(payload: Uint8Array): void;
  clearRetained?(): void;
  destroy(): void;
}

export interface RelayTransportOptions {
  mode: SyncTransportMode;
  topic: string;
  retainedTopic?: string;
  /** When true, do not eagerly open public MQTT just to subscribe to `retainedTopic` while P2P is connecting. */
  deferRetainedSubscribe?: boolean;
  /** Optional predicate to skip opening a standby public MQTT listener when another P2P channel already covers peers. */
  shouldSkipStandbyMqtt?: () => boolean;
  /** Optional override for WebRTC ICE connect timeout (ms) before failing over. */
  webrtcTimeoutMs?: number;
  /** Optional override for standby fallback timer (ms). */
  fallbackTimeoutMs?: number;
  /** When true (e.g., control channel just fell back to MQTT), start MQTT fallback immediately in parallel with P2P. */
  startFallbackImmediately?: boolean;
  senderId: number;
  signalKey?: CryptoKey | null;
  signalSecret?: string | null;
  onConnected?: (endpoint: string) => void;
  onDisconnected?: () => void;
  onPeerConnected?: (peerId: string) => void;
  onTransportChange?: (active: ActiveSyncTransport) => void;
  onMessage: (payload: Uint8Array, senderId: number) => void;
  onRetainedMessage?: (payload: Uint8Array, senderId: number) => void;
}

const DEFAULT_P2P_FALLBACK_TIMEOUT_MS = 3500;
const TRYSTERO_APP_ID = 'coding-pages-v1';

// Curated healthy public Nostr relays (explicitly excludes broken relays like soloco.nl & relay.snort.social).
export const CURATED_NOSTR_RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.nostr.net',
  'wss://yabu.me',
];

export interface PrimaryP2pOptions extends Omit<RelayTransportOptions, 'mode' | 'onTransportChange'> {
  onFallbackHint?: (reason: string) => void;
}

/**
 * Optional decentralized Nostr-signaled WebRTC P2P transport (powered by Trystero).
 * Dynamically imported ONLY when the user selects `Nostr → P2P` (`?sync=nostr`).
 */
export class TrysteroNostrTransport implements RelayTransport {
  private readonly topic: string;
  private readonly senderId: number;
  private readonly signalSecret: string | null;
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

  constructor(options: PrimaryP2pOptions) {
    this.topic = options.topic;
    this.senderId = options.senderId >>> 0;
    this.signalSecret = options.signalSecret ?? null;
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

  get hasP2pPeer(): boolean {
    return !this.destroyed && this.connectedPeers.size > 0;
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
          // Security [#7]: Encrypt all Nostr SDP/ICE signaling using room key secret
          ...(this.signalSecret ? { password: this.signalSecret } : {}),
          maxReceiveBytes: MAX_MQTT_PAYLOAD_BYTES,
          relayConfig: {
            urls: CURATED_NOSTR_RELAYS,
            redundancy: 3,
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
          // Only trigger fallback on peer WebRTC failure — do NOT abandon Nostr just because 1 of 5 relays blinked
          if (err.code === 'peer-connect-failed' || err.code === 'handshake-failed') {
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
  createP2p?: (opts: PrimaryP2pOptions) => RelayTransport;
  createMqtt?: (opts: {
    topic: string;
    retainedTopic?: string;
    senderId: number;
    onConnected?: (endpoint: string) => void;
    onDisconnected?: () => void;
    onTransportChange?: (active: ActiveSyncTransport) => void;
    onMessage: (payload: Uint8Array, senderId: number) => void;
    onRetainedMessage?: (payload: Uint8Array, senderId: number) => void;
  }) => RelayTransport;
}

/**
 * P2P-first transport with dedicated Cloudflare Worker WebRTC signaling and
 * automatic MQTT-signaled WebRTC / MQTT relay failover:
 *  1. Starts Cloudflare Worker-signaled WebRTC P2P immediately (zero dead Nostr relays).
 *  2. Automatically activates MQTT-signaled WebRTC / MQTT fallback if:
 *     - The signaling Worker is unreachable or not deployed yet, OR
 *     - WebRTC fails to connect within `fallbackTimeoutMs` (4.5s) / ICE is blocked, OR
 *     - No P2P peer joins within `fallbackTimeoutMs` (starts quiet standby listener so
 *       peers who fell back to MQTT signaling can still connect seamlessly).
 *  3. While P2P peers are connected and no MQTT-only peer is active, traffic flows purely
 *     peer-to-peer over WebRTC DataChannels (zero server/broker data traffic).
 */
export class HybridP2pFirstTransport implements RelayTransport {
  private readonly topic: string;
  private readonly retainedTopic?: string;
  private readonly senderId: number;
  private readonly signalKey: CryptoKey | null;
  private readonly signalSecret: string | null;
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
  private mqttInnerTransport: ActiveSyncTransport = 'mqtt';
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPayloads: Uint8Array[] = [];
  private lastReportedTransport: ActiveSyncTransport | null = null;
  private destroyed = false;

  constructor(options: HybridP2pFirstOptions) {
    this.topic = options.topic;
    this.retainedTopic = options.retainedTopic;
    this.senderId = options.senderId >>> 0;
    this.signalKey = options.signalKey ?? null;
    this.signalSecret = options.signalSecret ?? null;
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
          signalKey: this.signalKey,
          onPeerConnected: (peerId) => {
            if (!this.destroyed) {
              this.onPeerConnected?.(peerId);
            }
          },
        }));

    const createP2p = options.createP2p ?? ((p2pOpts) => new WorkerWebRtcTransport(p2pOpts));

    this.reportTransport('p2p');

    this.p2p = createP2p({
      topic: this.topic,
      senderId: this.senderId,
      signalKey: this.signalKey,
      signalSecret: this.signalSecret,
      webrtcTimeoutMs: options.webrtcTimeoutMs,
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

    if (options.startFallbackImmediately) {
      this.activateMqttFallback(true);
    } else if (this.retainedTopic && !options.deferRetainedSubscribe) {
      this.activateMqttFallback(false);
    }

    this.fallbackTimer = setTimeout(() => {
      if (this.destroyed) return;
      if (!this.p2pReady) {
        this.p2pFailed = true;
        this.activateMqttFallback(true);
      } else if (!this.p2pHasPeer && !options.shouldSkipStandbyMqtt?.()) {
        this.activateMqttFallback(false);
      }
    }, this.fallbackTimeoutMs);
  }

  get isConnected(): boolean {
    if (this.destroyed) return false;
    return this.p2pReady || this.mqttReady;
  }

  get hasP2pPeer(): boolean {
    if (this.destroyed) return false;
    return this.p2pHasPeer || Boolean(this.p2p?.hasP2pPeer) || Boolean(this.mqtt?.hasP2pPeer);
  }

  private reportTransport(next: ActiveSyncTransport): void {
    if (this.lastReportedTransport !== next) {
      this.lastReportedTransport = next;
      this.onTransportChange?.(next);
    }
  }

  private updateTransportMode(): void {
    if (this.mqttPublishActive && this.p2pReady && this.p2pHasPeer && !this.p2pFailed) {
      this.reportTransport(this.mqttInnerTransport === 'p2p' ? 'p2p' : 'p2p+mqtt');
    } else if (this.mqttPublishActive && (this.mqttReady || this.p2pFailed || !this.p2pReady)) {
      this.reportTransport(this.mqttInnerTransport);
    } else {
      this.reportTransport('p2p');
    }
  }

  private activateMqttFallback(enablePublishImmediately: boolean): void {
    if (this.destroyed) return;
    const wasPublishActive = this.mqttPublishActive;
    if (enablePublishImmediately) {
      this.mqttPublishActive = true;
      this.updateTransportMode();
    }
    if (this.mqtt) {
      if (enablePublishImmediately && this.mqttReady) {
        this.flushPendingToMqtt();
        if (!wasPublishActive) {
          this.onConnected?.('mqtt-fallback');
        }
      }
      return;
    }

    this.mqtt = this.createMqttFactory({
      topic: this.topic,
      retainedTopic: this.retainedTopic,
      senderId: this.senderId,
      onTransportChange: (innerTransport) => {
        if (!this.destroyed) {
          this.mqttInnerTransport = innerTransport;
          if (this.mqttPublishActive) {
            this.updateTransportMode();
          }
        }
      },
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
      signalKey: options.signalKey,
      onConnected: options.onConnected,
      onDisconnected: options.onDisconnected,
      onPeerConnected: options.onPeerConnected,
      onTransportChange: options.onTransportChange,
      onMessage: options.onMessage,
      onRetainedMessage: options.onRetainedMessage,
    });
  }
  if (options.mode === 'nostr') {
    return new HybridP2pFirstTransport({
      ...options,
      createP2p: (p2pOpts) => new TrysteroNostrTransport(p2pOpts),
    });
  }
  return new HybridP2pFirstTransport(options);
}
