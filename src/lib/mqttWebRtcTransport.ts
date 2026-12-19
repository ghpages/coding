import { decryptBytes, encryptBytes, randomId } from './crypto';
import {
  MAX_MQTT_PAYLOAD_BYTES,
  MqttRelayTransport,
  frameWithSender,
  unframeWithSender,
} from './mqttTransport';
import type { RelayTransport } from './relayTransport';
import type { ActiveSyncTransport } from '@/types';

// 4-byte wire discriminators inside MQTT topic payloads so signaling and data fallback coexist safely.
const MAGIC_SIG = [0x53, 0x49, 0x47, 0x01] as const; // "SIG\x01" (legacy/unencrypted test mode)
const MAGIC_SIG_ENC = [0x53, 0x49, 0x47, 0x02] as const; // "SIG\x02" (AES-256-GCM E2EE signaling)
const MAGIC_DAT = [0x44, 0x41, 0x54, 0x01] as const; // "DAT\x01"

const MAX_RTC_PEERS = 12;
const MAX_SDP_CHARS = 65_536;
const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export type MqttSignalMessage =
  | { t: 'hello'; from: string; senderId?: number }
  | { t: 'offer'; from: string; to: string; sdp: string; senderId?: number }
  | { t: 'answer'; from: string; to: string; sdp: string; senderId?: number }
  | { t: 'ice'; from: string; to: string; candidate: RTCIceCandidateInit };

export function encodeMqttSignalPacket(msg: MqttSignalMessage): Uint8Array {
  const jsonBytes = textEncoder.encode(JSON.stringify(msg));
  const out = new Uint8Array(4 + jsonBytes.byteLength);
  out.set(MAGIC_SIG, 0);
  out.set(jsonBytes, 4);
  return out;
}

/**
 * Encrypts a WebRTC signaling frame (`hello` / `offer` / `answer` / `ice`) with AES-256-GCM
 * using the room key so public MQTT brokers never see plaintext SDP/ICE candidates and
 * unauthenticated observers cannot inject forged offers.
 */
export async function encodeEncryptedMqttSignalPacket(
  msg: MqttSignalMessage,
  key: CryptoKey,
  aad: string,
): Promise<Uint8Array> {
  const jsonBytes = textEncoder.encode(JSON.stringify(msg));
  const cipher = await encryptBytes(key, jsonBytes, aad);
  const out = new Uint8Array(4 + cipher.byteLength);
  out.set(MAGIC_SIG_ENC, 0);
  out.set(cipher, 4);
  return out;
}

export async function decodeEncryptedMqttSignalPacket(
  raw: Uint8Array,
  key: CryptoKey,
  aad: string,
): Promise<MqttSignalMessage | null> {
  if (!hasMagic(raw, MAGIC_SIG_ENC) || raw.byteLength <= 4) return null;
  const plain = await decryptBytes(key, raw.subarray(4), aad);
  if (!plain) return null;
  const wrapped = new Uint8Array(4 + plain.byteLength);
  wrapped.set(MAGIC_SIG, 0);
  wrapped.set(plain, 4);
  const decoded = decodeMqttWirePacket(wrapped);
  return decoded?.kind === 'signal' ? decoded.msg : null;
}

export function isEncryptedMqttSignalPacket(raw: Uint8Array): boolean {
  return hasMagic(raw, MAGIC_SIG_ENC);
}

export function encodeMqttDataPacket(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + payload.byteLength);
  out.set(MAGIC_DAT, 0);
  out.set(payload, 4);
  return out;
}

function hasMagic(buf: Uint8Array, magic: readonly [number, number, number, number]): boolean {
  return (
    buf.byteLength >= 4 &&
    buf[0] === magic[0] &&
    buf[1] === magic[1] &&
    buf[2] === magic[2] &&
    buf[3] === magic[3]
  );
}

