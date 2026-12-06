import { randomId } from './crypto';

/**
 * Zero-dependency MQTT 3.1.1 over WebSocket binary pub/sub transport.
 *
 * Works reliably behind symmetric NAT, VPNs, corporate firewalls, and mobile
 * carrier networks where raw STUN-only WebRTC ICE hole-punching stalls.
 */

export const DEFAULT_MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
] as const;

export const MAX_MQTT_PAYLOAD_BYTES = 512 * 1024; // 512 KB cap

const PACKET_CONNECT = 1;
const PACKET_CONNACK = 2;
const PACKET_PUBLISH = 3;
const PACKET_SUBSCRIBE = 8;
const PACKET_SUBACK = 9;
const PACKET_PINGREQ = 12;
const PACKET_PINGRESP = 13;
const PACKET_DISCONNECT = 14;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function encodeRemainingLength(length: number): number[] {
  const bytes: number[] = [];
  let value = length;
  do {
    let digit = value % 128;
    value = Math.floor(value / 128);
    if (value > 0) digit |= 0x80;
    bytes.push(digit);
  } while (value > 0);
  return bytes;
}

export function decodeRemainingLength(
  buf: Uint8Array,
  offset: number,
): { length: number; bytesRead: number } | null {
  let multiplier = 1;
  let value = 0;
  let bytesRead = 0;

  while (bytesRead < 4) {
    if (offset + bytesRead >= buf.length) return null;
    const encodedByte = buf[offset + bytesRead];
    value += (encodedByte & 0x7f) * multiplier;
    bytesRead += 1;
    if ((encodedByte & 0x80) === 0) {
      return { length: value, bytesRead };
    }
    multiplier *= 128;
  }
  return null;
}

function encodeUtf8String(str: string): Uint8Array {
  const utf8 = textEncoder.encode(str);
  const out = new Uint8Array(2 + utf8.length);
  out[0] = (utf8.length >> 8) & 0xff;
  out[1] = utf8.length & 0xff;
  out.set(utf8, 2);
  return out;
}

export function buildConnectPacket(clientId: string, keepAliveSec = 60): Uint8Array {
  const proto = encodeUtf8String('MQTT');
  const clientBytes = encodeUtf8String(clientId);
  const varHeaderLen = proto.length + 4; // protocol level (1) + flags (1) + keepAlive (2)
  const remaining = encodeRemainingLength(varHeaderLen + clientBytes.length);

  const packet = new Uint8Array(1 + remaining.length + varHeaderLen + clientBytes.length);
  let i = 0;
  packet[i++] = PACKET_CONNECT << 4;
  packet.set(remaining, i);
  i += remaining.length;
  packet.set(proto, i);
  i += proto.length;
  packet[i++] = 4; // MQTT 3.1.1
  packet[i++] = 0x02; // Clean Session
  packet[i++] = (keepAliveSec >> 8) & 0xff;
  packet[i++] = keepAliveSec & 0xff;
  packet.set(clientBytes, i);
  return packet;
}

export function buildSubscribePacket(packetId: number, topic: string): Uint8Array {
  const topicBytes = encodeUtf8String(topic);
  const bodyLen = 2 + topicBytes.length + 1;
  const remaining = encodeRemainingLength(bodyLen);

  const packet = new Uint8Array(1 + remaining.length + bodyLen);
  let i = 0;
  packet[i++] = (PACKET_SUBSCRIBE << 4) | 0x02; // QoS 1 header flag required by spec
  packet.set(remaining, i);
  i += remaining.length;
  packet[i++] = (packetId >> 8) & 0xff;
  packet[i++] = packetId & 0xff;
  packet.set(topicBytes, i);
  i += topicBytes.length;
  packet[i] = 0x00; // Requested QoS 0
  return packet;
}

export function buildPublishPacket(
  topic: string,
  payload: Uint8Array,
  options?: { retain?: boolean },
): Uint8Array {
  const topicBytes = encodeUtf8String(topic);
  const bodyLen = topicBytes.length + payload.length;
  const remaining = encodeRemainingLength(bodyLen);

  const packet = new Uint8Array(1 + remaining.length + bodyLen);
  let i = 0;
  packet[i++] = (PACKET_PUBLISH << 4) | (options?.retain ? 0x01 : 0x00); // QoS 0, dup=0
  packet.set(remaining, i);
  i += remaining.length;
  packet.set(topicBytes, i);
  i += topicBytes.length;
  packet.set(payload, i);
  return packet;
}

