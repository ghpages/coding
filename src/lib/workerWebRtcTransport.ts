import { randomId } from './crypto';
import {
  MAX_MQTT_PAYLOAD_BYTES,
  frameWithSender,
  unframeWithSender,
} from './mqttTransport';
import type { RelayTransport } from './relayTransport';

export const DEFAULT_SIGNALING_WS_URL = 'wss://coding-signaling.ghpages.workers.dev';
const SIGNALING_WS_STORAGE_KEY = 'coding-pages:signaling-ws-url';

export function getSavedSignalingWsUrl(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SIGNALING_WS_STORAGE_KEY)?.trim();
    return raw ? raw : null;
  } catch {
    return null;
  }
}

export function saveSignalingWsUrl(url: string | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const trimmed = url?.trim() ?? '';
    if (!trimmed || trimmed === DEFAULT_SIGNALING_WS_URL) {
      localStorage.removeItem(SIGNALING_WS_STORAGE_KEY);
    } else {
      localStorage.setItem(SIGNALING_WS_STORAGE_KEY, trimmed);
    }
  } catch {
    // ignore storage quota errors
  }
}

const MAX_RTC_PEERS = 12;
const MAX_SDP_CHARS = 65_536;
const SIGNAL_PING_INTERVAL_MS = 25_000;
const CONNECT_TIMEOUT_MS = 4_000;
const WEBRTC_CONNECT_TIMEOUT_MS = 6_000;
const MAX_RECONNECT_ATTEMPTS = 3;

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

export type WorkerSignalMessage =
  | { t: 'welcome'; peerId: string }
  | { t: 'hello'; from: string; senderId?: number }
  | { t: 'offer'; from: string; to: string; sdp: string; senderId?: number }
  | { t: 'answer'; from: string; to: string; sdp: string; senderId?: number }
  | { t: 'ice'; from: string; to: string; candidate: RTCIceCandidateInit }
  | { t: 'bye'; from: string };

export interface MinimalWebSocket {
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface WorkerWebRtcOptions {
  topic: string;
  senderId: number;
  signalingBaseUrl?: string;
  iceServers?: RTCIceServer[];
  connectTimeoutMs?: number;
  webrtcTimeoutMs?: number;
  onConnected?: (endpoint: string) => void;
  onDisconnected?: () => void;
  onPeerConnected?: (peerId: string) => void;
  onFallbackHint?: (reason: string) => void;
  onMessage: (payload: Uint8Array, senderId: number) => void;
  createWebSocket?: (url: string) => MinimalWebSocket;
}

interface PeerLinkState {
  peerId: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  open: boolean;
  failed: boolean;
  pendingIce: RTCIceCandidateInit[];
  remoteDescSet: boolean;
  connectTimer: ReturnType<typeof setTimeout> | null;
}

export function resolveSignalingWsBaseUrl(override?: string): string {
  const raw =
    override ??
    getSavedSignalingWsUrl() ??
    ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SIGNALING_WS_URL ??
      DEFAULT_SIGNALING_WS_URL);
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_SIGNALING_WS_URL;
  if (trimmed.startsWith('https://')) return `wss://${trimmed.slice('https://'.length)}`;
  if (trimmed.startsWith('http://')) return `ws://${trimmed.slice('http://'.length)}`;
  return trimmed;
}

