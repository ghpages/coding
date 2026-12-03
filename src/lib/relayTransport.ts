import { MAX_MQTT_PAYLOAD_BYTES } from './mqttTransport';
import { MqttWebRtcTransport } from './mqttWebRtcTransport';
import { WorkerWebRtcTransport } from './workerWebRtcTransport';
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

const DEFAULT_P2P_FALLBACK_TIMEOUT_MS = 4500;

export interface PrimaryP2pOptions extends Omit<RelayTransportOptions, 'mode' | 'onTransportChange'> {
  onFallbackHint?: (reason: string) => void;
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
        }));

    const createP2p = options.createP2p ?? ((p2pOpts) => new WorkerWebRtcTransport(p2pOpts));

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

    if (this.retainedTopic) {
      this.activateMqttFallback(false);
    }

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
      this.reportTransport(this.mqttInnerTransport === 'p2p' ? 'p2p' : 'p2p+mqtt');
    } else if (this.mqttPublishActive && (this.mqttReady || this.p2pFailed || !this.p2pReady)) {
      this.reportTransport(this.mqttInnerTransport);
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