export function decodeMqttWirePacket(
  raw: Uint8Array,
): { kind: 'signal'; msg: MqttSignalMessage } | { kind: 'data'; payload: Uint8Array } | null {
  if (hasMagic(raw, MAGIC_SIG)) {
    try {
      const parsed = JSON.parse(textDecoder.decode(raw.subarray(4))) as Partial<MqttSignalMessage>;
      if (!parsed || typeof parsed !== 'object' || typeof parsed.from !== 'string') return null;
      if (parsed.from.length === 0 || parsed.from.length > 48) return null;

      const remoteSenderId =
        typeof (parsed as { senderId?: unknown }).senderId === 'number'
          ? (parsed as { senderId: number }).senderId >>> 0
          : undefined;

      if (parsed.t === 'hello') {
        return { kind: 'signal', msg: { t: 'hello', from: parsed.from, senderId: remoteSenderId } };
      }
      if (
        (parsed.t === 'offer' || parsed.t === 'answer') &&
        typeof parsed.to === 'string' &&
        typeof parsed.sdp === 'string' &&
        parsed.sdp.length >= 20 &&
        parsed.sdp.length <= MAX_SDP_CHARS
      ) {
        return {
          kind: 'signal',
          msg: {
            t: parsed.t,
            from: parsed.from,
            to: parsed.to,
            sdp: parsed.sdp,
            senderId: remoteSenderId,
          },
        };
      }
      if (
        parsed.t === 'ice' &&
        typeof parsed.to === 'string' &&
        parsed.candidate &&
        typeof parsed.candidate === 'object'
      ) {
        return {
          kind: 'signal',
          msg: { t: 'ice', from: parsed.from, to: parsed.to, candidate: parsed.candidate },
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  if (hasMagic(raw, MAGIC_DAT)) {
    return { kind: 'data', payload: raw.subarray(4) };
  }

  // Backwards-compatible raw data packet (from legacy MQTT-only client)
  if (raw.byteLength > 0) {
    return { kind: 'data', payload: raw };
  }
  return null;
}

interface PeerLinkState {
  peerId: string;
  remoteSenderId: number | null;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  open: boolean;
  failed: boolean;
  pendingIce: RTCIceCandidateInit[];
  remoteDescSet: boolean;
  connectTimer: ReturnType<typeof setTimeout> | null;
}

export interface MqttWebRtcOptions {
  topic: string;
  retainedTopic?: string;
  senderId: number;
  signalKey?: CryptoKey | null;
  signalAad?: string;
  iceServers?: RTCIceServer[];
  webrtcTimeoutMs?: number;
  onConnected?: (endpoint: string) => void;
  onDisconnected?: () => void;
  onPeerConnected?: (peerId: string) => void;
  onTransportChange?: (active: ActiveSyncTransport) => void;
  onMessage: (payload: Uint8Array, senderId: number) => void;
  onRetainedMessage?: (payload: Uint8Array, senderId: number) => void;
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
 * MQTT-signaled WebRTC P2P transport with automatic MQTT data relay fallback:
 *  - Uses MQTT (EMQX / Mosquitto WSS) strictly to exchange lightweight WebRTC
 *    `hello` / `offer` / `answer` / `ice` signaling frames.
 *  - Once direct browser-to-browser RTCDataChannels open, all encrypted Yjs/Awareness
 *    payloads flow peer-to-peer over WebRTC (zero data traffic on MQTT brokers).
 *  - If WebRTC ICE fails or stalls (e.g. symmetric corporate NAT blocking UDP),
 *    seamlessly falls back to relaying encrypted `DAT\x01` packets over MQTT.
 */
export class MqttWebRtcTransport implements RelayTransport {
  private readonly topic: string;
  private readonly senderId: number;
  private readonly selfPeerId: string;
  private readonly signalKey: CryptoKey | null;
  private readonly signalAad: string;
  private readonly iceServers: RTCIceServer[];
  private readonly webrtcTimeoutMs: number;
  private readonly onConnected?: (endpoint: string) => void;
  private readonly onDisconnected?: () => void;
  private readonly onPeerConnected?: (peerId: string) => void;
  private readonly onTransportChange?: (active: ActiveSyncTransport) => void;
  private readonly onMessage: (payload: Uint8Array, senderId: number) => void;

  private mqtt: RelayTransport;
  private mqttReady = false;
  private peers = new Map<string, PeerLinkState>();
  private mqttOnlySenders = new Set<number>();
  private hadWebRtcFailure = false;
  private helloRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTransport: ActiveSyncTransport | null = null;
  private destroyed = false;

  constructor(options: MqttWebRtcOptions) {
    this.topic = options.topic;
    this.senderId = options.senderId >>> 0;
    this.selfPeerId = `p-${randomId(8)}`;
    this.signalKey = options.signalKey ?? null;
    this.signalAad = options.signalAad ?? `sig|${options.topic}`;
    this.iceServers = options.iceServers ?? DEFAULT_ICE_SERVERS;
    this.webrtcTimeoutMs = options.webrtcTimeoutMs ?? 3500;
    this.onConnected = options.onConnected;
    this.onDisconnected = options.onDisconnected;
    this.onPeerConnected = options.onPeerConnected;
    this.onTransportChange = options.onTransportChange;
    this.onMessage = options.onMessage;

    const createMqtt = options.createMqtt ?? ((mqttOpts) => new MqttRelayTransport(mqttOpts));

    this.mqtt = createMqtt({
      topic: this.topic,
      retainedTopic: options.retainedTopic,
      senderId: this.senderId,
      onConnected: (brokerUrl) => {
        if (this.destroyed) return;
        this.mqttReady = true;
        this.updateTransportMode();
        this.onConnected?.(brokerUrl);
        if (typeof RTCPeerConnection !== 'undefined') {
          this.sendSignal({ t: 'hello', from: this.selfPeerId, senderId: this.senderId });
          if (this.helloRetryTimer) clearTimeout(this.helloRetryTimer);
          this.helloRetryTimer = setTimeout(() => {
            if (!this.destroyed && this.mqttReady && this.openP2pCount() === 0) {
              this.sendSignal({ t: 'hello', from: this.selfPeerId, senderId: this.senderId });
            }
          }, 1500);
        }
      },
      onDisconnected: () => {
        if (this.destroyed) return;
        this.mqttReady = false;
        if (this.openP2pCount() === 0) {
          this.onDisconnected?.();
        }
      },
      onMessage: (raw, senderId) => {
        if (this.destroyed) return;
        if (hasMagic(raw, MAGIC_SIG_ENC)) {
          if (!this.signalKey) return;
          void decodeEncryptedMqttSignalPacket(raw, this.signalKey, this.signalAad).then((msg) => {
            if (!this.destroyed && msg) {
              void this.handleSignal(msg);
            }
          });
          return;
        }
        const decoded = decodeMqttWirePacket(raw);
        if (!decoded) return;
        if (decoded.kind === 'signal') {
          // Security [#7]: Reject unencrypted plaintext signaling when room signalKey is configured
          if (this.signalKey) return;
          void this.handleSignal(decoded.msg);
        } else {
          if (!this.hasOpenP2pForSender(senderId)) {
            this.mqttOnlySenders.add(senderId);
            this.updateTransportMode();
          }
          this.onMessage(decoded.payload, senderId);
        }
      },
      onRetainedMessage: (payload, senderId) => {
        if (this.destroyed) return;
        options.onRetainedMessage?.(payload, senderId);
      },
    });
  }

  get isConnected(): boolean {
    if (this.destroyed) return false;
    return this.openP2pCount() > 0 || this.mqttReady;
  }

  get hasP2pPeer(): boolean {
    return !this.destroyed && this.openP2pCount() > 0;
  }

  private openP2pCount(): number {
    let count = 0;
    for (const peer of this.peers.values()) {
      if (peer.open) count += 1;
    }
    return count;
  }

  private hasOpenP2pForSender(senderId: number): boolean {
    for (const peer of this.peers.values()) {
      if (peer.open && peer.remoteSenderId === senderId) return true;
    }
    return false;
  }

  private hasFailedOrPendingPeer(): boolean {
    for (const peer of this.peers.values()) {
      if (!peer.open) return true;
    }
    return false;
  }

  private hasFailedPeer(): boolean {
    for (const peer of this.peers.values()) {
      if (peer.failed) return true;
    }
    return false;
  }

  private updateTransportMode(): void {
    const openCount = this.openP2pCount();
    const needsMqttData = this.mqttOnlySenders.size > 0 || this.hasFailedOrPendingPeer();
    const webrtcSupported = typeof RTCPeerConnection !== 'undefined';
    let next: ActiveSyncTransport;
    if (openCount > 0 && !needsMqttData) {
      next = 'p2p';
    } else if (openCount > 0 && needsMqttData) {
      next = 'p2p+mqtt';
    } else if (
      webrtcSupported &&
      this.mqttOnlySenders.size === 0 &&
      !this.hasFailedPeer() &&
      !this.hadWebRtcFailure
    ) {
      // Waiting for peers or negotiating WebRTC via MQTT signaling — not an MQTT data fallback yet
      next = 'p2p';
    } else {
      next = 'mqtt';
    }
    if (this.lastTransport !== next) {
      this.lastTransport = next;
      this.onTransportChange?.(next);
    }
  }

  private sendSignal(msg: MqttSignalMessage): void {
    if (this.destroyed) return;
    if (this.signalKey) {
      void encodeEncryptedMqttSignalPacket(msg, this.signalKey, this.signalAad)
        .then((wire) => {
          if (!this.destroyed) {
            this.mqtt.publish(wire);
          }
        })
        .catch(() => {});
      return;
    }
    this.mqtt.publish(encodeMqttSignalPacket(msg));
  }

  private getOrCreatePeer(remotePeerId: string, remoteSenderId?: number): PeerLinkState | null {
    if (this.destroyed || typeof RTCPeerConnection === 'undefined') return null;
    const existing = this.peers.get(remotePeerId);
    if (existing) {
      if (remoteSenderId !== undefined) existing.remoteSenderId = remoteSenderId;
      return existing;
    }
    if (this.peers.size >= MAX_RTC_PEERS) return null;

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const state: PeerLinkState = {
      peerId: remotePeerId,
      remoteSenderId: remoteSenderId ?? null,
      pc,
      dc: null,
      open: false,
      failed: false,
      pendingIce: [],
      remoteDescSet: false,
      connectTimer: null,
    };
    this.peers.set(remotePeerId, state);

    state.connectTimer = setTimeout(() => {
      if (!this.destroyed && !state.open) {
        this.hadWebRtcFailure = true;
        if (state.remoteSenderId !== null) {
          this.mqttOnlySenders.add(state.remoteSenderId);
        }
        // Release failed peer slot so MAX_RTC_PEERS cannot be exhausted by failed handshakes
        this.removePeer(remotePeerId);
      }
    }, this.webrtcTimeoutMs);

    pc.onicecandidate = (event) => {
      if (this.destroyed || !event.candidate) return;
      this.sendSignal({
        t: 'ice',
        from: this.selfPeerId,
        to: remotePeerId,
        candidate: event.candidate.toJSON(),
      });
    };

    pc.ondatachannel = (event) => {
      if (this.destroyed) return;
      this.bindDataChannel(state, event.channel);
    };

    pc.onconnectionstatechange = () => {
      if (this.destroyed) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        this.hadWebRtcFailure = true;
        if (state.remoteSenderId !== null) {
          this.mqttOnlySenders.add(state.remoteSenderId);
        }
        this.removePeer(remotePeerId);
      } else if (pc.connectionState === 'closed') {
        this.removePeer(remotePeerId);
      }
    };

    return state;
  }

  private bindDataChannel(state: PeerLinkState, dc: RTCDataChannel): void {
    state.dc = dc;
    dc.binaryType = 'arraybuffer';

    dc.onopen = () => {
      if (this.destroyed) return;
      if (state.connectTimer) {
        clearTimeout(state.connectTimer);
        state.connectTimer = null;
      }
      state.open = true;
      state.failed = false;
      if (state.remoteSenderId !== null) {
        this.mqttOnlySenders.delete(state.remoteSenderId);
      }
      this.updateTransportMode();
      this.onPeerConnected?.(state.peerId);
    };

    dc.onclose = () => {
      if (this.destroyed) return;
      state.open = false;
      this.updateTransportMode();
    };

    dc.onmessage = (event: MessageEvent) => {
      if (this.destroyed) return;
      const handleBytes = (bytes: Uint8Array) => {
        if (this.destroyed || bytes.byteLength > MAX_MQTT_PAYLOAD_BYTES) return;
        const unframed = unframeWithSender(bytes);
        if (!unframed || unframed.senderId === this.senderId) return;
        if (state.remoteSenderId === null) {
          state.remoteSenderId = unframed.senderId;
        }
        if (this.mqttOnlySenders.delete(unframed.senderId)) {
          this.updateTransportMode();
        }
        this.onMessage(unframed.payload, unframed.senderId);
      };
      if (event.data instanceof ArrayBuffer) {
        handleBytes(new Uint8Array(event.data));
      } else if (ArrayBuffer.isView(event.data)) {
        handleBytes(
          new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength),
        );
      } else if (typeof Blob !== 'undefined' && event.data instanceof Blob) {
        void event.data.arrayBuffer().then((buf) => handleBytes(new Uint8Array(buf)));
      }
    };
  }

  private removePeer(remotePeerId: string): void {
    const state = this.peers.get(remotePeerId);
    if (!state) return;
    if (state.connectTimer) {
      clearTimeout(state.connectTimer);
      state.connectTimer = null;
    }
    try {
      state.dc?.close();
    } catch {
      // ignore
    }
    try {
      state.pc.close();
    } catch {
      // ignore
    }
    this.peers.delete(remotePeerId);
    this.updateTransportMode();
  }

  private async handleSignal(msg: MqttSignalMessage): Promise<void> {
    if (this.destroyed || msg.from === this.selfPeerId) return;
    if (msg.t !== 'hello' && msg.to !== this.selfPeerId) return;
    if (typeof RTCPeerConnection === 'undefined') return;

    try {
      if (msg.t === 'hello') {
        // Deterministic glare avoidance: lexicographically higher peerId initiates the Offer,
        // lower peerId replies with hello so the higher peerId learns of it.
        const existing = this.peers.get(msg.from);
        // Never tear down an open OR actively negotiating PeerConnection when a duplicate `hello` arrives.
        if (existing && !existing.failed) return;

        if (this.selfPeerId > msg.from) {
          if (existing) this.removePeer(msg.from);
          const state = this.getOrCreatePeer(msg.from, msg.senderId);
          if (!state) return;
          const dc = state.pc.createDataChannel('cp-p2p', { ordered: true });
          this.bindDataChannel(state, dc);
          const offer = await state.pc.createOffer();
          if (this.destroyed) return;
          await state.pc.setLocalDescription(offer);
          if (offer.sdp) {
            this.sendSignal({
              t: 'offer',
              from: this.selfPeerId,
              to: msg.from,
              sdp: offer.sdp,
              senderId: this.senderId,
            });
          }
        } else {
          // Announce back so the higher peerId initiates Offer toward us
          this.sendSignal({ t: 'hello', from: this.selfPeerId, senderId: this.senderId });
        }
        return;
      }

      if (msg.t === 'offer') {
        const existing = this.peers.get(msg.from);
        if (existing?.open) return;
        if (existing) {
          this.removePeer(msg.from);
        }
        const state = this.getOrCreatePeer(msg.from, msg.senderId);
        if (!state) return;
        await state.pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
        if (this.destroyed) return;
        state.remoteDescSet = true;
        for (const cand of state.pendingIce.splice(0)) {
          await state.pc.addIceCandidate(cand).catch(() => {});
        }
        const answer = await state.pc.createAnswer();
        if (this.destroyed) return;
        await state.pc.setLocalDescription(answer);
        if (answer.sdp) {
          this.sendSignal({
            t: 'answer',
            from: this.selfPeerId,
            to: msg.from,
            sdp: answer.sdp,
            senderId: this.senderId,
          });
        }
        return;
      }

      if (msg.t === 'answer') {
        const state = this.peers.get(msg.from);
        if (!state || state.pc.signalingState !== 'have-local-offer') return;
        if (msg.senderId !== undefined) state.remoteSenderId = msg.senderId;
        await state.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
        if (this.destroyed) return;
        state.remoteDescSet = true;
        for (const cand of state.pendingIce.splice(0)) {
          await state.pc.addIceCandidate(cand).catch(() => {});
        }
        return;
      }

      if (msg.t === 'ice') {
        const state = this.peers.get(msg.from);
        if (!state) return;
        if (state.remoteDescSet) {
          await state.pc.addIceCandidate(msg.candidate).catch(() => {});
        } else if (state.pendingIce.length < 32) {
          state.pendingIce.push(msg.candidate);
        }
      }
    } catch {
      const state = this.peers.get(msg.from);
      if (state) {
        state.failed = true;
        this.updateTransportMode();
      }
    }
  }

  publish(payload: Uint8Array): void {
    if (this.destroyed || payload.byteLength > MAX_MQTT_PAYLOAD_BYTES) return;
    const framed = frameWithSender(this.senderId, payload);

    let sentOverP2p = 0;
    for (const peer of this.peers.values()) {
      if (peer.open && peer.dc?.readyState === 'open') {
        try {
          peer.dc.send(framed as Uint8Array<ArrayBuffer>);
          sentOverP2p += 1;
        } catch {
          peer.open = false;
          peer.failed = true;
        }
      }
    }

    // Pure P2P path: if all known peers have open WebRTC DataChannels and no MQTT-only peer
    // has spoken to us, skip MQTT data relay completely!
    const allPeersOnP2p =
      sentOverP2p > 0 && sentOverP2p === this.peers.size && this.mqttOnlySenders.size === 0;
    if (!allPeersOnP2p) {
      this.mqtt.publish(encodeMqttDataPacket(payload));
    }
  }

  publishRetained(payload: Uint8Array): void {
    if (this.destroyed) return;
    this.mqtt.publishRetained?.(payload);
  }

  clearRetained(): void {
    if (this.destroyed) return;
    this.mqtt.clearRetained?.();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.helloRetryTimer) {
      clearTimeout(this.helloRetryTimer);
      this.helloRetryTimer = null;
    }
    this.mqttOnlySenders.clear();
    for (const peerId of Array.from(this.peers.keys())) {
      this.removePeer(peerId);
    }
    this.mqtt.destroy();
  }
}