export function sanitizeSignalingTopic(topic: string): string {
  const cleaned = topic
    .trim()
    .replace(/\//g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '');
  return cleaned.slice(0, 128);
}

export function buildSignalingWsUrl(topic: string, baseUrl?: string): string {
  const base = resolveSignalingWsBaseUrl(baseUrl);
  const safeTopic = sanitizeSignalingTopic(topic);
  return `${base}/signal/${encodeURIComponent(safeTopic)}`;
}

export function parseWorkerSignalMessage(raw: unknown): WorkerSignalMessage | null {
  if (typeof raw !== 'string' || raw === 'pong' || raw.length === 0 || raw.length > MAX_SDP_CHARS + 4096) {
    return null;
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  if (parsed.t === 'welcome') {
    const peerId = parsed.peerId;
    if (typeof peerId === 'string' && peerId.length > 0 && peerId.length <= 48) {
      return { t: 'welcome', peerId };
    }
    return null;
  }

  if (typeof parsed.from !== 'string') return null;
  if (parsed.from.length === 0 || parsed.from.length > 48) return null;

  const remoteSenderId =
    typeof parsed.senderId === 'number' ? (parsed.senderId as number) >>> 0 : undefined;

  if (parsed.t === 'hello') {
    return { t: 'hello', from: parsed.from, senderId: remoteSenderId };
  }
  if (parsed.t === 'bye') {
    return { t: 'bye', from: parsed.from };
  }
  if (
    (parsed.t === 'offer' || parsed.t === 'answer') &&
    typeof parsed.to === 'string' &&
    typeof parsed.sdp === 'string' &&
    parsed.sdp.length >= 20 &&
    parsed.sdp.length <= MAX_SDP_CHARS
  ) {
    return {
      t: parsed.t,
      from: parsed.from,
      to: parsed.to,
      sdp: parsed.sdp,
      senderId: remoteSenderId,
    };
  }
  if (
    parsed.t === 'ice' &&
    typeof parsed.to === 'string' &&
    parsed.candidate &&
    typeof parsed.candidate === 'object'
  ) {
    return {
      t: 'ice',
      from: parsed.from,
      to: parsed.to,
      candidate: parsed.candidate as RTCIceCandidateInit,
    };
  }
  return null;
}

/**
 * Pure P2P WebRTC transport using our dedicated Cloudflare Worker Durable Object
 * (`workers/signaling`) strictly for ephemeral WebRTC SDP/ICE signaling.
 *
 * - Zero document/code data ever passes through the Cloudflare Worker.
 * - Zero dead public Nostr relays (`soloco.nl`, `relay.snort.social`) or console spam.
 * - If the Worker is unreachable or WebRTC UDP is blocked by a strict firewall/NAT,
 *   signals `onFallbackHint` immediately so `HybridP2pFirstTransport` fails over cleanly.
 */
export class WorkerWebRtcTransport implements RelayTransport {
  private readonly wsUrl: string;
  private readonly senderId: number;
  private selfPeerId: string;
  private readonly iceServers: RTCIceServer[];
  private readonly connectTimeoutMs: number;
  private readonly webrtcTimeoutMs: number;
  private readonly onConnected?: (endpoint: string) => void;
  private readonly onDisconnected?: () => void;
  private readonly onPeerConnected?: (peerId: string) => void;
  private readonly onFallbackHint?: (reason: string) => void;
  private readonly onMessage: (payload: Uint8Array, senderId: number) => void;
  private readonly createWebSocket: (url: string) => MinimalWebSocket;

  private ws: MinimalWebSocket | null = null;
  private links = new Map<string, PeerLinkState>();
  private pendingQueue: Uint8Array[] = [];
  private wsConnected = false;
  private everConnected = false;
  private reconnectAttempts = 0;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private destroyed = false;

  constructor(options: WorkerWebRtcOptions) {
    this.wsUrl = buildSignalingWsUrl(options.topic, options.signalingBaseUrl);
    this.senderId = options.senderId >>> 0;
    this.selfPeerId = `${this.senderId.toString(36)}-${randomId(6)}`;
    this.iceServers = options.iceServers ?? DEFAULT_ICE_SERVERS;
    this.connectTimeoutMs = options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS;
    this.webrtcTimeoutMs = options.webrtcTimeoutMs ?? WEBRTC_CONNECT_TIMEOUT_MS;
    this.onConnected = options.onConnected;
    this.onDisconnected = options.onDisconnected;
    this.onPeerConnected = options.onPeerConnected;
    this.onFallbackHint = options.onFallbackHint;
    this.onMessage = options.onMessage;
    this.createWebSocket =
      options.createWebSocket ?? ((url) => new WebSocket(url) as unknown as MinimalWebSocket);

    if (typeof RTCPeerConnection === 'undefined') {
      this.onFallbackHint?.('webrtc-unavailable');
      this.onDisconnected?.();
      return;
    }

    this.connect();
  }

  get isConnected(): boolean {
    if (this.destroyed) return false;
    return this.wsConnected || this.hasOpenDataChannel();
  }

  get hasP2pPeer(): boolean {
    return !this.destroyed && this.hasOpenDataChannel();
  }

  get peerCount(): number {
    let count = 0;
    for (const link of this.links.values()) {
      if (link.open && link.dc?.readyState === 'open') count += 1;
    }
    return count;
  }

  private hasOpenDataChannel(): boolean {
    for (const link of this.links.values()) {
      if (link.open && link.dc?.readyState === 'open') return true;
    }
    return false;
  }

  private connect(): void {
    if (this.destroyed) return;
    this.cleanupSocket();

    let ws: MinimalWebSocket;
    try {
      ws = this.createWebSocket(this.wsUrl);
    } catch {
      this.handleSignalingUnavailable();
      return;
    }
    this.ws = ws;

    this.connectTimer = setTimeout(() => {
      if (this.destroyed || this.ws !== ws || this.wsConnected) return;
      try {
        ws.close(1000, 'Connect timeout');
      } catch {
        // ignore
      }
      this.handleSignalingUnavailable();
    }, this.connectTimeoutMs);

    ws.onopen = () => {
      if (this.destroyed || this.ws !== ws) return;
      if (this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.wsConnected = true;
      this.everConnected = true;
      this.reconnectAttempts = 0;
      this.sendSignal({ t: 'hello', from: this.selfPeerId, senderId: this.senderId });
      this.startPingLoop();
      this.onConnected?.(`cf-worker:${this.wsUrl}`);
    };

    ws.onmessage = (ev) => {
      if (this.destroyed || this.ws !== ws) return;
      const msg = parseWorkerSignalMessage(ev.data);
      if (!msg) return;
      if (msg.t === 'welcome') {
        if (this.selfPeerId !== msg.peerId) {
          this.selfPeerId = msg.peerId;
          this.sendSignal({ t: 'hello', from: this.selfPeerId, senderId: this.senderId });
        }
        return;
      }
      if (msg.from === this.selfPeerId) return;
      void this.handleSignal(msg);
    };

    ws.onerror = () => {
      // Handled deterministically in onclose / connectTimer
    };

    ws.onclose = () => {
      if (this.destroyed || this.ws !== ws) return;
      const wasConnected = this.wsConnected;
      this.cleanupSocket();

      if (!this.everConnected) {
        // Worker not deployed or unreachable -> hand off quietly to fallback without spamming retries
        this.handleSignalingUnavailable();
        return;
      }

      if (wasConnected && !this.hasOpenDataChannel()) {
        this.onDisconnected?.();
      }

      if (this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        const delayMs = [2000, 5000, 12000][this.reconnectAttempts] ?? 12000;
        this.reconnectAttempts += 1;
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this.connect();
        }, delayMs);
      } else {
        this.onFallbackHint?.('signaling-disconnected');
      }
    };
  }

  private handleSignalingUnavailable(): void {
    this.cleanupSocket();
    if (!this.hasOpenDataChannel()) {
      this.onFallbackHint?.('signaling-unavailable');
      this.onDisconnected?.();
    }
  }

  private startPingLoop(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (this.destroyed || !this.ws || this.ws.readyState !== 1) return;
      try {
        this.ws.send('ping');
      } catch {
        // ignore
      }
    }, SIGNAL_PING_INTERVAL_MS);
  }

  private cleanupSocket(): void {
    this.wsConnected = false;
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private sendSignal(msg: Exclude<WorkerSignalMessage, { t: 'bye' } | { t: 'welcome' }>): void {
    if (this.destroyed || !this.ws || !this.wsConnected || this.ws.readyState !== 1) return;
    try {
      this.ws.send(JSON.stringify(msg));
    } catch {
      // ignore transient socket errors
    }
  }

  private createPeerLink(peerId: string): PeerLinkState | null {
    const existing = this.links.get(peerId);
    if (existing) return existing;
    if (this.links.size >= MAX_RTC_PEERS) return null;

    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({ iceServers: this.iceServers });
    } catch {
      this.onFallbackHint?.('webrtc-init-failed');
      return null;
    }

    const link: PeerLinkState = {
      peerId,
      pc,
      dc: null,
      open: false,
      failed: false,
      pendingIce: [],
      remoteDescSet: false,
      connectTimer: null,
    };
    this.links.set(peerId, link);

    pc.onicecandidate = (ev) => {
      if (this.destroyed || !ev.candidate) return;
      const cand =
        typeof ev.candidate.toJSON === 'function'
          ? ev.candidate.toJSON()
          : {
              candidate: ev.candidate.candidate,
              sdpMid: ev.candidate.sdpMid,
              sdpMLineIndex: ev.candidate.sdpMLineIndex,
            };
      this.sendSignal({
        t: 'ice',
        from: this.selfPeerId,
        to: peerId,
        candidate: cand,
      });
    };

    pc.ondatachannel = (ev) => {
      if (this.destroyed) return;
      this.attachDataChannel(link, ev.channel);
    };

    pc.onconnectionstatechange = () => {
      if (this.destroyed) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.markLinkFailed(link);
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (this.destroyed) return;
      if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
        this.markLinkFailed(link);
      }
    };

    link.connectTimer = setTimeout(() => {
      link.connectTimer = null;
      if (!this.destroyed && !link.open) {
        this.markLinkFailed(link);
      }
    }, this.webrtcTimeoutMs);

    return link;
  }

  private attachDataChannel(link: PeerLinkState, dc: RTCDataChannel): void {
    link.dc = dc;
    dc.binaryType = 'arraybuffer';

    dc.onopen = () => {
      if (this.destroyed) return;
      link.open = true;
      link.failed = false;
      if (link.connectTimer) {
        clearTimeout(link.connectTimer);
        link.connectTimer = null;
      }
      this.flushPendingTo(link);
      this.onPeerConnected?.(link.peerId);
    };

    dc.onclose = () => {
      if (this.destroyed) return;
      link.open = false;
    };

    dc.onerror = () => {
      if (this.destroyed) return;
      this.markLinkFailed(link);
    };

    dc.onmessage = (ev) => {
      if (this.destroyed) return;
      const bytes =
        ev.data instanceof ArrayBuffer
          ? new Uint8Array(ev.data)
          : ArrayBuffer.isView(ev.data)
            ? new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength)
            : null;
      if (!bytes || bytes.byteLength > MAX_MQTT_PAYLOAD_BYTES) return;
      const unframed = unframeWithSender(bytes);
      if (!unframed || unframed.senderId === this.senderId) return;
      this.onMessage(unframed.payload, unframed.senderId);
    };
  }

  private markLinkFailed(link: PeerLinkState): void {
    link.open = false;
    link.failed = true;
    if (link.connectTimer) {
      clearTimeout(link.connectTimer);
      link.connectTimer = null;
    }
    try {
      link.dc?.close();
    } catch {
      // ignore
    }
    try {
      link.pc.close();
    } catch {
      // ignore
    }
    this.links.delete(link.peerId);
    if (!this.hasOpenDataChannel()) {
      this.onFallbackHint?.('webrtc-blocked');
    }
  }

  private closeLinkQuietly(peerId: string): void {
    const link = this.links.get(peerId);
    if (!link) return;
    if (link.connectTimer) {
      clearTimeout(link.connectTimer);
      link.connectTimer = null;
    }
    try {
      link.dc?.close();
    } catch {
      // ignore
    }
    try {
      link.pc.close();
    } catch {
      // ignore
    }
    this.links.delete(peerId);
  }

  private async handleSignal(msg: Exclude<WorkerSignalMessage, { t: 'welcome' }>): Promise<void> {
    if (this.destroyed) return;

    if (msg.t === 'bye') {
      this.closeLinkQuietly(msg.from);
      return;
    }

    if (msg.t === 'hello') {
      const existing = this.links.get(msg.from);
      // Ignore duplicate `hello` while a link to this peer is already open or actively negotiating
      // (a peer sends `hello` on open and again on `welcome`; re-calling initiateOffer corrupts the PC).
      if (existing && !existing.failed) {
        return;
      }
      if (this.selfPeerId < msg.from) {
        await this.initiateOffer(msg.from);
      } else {
        this.sendSignal({ t: 'hello', from: this.selfPeerId, senderId: this.senderId });
      }
      return;
    }

    if (msg.to !== this.selfPeerId) return;

    if (msg.t === 'offer') {
      let link = this.links.get(msg.from);
      if (link && link.pc.signalingState !== 'stable') {
        if (this.selfPeerId < msg.from) {
          return;
        }
        this.closeLinkQuietly(msg.from);
        link = undefined;
      }
      if (!link) {
        link = this.createPeerLink(msg.from) ?? undefined;
      }
      if (!link) return;

      try {
        await link.pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
        if (this.destroyed) return;
        link.remoteDescSet = true;
        await this.flushPendingIce(link);
        const answer = await link.pc.createAnswer();
        if (this.destroyed || !answer.sdp) return;
        await link.pc.setLocalDescription(answer);
        if (this.destroyed) return;
        this.sendSignal({
          t: 'answer',
          from: this.selfPeerId,
          to: msg.from,
          sdp: answer.sdp,
          senderId: this.senderId,
        });
      } catch {
        this.markLinkFailed(link);
      }
      return;
    }

    if (msg.t === 'answer') {
      const link = this.links.get(msg.from);
      if (!link || link.pc.signalingState !== 'have-local-offer') return;
      try {
        await link.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
        if (this.destroyed) return;
        link.remoteDescSet = true;
        await this.flushPendingIce(link);
      } catch {
        this.markLinkFailed(link);
      }
      return;
    }

    if (msg.t === 'ice') {
      const link = this.links.get(msg.from);
      if (!link) return;
      if (!link.remoteDescSet) {
        if (link.pendingIce.length < 32) {
          link.pendingIce.push(msg.candidate);
        }
        return;
      }
      try {
        await link.pc.addIceCandidate(msg.candidate);
      } catch {
        // ignore stale ICE candidate
      }
    }
  }

  private async initiateOffer(peerId: string): Promise<void> {
    const link = this.createPeerLink(peerId);
    if (!link) return;

    try {
      const dc = link.pc.createDataChannel('yjs-e2ee', { ordered: true });
      this.attachDataChannel(link, dc);
      const offer = await link.pc.createOffer();
      if (this.destroyed || !offer.sdp) return;
      await link.pc.setLocalDescription(offer);
      if (this.destroyed) return;
      this.sendSignal({
        t: 'offer',
        from: this.selfPeerId,
        to: peerId,
        sdp: offer.sdp,
        senderId: this.senderId,
      });
    } catch {
      this.markLinkFailed(link);
    }
  }

  private async flushPendingIce(link: PeerLinkState): Promise<void> {
    const queued = link.pendingIce.splice(0, link.pendingIce.length);
    for (const candidate of queued) {
      if (this.destroyed) return;
      try {
        await link.pc.addIceCandidate(candidate);
      } catch {
        // ignore
      }
    }
  }

  private flushPendingTo(link: PeerLinkState): void {
    if (!link.dc || link.dc.readyState !== 'open' || this.pendingQueue.length === 0) return;
    const queued = this.pendingQueue.splice(0, this.pendingQueue.length);
    for (const framed of queued) {
      try {
        link.dc.send(framed as unknown as ArrayBufferView<ArrayBuffer>);
      } catch {
        break;
      }
    }
  }

  publish(payload: Uint8Array): void {
    if (this.destroyed || payload.byteLength > MAX_MQTT_PAYLOAD_BYTES) return;
    const framed = frameWithSender(this.senderId, payload);

    let sentToAny = false;
    for (const link of this.links.values()) {
      if (link.open && link.dc && link.dc.readyState === 'open') {
        try {
          link.dc.send(framed as unknown as ArrayBufferView<ArrayBuffer>);
          sentToAny = true;
        } catch {
          // ignore per-peer send failure
        }
      }
    }

    if (!sentToAny && this.pendingQueue.length < 32) {
      this.pendingQueue.push(framed);
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.pendingQueue = [];
    for (const link of this.links.values()) {
      if (link.connectTimer) clearTimeout(link.connectTimer);
      try {
        link.dc?.close();
      } catch {
        // ignore
      }
      try {
        link.pc.close();
      } catch {
        // ignore
      }
    }
    this.links.clear();
    this.cleanupSocket();
  }
}
