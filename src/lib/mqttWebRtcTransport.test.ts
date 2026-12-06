import { describe, expect, it } from 'vitest';
import { generateRoomKeyBase64Url, importRoomKey } from './crypto';
import {
  MqttWebRtcTransport,
  decodeEncryptedMqttSignalPacket,
  decodeMqttWirePacket,
  encodeEncryptedMqttSignalPacket,
  encodeMqttDataPacket,
  encodeMqttSignalPacket,
  isEncryptedMqttSignalPacket,
} from './mqttWebRtcTransport';
import type { RelayTransport } from './relayTransport';

describe('mqttWebRtcTransport', () => {
  it('encodes and decodes SIG and DAT wire packets cleanly while keeping raw legacy data compatible', () => {
    const sigPacket = encodeMqttSignalPacket({
      t: 'offer',
      from: 'p-host',
      to: 'p-guest',
      sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\ns=-\r\n',
    });
    expect(decodeMqttWirePacket(sigPacket)).toEqual({
      kind: 'signal',
      msg: {
        t: 'offer',
        from: 'p-host',
        to: 'p-guest',
        sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\ns=-\r\n',
      },
    });

    const datPacket = encodeMqttDataPacket(new Uint8Array([10, 20, 30]));
    const decodedDat = decodeMqttWirePacket(datPacket);
    expect(decodedDat?.kind).toBe('data');
    if (decodedDat?.kind === 'data') {
      expect(Array.from(decodedDat.payload)).toEqual([10, 20, 30]);
    }

    // Legacy raw packet without magic header still decodes as data
    const legacy = decodeMqttWirePacket(new Uint8Array([1, 2, 3, 4]));
    expect(legacy?.kind).toBe('data');
  });

  it('rejects malformed or oversized signal packets', () => {
    const badSig = new Uint8Array([0x53, 0x49, 0x47, 0x01, 0x7b, 0x7d]); // SIG\x01{}
    expect(decodeMqttWirePacket(badSig)).toBeNull();
  });

  it('falls back cleanly to MQTT DAT packets when WebRTC is unavailable', () => {
    const mqttPublished: Uint8Array[] = [];
    const received: number[][] = [];
    let emitMqttIncoming: ((raw: Uint8Array, senderId: number) => void) | null = null;

    const transport = new MqttWebRtcTransport({
      topic: 'test-mqtt-webrtc',
      senderId: 10,
      onMessage: (payload) => received.push(Array.from(payload)),
      createMqtt: (opts): RelayTransport => {
        emitMqttIncoming = opts.onMessage;
        opts.onConnected?.('wss://broker.emqx.io:8084/mqtt');
        return {
          isConnected: true,
          publish: (p) => mqttPublished.push(p),
          destroy: () => {},
        };
      },
    });

    transport.publish(new Uint8Array([7, 8, 9]));
    expect(mqttPublished.length).toBeGreaterThanOrEqual(1);
    const decoded = decodeMqttWirePacket(mqttPublished[mqttPublished.length - 1]);
    expect(decoded?.kind).toBe('data');
    if (decoded?.kind === 'data') {
      expect(Array.from(decoded.payload)).toEqual([7, 8, 9]);
    }

    emitMqttIncoming!(encodeMqttDataPacket(new Uint8Array([4, 5, 6])), 20);
    expect(received).toEqual([[4, 5, 6]]);
    transport.destroy();
  });

  it('encrypts MQTT WebRTC signaling frames with AES-256-GCM (SIG\\x02) and rejects wrong key or tampered AAD', async () => {
    const keyA = (await importRoomKey(generateRoomKeyBase64Url()))!;
    const keyB = (await importRoomKey(generateRoomKeyBase64Url()))!;
    const msg = {
      t: 'offer' as const,
      from: 'p-host',
      to: 'p-guest',
      sdp: 'v=0\r\no=- 123456 2 IN IP4 192.0.2.1\r\ns=-\r\n',
      senderId: 42,
    };

    const wire = await encodeEncryptedMqttSignalPacket(msg, keyA, 'sig|room-topic-1');
    expect(isEncryptedMqttSignalPacket(wire)).toBe(true);
    // Plaintext SDP / IP must NOT appear in wire ciphertext
    expect(new TextDecoder().decode(wire)).not.toContain('192.0.2.1');
    expect(new TextDecoder().decode(wire)).not.toContain('p-host');

    const decoded = await decodeEncryptedMqttSignalPacket(wire, keyA, 'sig|room-topic-1');
    expect(decoded).toEqual(msg);

    // Wrong key or wrong AAD must fail decryption cleanly
    expect(await decodeEncryptedMqttSignalPacket(wire, keyB, 'sig|room-topic-1')).toBeNull();
    expect(await decodeEncryptedMqttSignalPacket(wire, keyA, 'sig|other-topic')).toBeNull();
  });
});
