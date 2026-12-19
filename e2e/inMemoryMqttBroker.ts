import type { BrowserContext, WebSocketRoute } from '@playwright/test';

export interface RecordedMqttPublish {
  topic: string;
  retain: boolean;
  payload: Uint8Array;
  magic: string;
}

interface BrokerClient {
  ws: WebSocketRoute;
  topics: Set<string>;
}

function encodeRemainingLength(length: number): number[] {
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

function decodeRemainingLength(
  buf: Uint8Array,
  offset: number,
): { length: number; bytesRead: number } | null {
  let multiplier = 1;
  let value = 0;
  let bytesRead = 0;
  while (bytesRead < 4) {
    if (offset + bytesRead >= buf.length) return null;
    const b = buf[offset + bytesRead];
    value += (b & 0x7f) * multiplier;
    bytesRead += 1;
    if ((b & 0x80) === 0) return { length: value, bytesRead };
    multiplier *= 128;
  }
  return null;
}

function buildPublishPacket(topic: string, payload: Uint8Array, retain = false): Buffer {
  const topicBytes = Buffer.from(topic, 'utf8');
  const bodyLen = 2 + topicBytes.length + payload.byteLength;
  const remaining = encodeRemainingLength(bodyLen);
  const out = Buffer.allocUnsafe(1 + remaining.length + bodyLen);
  let i = 0;
  out[i++] = 0x30 | (retain ? 0x01 : 0x00);
  for (const b of remaining) out[i++] = b;
  out[i++] = (topicBytes.length >> 8) & 0xff;
  out[i++] = topicBytes.length & 0xff;
  topicBytes.copy(out, i);
  i += topicBytes.length;
  Buffer.from(payload).copy(out, i);
  return out;
}

function magicOf(payload: Uint8Array): string {
  // MqttRelayTransport prepends a 4-byte senderId before MqttWebRtcTransport's 4-byte magic (SIG\x02 / DAT\x01)
  if (payload.byteLength >= 8) {
    const inner = payload.subarray(4, 8);
    if (inner[0] === 0x53 && inner[1] === 0x49 && inner[2] === 0x47 && inner[3] === 0x02) {
      return 'SIG2';
    }
    if (inner[0] === 0x53 && inner[1] === 0x49 && inner[2] === 0x47 && inner[3] === 0x01) {
      return 'SIG1';
    }
    if (inner[0] === 0x44 && inner[1] === 0x41 && inner[2] === 0x54 && inner[3] === 0x01) {
      return 'DAT1';
    }
  }
  return 'RAW';
}

/**
 * Deterministic in-process MQTT 3.1.1 over WebSocket broker for Playwright E2E firewall tests.
 * Intercepts `broker.emqx.io` / `test.mosquitto.org` connections via `context.routeWebSocket`
 * so firewall-failover E2E tests run offline with zero external broker flakiness and full
 * payload inspection (verifying E2EE ciphertext and `SIG\x02` vs `DAT\x01` traffic).
 */
export class InMemoryMqttBroker {
  private clients = new Set<BrokerClient>();
  private retained = new Map<string, Uint8Array>();
  readonly publishes: RecordedMqttPublish[] = [];

  async attachToContext(context: BrowserContext): Promise<void> {
    await context.routeWebSocket(/wss:\/\/(broker\.emqx\.io|test\.mosquitto\.org)/, (ws) => {
      const client: BrokerClient = { ws, topics: new Set() };
      this.clients.add(client);

      ws.onMessage((msg) => {
        if (typeof msg === 'string') return;
        const buf = new Uint8Array(msg);
        this.handleStream(client, buf);
      });

      ws.onClose(() => {
        this.clients.delete(client);
      });
    });
  }

  private handleStream(client: BrokerClient, buf: Uint8Array): void {
    let offset = 0;
    while (offset < buf.length) {
      const header = buf[offset];
      const type = header >> 4;
      const flags = header & 0x0f;
      const rem = decodeRemainingLength(buf, offset + 1);
      if (!rem) break;
      const bodyStart = offset + 1 + rem.bytesRead;
      const bodyEnd = bodyStart + rem.length;
      if (bodyEnd > buf.length) break;
      const body = buf.subarray(bodyStart, bodyEnd);
      offset = bodyEnd;

      if (type === 1) {
        // CONNECT -> CONNACK
        client.ws.send(Buffer.from([0x20, 0x02, 0x00, 0x00]));
      } else if (type === 8) {
        // SUBSCRIBE -> SUBACK + any retained message
        if (body.length < 4) continue;
        const pktIdHi = body[0];
        const pktIdLo = body[1];
        const topicLen = (body[2] << 8) | body[3];
        if (4 + topicLen > body.length) continue;
        const topic = Buffer.from(body.subarray(4, 4 + topicLen)).toString('utf8');
        client.topics.add(topic);
        client.ws.send(Buffer.from([0x90, 0x03, pktIdHi, pktIdLo, 0x00]));
        const retainedPayload = this.retained.get(topic);
        if (retainedPayload && retainedPayload.byteLength > 0) {
          client.ws.send(buildPublishPacket(topic, retainedPayload, true));
        }
      } else if (type === 3) {
        // PUBLISH
        if (body.length < 2) continue;
        const topicLen = (body[0] << 8) | body[1];
        const qos = (flags >> 1) & 0x03;
        const retain = (flags & 0x01) === 1;
        const payloadStart = 2 + topicLen + (qos > 0 ? 2 : 0);
        if (payloadStart > body.length) continue;
        const topic = Buffer.from(body.subarray(2, 2 + topicLen)).toString('utf8');
        const payload = new Uint8Array(body.subarray(payloadStart));

        this.publishes.push({
          topic,
          retain,
          payload,
          magic: magicOf(payload),
        });

        if (retain) {
          if (payload.byteLength === 0) {
            this.retained.delete(topic);
          } else {
            this.retained.set(topic, payload);
          }
        }

        if (payload.byteLength > 0) {
          const out = buildPublishPacket(topic, payload, false);
          for (const other of this.clients) {
            if (other !== client && other.topics.has(topic)) {
              try {
                other.ws.send(out);
              } catch {
                // ignore closed peer
              }
            }
          }
        }
      } else if (type === 12) {
        // PINGREQ -> PINGRESP
        client.ws.send(Buffer.from([0xd0, 0x00]));
      }
    }
  }
}