export function buildPingReqPacket(): Uint8Array {
  return new Uint8Array([PACKET_PINGREQ << 4, 0x00]);
}

export function buildDisconnectPacket(): Uint8Array {
  return new Uint8Array([PACKET_DISCONNECT << 4, 0x00]);
}

export type ParsedMqttPacket =
  | { type: 'connack'; returnCode: number }
  | { type: 'suback'; packetId: number; returnCode: number }
  | { type: 'publish'; topic: string; payload: Uint8Array; retain: boolean }
  | { type: 'pingresp' }
  | { type: 'other'; packetType: number };

/**
 * Parses one or more concatenated MQTT 3.1.1 packets from a single WebSocket binary frame.
 */
export function parseMqttPackets(buffer: Uint8Array): ParsedMqttPacket[] {
  const packets: ParsedMqttPacket[] = [];
  let offset = 0;

  while (offset < buffer.length) {
    const header = buffer[offset];
    const packetType = header >> 4;
    const rem = decodeRemainingLength(buffer, offset + 1);
    if (!rem) break;

    const bodyStart = offset + 1 + rem.bytesRead;
    const packetEnd = bodyStart + rem.length;
    if (packetEnd > buffer.length) break;

    if (packetType === PACKET_CONNACK && rem.length >= 2) {
      packets.push({ type: 'connack', returnCode: buffer[bodyStart + 1] });
    } else if (packetType === PACKET_SUBACK && rem.length >= 2) {
      const packetId = (buffer[bodyStart] << 8) | buffer[bodyStart + 1];
      const returnCode = rem.length >= 3 ? buffer[bodyStart + 2] : 0;
      packets.push({ type: 'suback', packetId, returnCode });
    } else if (packetType === PACKET_PUBLISH && rem.length >= 2) {
      const qos = (header >> 1) & 0x03;
      const retain = Boolean(header & 0x01);
      const topicLen = (buffer[bodyStart] << 8) | buffer[bodyStart + 1];
      const topicStart = bodyStart + 2;
      const topicEnd = topicStart + topicLen;
      if (topicEnd <= packetEnd) {
        const topic = textDecoder.decode(buffer.subarray(topicStart, topicEnd));
        const payloadStart = topicEnd + (qos > 0 ? 2 : 0);
        if (payloadStart <= packetEnd && packetEnd - payloadStart <= MAX_MQTT_PAYLOAD_BYTES) {
          packets.push({
            type: 'publish',
            topic,
            payload: buffer.slice(payloadStart, packetEnd),
            retain,
          });
        }
      }
    } else if (packetType === PACKET_PINGRESP) {
      packets.push({ type: 'pingresp' });
    } else {
      packets.push({ type: 'other', packetType });
    }

    offset = packetEnd;
  }

  return packets;
}

/**
 * Wraps a Yjs message with a 4-byte sender clientID prefix so subscribers can
 * filter out their own pub/sub echoes without extra JSON overhead.
 */
export function frameWithSender(senderId: number, payload: Uint8Array): Uint8Array {
  const framed = new Uint8Array(4 + payload.length);
  const view = new DataView(framed.buffer, framed.byteOffset, 4);
  view.setUint32(0, senderId >>> 0, false);
  framed.set(payload, 4);
  return framed;
}

export function unframeWithSender(
  framed: Uint8Array,
): { senderId: number; payload: Uint8Array } | null {
  if (framed.byteLength <= 4) return null;
  const view = new DataView(framed.buffer, framed.byteOffset, 4);
  const senderId = view.getUint32(0, false);
  return { senderId, payload: framed.subarray(4) };
}

export interface MqttRelayOptions {
  topic: string;
  retainedTopic?: string;
  senderId: number;
  brokers?: readonly string[];
  onConnected?: (brokerUrl: string) => void;
  onDisconnected?: () => void;
  onMessage: (payload: Uint8Array, senderId: number) => void;
  onRetainedMessage?: (payload: Uint8Array, senderId: number) => void;
}

