import { describe, expect, it } from 'vitest';
import {
  buildConnectPacket,
  buildPublishPacket,
  buildSubscribePacket,
  decodeRemainingLength,
  encodeRemainingLength,
  frameWithSender,
  parseMqttPackets,
  unframeWithSender,
} from './mqttTransport';

describe('MQTT 3.1.1 binary framing & packet codec', () => {
  it('round-trips variable-byte remaining length up to multi-byte sizes', () => {
    for (const n of [0, 1, 127, 128, 16383, 16384, 250000]) {
      const encoded = new Uint8Array(encodeRemainingLength(n));
      const decoded = decodeRemainingLength(encoded, 0);
      expect(decoded).toEqual({ length: n, bytesRead: encoded.length });
    }
  });

  it('builds valid CONNECT and SUBSCRIBE packets', () => {
    const conn = buildConnectPacket('cp-test-1', 60);
    expect(conn[0]).toBe(0x10);
    expect(new TextDecoder().decode(conn)).toContain('MQTT');
    expect(new TextDecoder().decode(conn)).toContain('cp-test-1');

    const sub = buildSubscribePacket(7, 'coding-pages/v1/demo');
    expect(sub[0]).toBe(0x82);
    expect(new TextDecoder().decode(sub)).toContain('coding-pages/v1/demo');
  });

  it('round-trips binary PUBLISH packets and handles concatenated frames', () => {
    const payloadA = new Uint8Array([0, 1, 2, 255, 128, 42]);
    const payloadB = new Uint8Array(300).fill(9);

    const pktA = buildPublishPacket('coding-pages/v1/room-1', payloadA);
    const pktB = buildPublishPacket('coding-pages/v1/room-1', payloadB);
    const connack = new Uint8Array([0x20, 0x02, 0x00, 0x00]);
    const suback = new Uint8Array([0x90, 0x03, 0x00, 0x01, 0x00]);

    const combined = new Uint8Array(connack.length + suback.length + pktA.length + pktB.length);
    combined.set(connack, 0);
    combined.set(suback, connack.length);
    combined.set(pktA, connack.length + suback.length);
    combined.set(pktB, connack.length + suback.length + pktA.length);

    const parsed = parseMqttPackets(combined);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toEqual({ type: 'connack', returnCode: 0 });
    expect(parsed[1]).toEqual({ type: 'suback', packetId: 1, returnCode: 0 });
    expect(parseMqttPackets(new Uint8Array([0x90, 0x03, 0x00, 0x01, 0x80]))).toEqual([
      { type: 'suback', packetId: 1, returnCode: 0x80 },
    ]);
    expect(parsed[2]).toEqual({
      type: 'publish',
      topic: 'coding-pages/v1/room-1',
      payload: payloadA,
      retain: false,
    });
    expect(parsed[3]).toEqual({
      type: 'publish',
      topic: 'coding-pages/v1/room-1',
      payload: payloadB,
      retain: false,
    });

    // RETAIN=1 encrypted snapshot and 0-byte retained clear packet
    const retained = buildPublishPacket('coding-pages/v1/room-1/state', payloadA, { retain: true });
    expect(retained[0]).toBe(0x31);
    expect(parseMqttPackets(retained)).toEqual([
      {
        type: 'publish',
        topic: 'coding-pages/v1/room-1/state',
        payload: payloadA,
        retain: true,
      },
    ]);

    const clearRetained = buildPublishPacket('coding-pages/v1/room-1/state', new Uint8Array(0), {
      retain: true,
    });
    expect(clearRetained[0]).toBe(0x31);
    expect(parseMqttPackets(clearRetained)).toEqual([
      {
        type: 'publish',
        topic: 'coding-pages/v1/room-1/state',
        payload: new Uint8Array(0),
        retain: true,
      },
    ]);
  });

  it('frames and unframes sender clientID cleanly', () => {
    const raw = new Uint8Array([10, 20, 30]);
    const framed = frameWithSender(305419896, raw);
    const unframed = unframeWithSender(framed);

    expect(unframed).not.toBeNull();
    expect(unframed!.senderId).toBe(305419896);
    expect(Array.from(unframed!.payload)).toEqual([10, 20, 30]);
    expect(unframeWithSender(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});
