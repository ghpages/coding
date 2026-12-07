import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import {
  MAX_MQTT_PAYLOAD_BYTES,
  frameWithSender,
  unframeWithSender,
} from './mqttTransport';
import type { RelayTransport } from './relayTransport';
import { resolveAppBasePath, sanitizeRoomId } from './snapshot';

export interface ManualP2pSignal {
  v: 1;
  type: 'offer' | 'answer';
  sdp: string;
  roomId: string;
  roomKeyB64?: string;
  role?: 'editor' | 'viewer';
}

const MAX_ENCODED_SIGNAL_CHARS = 12_288;
const MAX_SDP_CHARS = 65_536;

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

export function encodeManualP2pSignal(signal: ManualP2pSignal): string {
  return compressToEncodedURIComponent(JSON.stringify(signal));
}

export function decodeManualP2pSignal(raw: string): ManualP2pSignal | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let encoded = trimmed;
  const hashIdx = trimmed.indexOf('#p2p=');
  if (hashIdx !== -1) {
    encoded = trimmed.slice(hashIdx + '#p2p='.length).trim();
  } else if (encoded.startsWith('p2p=')) {
    encoded = encoded.slice('p2p='.length).trim();
  }

  if (!encoded || encoded.length > MAX_ENCODED_SIGNAL_CHARS) return null;

  try {
    const json = decompressFromEncodedURIComponent(encoded);
    if (!json || json.length > MAX_SDP_CHARS + 1024) return null;
    const parsed = JSON.parse(json) as Partial<ManualP2pSignal>;
    if (
      parsed.v !== 1 ||
      (parsed.type !== 'offer' && parsed.type !== 'answer') ||
      typeof parsed.sdp !== 'string' ||
      parsed.sdp.length < 20 ||
      parsed.sdp.length > MAX_SDP_CHARS ||
      typeof parsed.roomId !== 'string'
    ) {
      return null;
    }

    const roomId = sanitizeRoomId(parsed.roomId);
    if (!roomId) return null;

    let roomKeyB64: string | undefined;
    if (typeof parsed.roomKeyB64 === 'string' && parsed.roomKeyB64.trim()) {
      const candidate = parsed.roomKeyB64.trim();
      if (/^[A-Za-z0-9_-]{32,64}$/.test(candidate)) {
        roomKeyB64 = candidate;
      }
    }

    const role =
      parsed.role === 'viewer' || parsed.role === 'editor' ? parsed.role : undefined;

    return {
      v: 1,
      type: parsed.type,
      sdp: parsed.sdp,
      roomId,
      roomKeyB64,
      ...(role ? { role } : {}),
    };
  } catch {
    return null;
  }
}

export function buildManualP2pOfferUrl(baseHref: string, signal: ManualP2pSignal): string {
  const url = new URL(baseHref);
  const basePath = resolveAppBasePath(url.pathname);
  url.pathname = `${basePath}${sanitizeRoomId(signal.roomId)}`;
  url.searchParams.delete('room');
  url.searchParams.delete('access');
  url.searchParams.delete('sync');
  url.hash = `#p2p=${encodeManualP2pSignal(signal)}`;
  return url.toString();
}

function waitForIceGathering(pc: RTCPeerConnection, maxWaitMs = 1800): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = setTimeout(finish, maxWaitMs);
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

export interface ManualP2pTransportOptions {
  senderId: number;
  iceServers?: RTCIceServer[];
  iceGatherTimeoutMs?: number;
  onOpen?: () => void;
  onClose?: () => void;
  onMessage: (payload: Uint8Array, senderId: number) => void;
}

/**
 * Zero-relay 1-on-1 direct WebRTC DataChannel transport established by exchanging
 * lz-string compressed SDP Offer / Answer URL hashes (works even on offline LANs).
 */
export class ManualP2pTransport implements RelayTransport {
  private readonly senderId: number;
  private readonly iceServers: RTCIceServer[];
  private readonly iceGatherTimeoutMs: number;
  private readonly onOpen?: () => void;
  private readonly onClose?: () => void;
  private readonly onMessage: (payload: Uint8Array, senderId: number) => void;

  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private expectedRoomId: string | null = null;
  private pendingQueue: Uint8Array[] = [];
  private destroyed = false;

  constructor(options: ManualP2pTransportOptions) {
    this.senderId = options.senderId >>> 0;
    this.iceServers = options.iceServers ?? DEFAULT_ICE_SERVERS;
    this.iceGatherTimeoutMs = options.iceGatherTimeoutMs ?? 1800;
    this.onOpen = options.onOpen;
    this.onClose = options.onClose;
    this.onMessage = options.onMessage;
  }

  get isConnected(): boolean {
    return !this.destroyed && this.dc?.readyState === 'open';
  }