export class MqttRelayTransport {
  private readonly topic: string;
  private readonly retainedTopic?: string;
  private readonly senderId: number;
  private readonly brokers: readonly string[];
  private readonly onConnected?: (brokerUrl: string) => void;
  private readonly onDisconnected?: () => void;
  private readonly onMessage: (payload: Uint8Array, senderId: number) => void;
  private readonly onRetainedMessage?: (payload: Uint8Array, senderId: number) => void;

  private ws: WebSocket | null = null;
  private brokerIndex = 0;
  private subscribed = false;
  private destroyed = false;
  private reconnectAttempt = 0;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pendingQueue: Uint8Array[] = [];
  private pendingRetainedPayload: Uint8Array | null = null;

  constructor(options: MqttRelayOptions) {
    this.topic = options.topic;
    this.retainedTopic = options.retainedTopic;
    this.senderId = options.senderId >>> 0;
    this.brokers = options.brokers ?? DEFAULT_MQTT_BROKERS;
    this.onConnected = options.onConnected;
    this.onDisconnected = options.onDisconnected;
    this.onMessage = options.onMessage;
    this.onRetainedMessage = options.onRetainedMessage;
    this.connect();
  }

  get isConnected(): boolean {
    return this.subscribed && this.ws?.readyState === WebSocket.OPEN;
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
      this.ws!.send(buildPublishPacket(this.topic, framed));
    } catch {
      // Reconnect handler will recover
    }
  }

  /**
   * Publishes an MQTT RETAIN=1 encrypted state snapshot on `retainedTopic`.
   * Pass a 0-byte Uint8Array (or call `clearRetained()`) to delete the broker's retained copy.
   */
  publishRetained(payload: Uint8Array): void {
    if (this.destroyed || !this.retainedTopic || payload.byteLength > MAX_MQTT_PAYLOAD_BYTES) {
      return;
    }
    const wire = payload.byteLength === 0 ? payload : frameWithSender(this.senderId, payload);
    if (!this.isConnected) {
      this.pendingRetainedPayload = wire;
      return;
    }
    try {
      this.ws!.send(buildPublishPacket(this.retainedTopic, wire, { retain: true }));
    } catch {
      this.pendingRetainedPayload = wire;
    }
  }

  clearRetained(): void {
    this.publishRetained(new Uint8Array(0));
  }

  private connect(): void {
    if (this.destroyed || typeof WebSocket === 'undefined') return;
    this.clearTimers();
    this.subscribed = false;

    const brokerUrl = this.brokers[this.brokerIndex % this.brokers.length];
    const clientId = `cp-${randomId(8)}`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(brokerUrl, ['mqtt']);
      ws.binaryType = 'arraybuffer';
    } catch {
      this.scheduleFailover();
      return;
    }

    this.ws = ws;

    // If a broker stalls before SUBACK, fail over promptly to the next broker
    this.connectTimer = setTimeout(() => {
      if (!this.subscribed && this.ws === ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        this.scheduleFailover();
      }
    }, 6000);

    ws.onopen = () => {
      if (this.destroyed || this.ws !== ws) return;
      try {
        ws.send(buildConnectPacket(clientId, 60));
      } catch {
        this.scheduleFailover();
      }
    };

    ws.onmessage = (event: MessageEvent) => {
      if (this.destroyed || this.ws !== ws || !(event.data instanceof ArrayBuffer)) return;
      if (event.data.byteLength > MAX_MQTT_PAYLOAD_BYTES + 1024) return;
      const packets = parseMqttPackets(new Uint8Array(event.data));

      for (const pkt of packets) {
        if (pkt.type === 'connack') {
          if (pkt.returnCode === 0) {
            ws.send(buildSubscribePacket(1, this.topic));
            if (this.retainedTopic) {
              ws.send(buildSubscribePacket(2, this.retainedTopic));
            }
          } else {
            ws.close();
          }
        } else if (pkt.type === 'suback') {
          if (pkt.returnCode === 0x80) {
            ws.close();
            return;
          }
          if (pkt.packetId !== 1) continue;
          if (this.connectTimer) {
            clearTimeout(this.connectTimer);
            this.connectTimer = null;
          }
          this.subscribed = true;
          this.reconnectAttempt = 0;

          // Flush queued live messages
          const queued = this.pendingQueue;
          this.pendingQueue = [];
          for (const framed of queued) {
            ws.send(buildPublishPacket(this.topic, framed));
          }

          // Flush any pending retained snapshot / clear
          if (this.retainedTopic && this.pendingRetainedPayload !== null) {
            const retainedWire = this.pendingRetainedPayload;
            this.pendingRetainedPayload = null;
            ws.send(buildPublishPacket(this.retainedTopic, retainedWire, { retain: true }));
          }

          // Start keepalive heartbeat
          if (this.pingTimer) clearInterval(this.pingTimer);
          this.pingTimer = setInterval(() => {
            if (this.ws === ws && ws.readyState === WebSocket.OPEN) {
              ws.send(buildPingReqPacket());
            }
          }, 25000);

          this.onConnected?.(brokerUrl);
        } else if (pkt.type === 'publish' && pkt.topic === this.topic) {
          const decoded = unframeWithSender(pkt.payload);
          if (decoded && decoded.senderId !== this.senderId) {
            this.onMessage(decoded.payload, decoded.senderId);
          }
        } else if (
          pkt.type === 'publish' &&
          this.retainedTopic &&
          pkt.topic === this.retainedTopic
        ) {
          if (pkt.payload.byteLength === 0) continue;
          const decoded = unframeWithSender(pkt.payload);
          if (decoded && decoded.senderId !== this.senderId) {
            this.onRetainedMessage?.(decoded.payload, decoded.senderId);
          }
        }
      }
    };

    ws.onerror = () => {
      // onclose will trigger failover
    };

    ws.onclose = () => {
      if (this.destroyed || this.ws !== ws) return;
      const wasSubscribed = this.subscribed;
      this.subscribed = false;
      this.ws = null;
      this.clearTimers();
      if (wasSubscribed) {
        this.onDisconnected?.();
      }
      this.scheduleFailover();
    };
  }

  private scheduleFailover(): void {
    if (this.destroyed) return;
    this.clearTimers();
    this.brokerIndex = (this.brokerIndex + 1) % this.brokers.length;
    const delayMs = Math.min(8000, 600 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delayMs);
  }

  private clearTimers(): void {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearTimers();
    this.pendingQueue = [];
    this.pendingRetainedPayload = null;
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(buildDisconnectPacket());
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.subscribed = false;
  }
}

