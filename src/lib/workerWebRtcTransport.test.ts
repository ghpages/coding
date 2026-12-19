import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  WorkerWebRtcTransport,
  buildSignalingWsUrl,
  parseWorkerSignalMessage,
  resolveSignalingWsBaseUrl,
  sanitizeSignalingTopic,
  type MinimalWebSocket,
} from './workerWebRtcTransport';

class FakeSignalingSocket implements MinimalWebSocket {
  readyState = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  sent: string[] = [];
  closed = false;

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({});
  }

  simulateOpen(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  simulateMessage(data: unknown): void {
    this.onmessage?.({ data });
  }
}

class FakeRTCDataChannel {
  binaryType = 'arraybuffer';
  readyState: RTCDataChannelState = 'connecting';
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  sent: Uint8Array[] = [];

  send(data: ArrayBufferView | ArrayBuffer): void {
    const bytes =
      data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    this.sent.push(new Uint8Array(bytes));
  }

  close(): void {
    this.readyState = 'closed';
  }
}

class FakeRTCPeerConnection {
  signalingState: RTCSignalingState = 'stable';
  connectionState: RTCPeerConnectionState = 'new';
  iceConnectionState: RTCIceConnectionState = 'new';
  onicecandidate: ((ev: { candidate: RTCIceCandidate | null }) => void) | null = null;
  ondatachannel: ((ev: { channel: FakeRTCDataChannel }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  channel: FakeRTCDataChannel | null = null;

  createDataChannel(): FakeRTCDataChannel {
    this.channel = new FakeRTCDataChannel();
    return this.channel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=offer\r\n' };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: 'v=0\r\no=- 2 2 IN IP4 127.0.0.1\r\ns=answer\r\n' };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    if (desc.type === 'offer') this.signalingState = 'have-local-offer';
    if (desc.type === 'answer') this.signalingState = 'stable';
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    if (desc.type === 'offer') this.signalingState = 'have-remote-offer';
    if (desc.type === 'answer') this.signalingState = 'stable';
  }

  async addIceCandidate(): Promise<void> {}

  close(): void {
    this.connectionState = 'closed';
  }
}

describe('workerWebRtcTransport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalizes signaling URLs and sanitizes opaque topics into safe path segments', () => {
    expect(resolveSignalingWsBaseUrl('https://sig.example.workers.dev/')).toBe(
      'wss://sig.example.workers.dev',
    );
    expect(sanitizeSignalingTopic('coding-pages/v2/abcdef0123456789')).toBe(
      'coding-pages-v2-abcdef0123456789',
    );
    expect(
      buildSignalingWsUrl('coding-pages/v2/abcdef0123456789', 'https://sig.example.workers.dev'),
    ).toBe('wss://sig.example.workers.dev/signal/coding-pages-v2-abcdef0123456789');
  });

  it('validates signaling JSON frames and ignores keepalive pong / malformed messages', () => {
    expect(parseWorkerSignalMessage('pong')).toBeNull();
    expect(parseWorkerSignalMessage('not-json')).toBeNull();
    expect(parseWorkerSignalMessage(JSON.stringify({ t: 'welcome', peerId: 'p-srv12345' }))).toEqual({
      t: 'welcome',
      peerId: 'p-srv12345',
    });
    expect(parseWorkerSignalMessage(JSON.stringify({ t: 'hello', from: 'peer-1', senderId: 42 }))).toEqual({
      t: 'hello',
      from: 'peer-1',
      senderId: 42,
    });
    expect(parseWorkerSignalMessage(JSON.stringify({ t: 'bye', from: 'peer-1' }))).toEqual({
      t: 'bye',
      from: 'peer-1',
    });
    expect(
      parseWorkerSignalMessage(
        JSON.stringify({
          t: 'offer',
          from: 'peer-1',
          to: 'peer-2',
          sdp: 'short',
        }),
      ),
    ).toBeNull();
  });

  it('triggers immediate fallback hint without retry spam when signaling Worker fails initial connect', () => {
    vi.stubGlobal('RTCPeerConnection', FakeRTCPeerConnection);

    const sockets: FakeSignalingSocket[] = [];
    const fallbackHints: string[] = [];
    const disconnected = vi.fn();

    const transport = new WorkerWebRtcTransport({
      topic: 'coding-pages/v2/abcdef0123456789',
      senderId: 100,
      signalingBaseUrl: 'wss://coding-signaling.ghpages.workers.dev',
      onFallbackHint: (reason) => fallbackHints.push(reason),
      onDisconnected: disconnected,
      onMessage: () => {},
      createWebSocket: () => {
        const s = new FakeSignalingSocket();
        sockets.push(s);
        return s;
      },
    });

    expect(sockets).toHaveLength(1);
    sockets[0].close();

    expect(fallbackHints).toEqual(['signaling-unavailable']);
    expect(disconnected).toHaveBeenCalledTimes(1);
    expect(transport.isConnected).toBe(false);
    transport.destroy();
  });

  it('exchanges WebRTC signaling via Worker socket and routes Yjs data purely over RTCDataChannel', async () => {
    const pcs: FakeRTCPeerConnection[] = [];
    vi.stubGlobal(
      'RTCPeerConnection',
      class extends FakeRTCPeerConnection {
        constructor() {
          super();
          pcs.push(this);
        }
      },
    );

    const sockets: FakeSignalingSocket[] = [];
    const receivedByB: Array<{ payload: Uint8Array; senderId: number }> = [];
    const peerConnectedA: string[] = [];

    const transportA = new WorkerWebRtcTransport({
      topic: 'coding-pages/v2/room-e2e-topic-12345',
      senderId: 1,
      signalingBaseUrl: 'wss://coding-signaling.ghpages.workers.dev',
      onPeerConnected: (peerId) => peerConnectedA.push(peerId),
      onMessage: () => {},
      createWebSocket: () => {
        const s = new FakeSignalingSocket();
        sockets.push(s);
        return s;
      },
    });

    const transportB = new WorkerWebRtcTransport({
      topic: 'coding-pages/v2/room-e2e-topic-12345',
      senderId: 2,
      signalingBaseUrl: 'wss://coding-signaling.ghpages.workers.dev',
      onMessage: (payload, senderId) => receivedByB.push({ payload, senderId }),
      createWebSocket: () => {
        const s = new FakeSignalingSocket();
        sockets.push(s);
        return s;
      },
    });

    // Helper: route all queued signaling messages between the two mock sockets (like SignalingRoom DO)
    const pumpSignaling = async () => {
      for (let round = 0; round < 6; round += 1) {
        const fromA = sockets[0].sent.splice(0);
        const fromB = sockets[1].sent.splice(0);
        for (const msg of fromA) sockets[1].simulateMessage(msg);
        for (const msg of fromB) sockets[0].simulateMessage(msg);
        await new Promise((r) => setTimeout(r, 5));
      }
    };

    sockets[0].simulateOpen();
    sockets[1].simulateOpen();
    await pumpSignaling();

    expect(pcs).toHaveLength(2);
    // Connect the two mock DataChannels (whichever side was offerer created `channel`)
    const offererPc = pcs[0].channel ? pcs[0] : pcs[1];
    const answererPc = offererPc === pcs[0] ? pcs[1] : pcs[0];
    const chOfferer = offererPc.channel!;
    const chAnswerer = new FakeRTCDataChannel();
    answererPc.ondatachannel?.({ channel: chAnswerer });

    // Wire DataChannel delivery bidirectionally
    const origSendOfferer = chOfferer.send.bind(chOfferer);
    chOfferer.send = (data) => {
      origSendOfferer(data);
      const bytes =
        data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      chAnswerer.onmessage?.({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    };
    const origSendAnswerer = chAnswerer.send.bind(chAnswerer);
    chAnswerer.send = (data) => {
      origSendAnswerer(data);
      const bytes =
        data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      chOfferer.onmessage?.({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    };

    chOfferer.readyState = 'open';
    chAnswerer.readyState = 'open';
    chOfferer.onopen?.();
    chAnswerer.onopen?.();

    // Clear signaling sockets to verify zero Yjs data ever touches the Cloudflare Worker
    sockets[0].sent.length = 0;
    sockets[1].sent.length = 0;

    transportA.publish(new Uint8Array([9, 8, 7, 6]));

    expect(receivedByB).toHaveLength(1);
    expect(Array.from(receivedByB[0].payload)).toEqual([9, 8, 7, 6]);
    expect(receivedByB[0].senderId).toBe(1);
    expect(peerConnectedA).toHaveLength(1);
    // Worker sockets received ZERO data frames!
    expect(sockets[0].sent).toHaveLength(0);
    expect(sockets[1].sent).toHaveLength(0);

    transportA.destroy();
    transportB.destroy();
  });

  it('ignores duplicate hello frames during negotiation and emits webrtc-blocked when ICE fails under strict UDP firewall', async () => {
    const pcs: FakeRTCPeerConnection[] = [];
    let offerCount = 0;
    vi.stubGlobal(
      'RTCPeerConnection',
      class extends FakeRTCPeerConnection {
        constructor() {
          super();
          pcs.push(this);
        }
        override async createOffer(): Promise<RTCSessionDescriptionInit> {
          offerCount += 1;
          return super.createOffer();
        }
      },
    );

    const sockets: FakeSignalingSocket[] = [];
    const fallbackHints: string[] = [];

    const transport = new WorkerWebRtcTransport({
      topic: 'coding-pages/v2/firewall-ice-test',
      senderId: 10,
      signalingBaseUrl: 'wss://coding-signaling.ghpages.workers.dev',
      onFallbackHint: (reason) => fallbackHints.push(reason),
      onMessage: () => {},
      createWebSocket: () => {
        const s = new FakeSignalingSocket();
        sockets.push(s);
        return s;
      },
    });

    sockets[0].simulateOpen();
    // Server assigns peerId 'p-0001' (< 'p-9999', so this side initiates offer)
    sockets[0].simulateMessage(JSON.stringify({ t: 'welcome', peerId: 'p-0001' }));

    // Simulate two back-to-back hello frames from remote peer (onopen + post-welcome)
    sockets[0].simulateMessage(JSON.stringify({ t: 'hello', from: 'p-9999', senderId: 20 }));
    sockets[0].simulateMessage(JSON.stringify({ t: 'hello', from: 'p-9999', senderId: 20 }));
    await new Promise((r) => setTimeout(r, 20));

    // Must create ONLY ONE RTCPeerConnection and ONE offer (never corrupt negotiation or fail over!)
    expect(pcs).toHaveLength(1);
    expect(offerCount).toBe(1);
    expect(fallbackHints).toEqual([]);

    // Now simulate strict corporate firewall blocking UDP -> ICE fails
    pcs[0].iceConnectionState = 'failed';
    pcs[0].oniceconnectionstatechange?.();

    expect(fallbackHints).toEqual(['webrtc-blocked']);
    transport.destroy();
  });
});