  private bindDataChannel(channel: RTCDataChannel): void {
    this.dc = channel;
    channel.binaryType = 'arraybuffer';

    channel.onopen = () => {
      if (this.destroyed) return;
      this.flushPending();
      this.onOpen?.();
    };

    channel.onclose = () => {
      if (!this.destroyed) {
        this.onClose?.();
      }
    };

    channel.onmessage = (event: MessageEvent) => {
      if (this.destroyed) return;
      const handleBytes = (bytes: Uint8Array) => {
        if (this.destroyed || bytes.byteLength > MAX_MQTT_PAYLOAD_BYTES) return;
        const unframed = unframeWithSender(bytes);
        if (!unframed || unframed.senderId === this.senderId) return;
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

  private createPeerConnection(): RTCPeerConnection {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC RTCPeerConnection is unavailable in this browser.');
    }
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    this.pc = pc;
    pc.onconnectionstatechange = () => {
      if (
        !this.destroyed &&
        (pc.connectionState === 'failed' ||
          pc.connectionState === 'closed' ||
          pc.connectionState === 'disconnected')
      ) {
        this.onClose?.();
      }
    };
    return pc;
  }

  async createOffer(
    roomId: string,
    baseHref: string,
    roomKeyB64?: string | null,
    role?: 'editor' | 'viewer',
  ): Promise<{ offerCode: string; offerUrl: string }> {
    const pc = this.createPeerConnection();
    this.expectedRoomId = roomId;

    const dc = pc.createDataChannel('coding-pages-yjs', { ordered: true });
    this.bindDataChannel(dc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc, this.iceGatherTimeoutMs);

    const localSdp = pc.localDescription?.sdp;
    if (!localSdp) {
      throw new Error('Failed to gather WebRTC SDP offer.');
    }

    const signal: ManualP2pSignal = {
      v: 1,
      type: 'offer',
      sdp: localSdp,
      roomId,
      roomKeyB64: roomKeyB64 || undefined,
      ...(role ? { role } : {}),
    };

    return {
      offerCode: encodeManualP2pSignal(signal),
      offerUrl: buildManualP2pOfferUrl(baseHref, signal),
    };
  }

  async acceptAnswer(rawAnswer: string): Promise<void> {
    if (!this.pc || this.destroyed) {
      throw new Error('Create a P2P offer first before pasting an answer.');
    }
    const signal = decodeManualP2pSignal(rawAnswer);
    if (!signal || signal.type !== 'answer') {
      throw new Error('Invalid P2P answer code.');
    }
    if (this.expectedRoomId && signal.roomId !== this.expectedRoomId) {
      throw new Error(`Answer belongs to room "${signal.roomId}", not "${this.expectedRoomId}".`);
    }
    await this.pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
  }

  async acceptOfferAndCreateAnswer(rawOffer: string): Promise<{
    answerCode: string;
    roomId: string;
    roomKeyB64?: string;
    role?: 'editor' | 'viewer';
  }> {
    const signal = decodeManualP2pSignal(rawOffer);
    if (!signal || signal.type !== 'offer') {
      throw new Error('Invalid P2P offer link or code.');
    }

    const pc = this.createPeerConnection();
    this.expectedRoomId = signal.roomId;

    pc.ondatachannel = (event) => {
      if (!this.destroyed) {
        this.bindDataChannel(event.channel);
      }
    };

    await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceGathering(pc, this.iceGatherTimeoutMs);

    const localSdp = pc.localDescription?.sdp;
    if (!localSdp) {
      throw new Error('Failed to gather WebRTC SDP answer.');
    }

    const answerSignal: ManualP2pSignal = {
      v: 1,
      type: 'answer',
      sdp: localSdp,
      roomId: signal.roomId,
    };

    return {
      answerCode: encodeManualP2pSignal(answerSignal),
      roomId: signal.roomId,
      roomKeyB64: signal.roomKeyB64,
      role: signal.role,
    };
  }

  private flushPending(): void {
    if (!this.isConnected || this.pendingQueue.length === 0) return;
    const queued = this.pendingQueue.splice(0, this.pendingQueue.length);
    for (const framed of queued) {
      try {
        this.dc!.send(framed as Uint8Array<ArrayBuffer>);
      } catch {
        // ignore closed channel
      }
    }
  }

  publish(payload: Uint8Array): void {
    if (this.destroyed || payload.byteLength > MAX_MQTT_PAYLOAD_BYTES) return;
    const framed = frameWithSender(this.senderId, payload);
    if (!this.isConnected) {
      if (this.pendingQueue.length < 32) {
        this.pendingQueue.push(framed);
      }
      return;
    }
    try {
      this.dc!.send(framed as Uint8Array<ArrayBuffer>);
    } catch {
      // ignore
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.pendingQueue = [];
    try {
      this.dc?.close();
    } catch {
      // ignore
    }
    try {
      this.pc?.close();
    } catch {
      // ignore
    }
    this.dc = null;
    this.pc = null;
  }
}