/**
 * One-shot helper that publishes an empty (0-byte) RETAIN=1 packet to wipe a retained
 * encrypted room snapshot from MQTT brokers (e.g. when a Host deletes a saved room or rotates keys).
 */
export async function clearMqttRetainedTopic(
  retainedTopic: string,
  options?: { brokers?: readonly string[]; timeoutMs?: number },
): Promise<void> {
  if (typeof WebSocket === 'undefined') return;
  const brokers = options?.brokers ?? DEFAULT_MQTT_BROKERS;
  const timeoutMs = options?.timeoutMs ?? 1500;

  await Promise.allSettled(
    brokers.map(
      (brokerUrl) =>
        new Promise<void>((resolve) => {
          let settled = false;
          let ws: WebSocket | null = null;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try {
              if (ws?.readyState === WebSocket.OPEN) {
                ws.send(buildDisconnectPacket());
              }
              ws?.close();
            } catch {
              // ignore
            }
            resolve();
          };
          const timer = setTimeout(finish, timeoutMs);
          try {
            ws = new WebSocket(brokerUrl, ['mqtt']);
            ws.binaryType = 'arraybuffer';
            ws.onopen = () => {
              try {
                ws?.send(buildConnectPacket(`cp-clr-${randomId(6)}`, 15));
              } catch {
                finish();
              }
            };
            ws.onmessage = (event: MessageEvent) => {
              if (!(event.data instanceof ArrayBuffer)) return;
              const packets = parseMqttPackets(new Uint8Array(event.data));
              for (const pkt of packets) {
                if (pkt.type === 'connack' && pkt.returnCode === 0) {
                  try {
                    ws?.send(buildPublishPacket(retainedTopic, new Uint8Array(0), { retain: true }));
                  } catch {
                    // ignore
                  }
                  setTimeout(finish, 120);
                  return;
                }
              }
            };
            ws.onerror = finish;
            ws.onclose = finish;
          } catch {
            finish();
          }
        }),
    ),
  );
}
