import { describe, expect, it } from 'vitest';
import {
  CURATED_NOSTR_RELAYS,
  HybridP2pFirstTransport,
  type RelayTransport,
} from './relayTransport';
import type { ActiveSyncTransport } from '@/types';

describe('HybridP2pFirstTransport (P2P-first with automatic MQTT fallback)', () => {
  it('stays purely on P2P WebRTC with zero MQTT connections when a P2P peer joins', async () => {
    const p2pPublished: Uint8Array[] = [];
    let mqttCreated = 0;
    const transitions: ActiveSyncTransport[] = [];

    const transport = new HybridP2pFirstTransport({
      topic: 'test-topic-p2p',
      senderId: 1,
      fallbackTimeoutMs: 40,
      onTransportChange: (t) => transitions.push(t),
      onMessage: () => {},
      createP2p: (opts): RelayTransport => {
        setTimeout(() => {
          opts.onConnected?.('cf-worker:wss://coding-signaling.ghpages.workers.dev/signal/test');
          opts.onPeerConnected?.('peer-1');
        }, 5);
        return {
          isConnected: true,
          publish: (p) => p2pPublished.push(p),
          destroy: () => {},
        };
      },
      createMqtt: (): RelayTransport => {
        mqttCreated += 1;
        return { isConnected: true, publish: () => {}, destroy: () => {} };
      },
    });

    await new Promise((r) => setTimeout(r, 70));
    transport.publish(new Uint8Array([1, 2, 3]));

    expect(mqttCreated).toBe(0);
    expect(p2pPublished).toHaveLength(1);
    expect(transitions).toEqual(['p2p']);
    transport.destroy();
  });

  it('automatically fails over to MQTT and flushes queued packets when P2P fails or times out', async () => {
    const mqttPublished: Uint8Array[] = [];
    const transitions: ActiveSyncTransport[] = [];
    let connectedEndpoint = '';

    const transport = new HybridP2pFirstTransport({
      topic: 'test-topic-failover',
      senderId: 2,
      fallbackTimeoutMs: 30,
      onConnected: (ep) => {
        connectedEndpoint = ep;
      },
      onTransportChange: (t) => transitions.push(t),
      onMessage: () => {},
      createP2p: (): RelayTransport => {
        // Simulates stalled Nostr relays / blocked WebRTC (never calls onConnected)
        return { isConnected: false, publish: () => {}, destroy: () => {} };
      },
      createMqtt: (opts): RelayTransport => {
        setTimeout(() => opts.onConnected?.('wss://broker.emqx.io:8084/mqtt'), 10);
        return {
          isConnected: true,
          publish: (p) => mqttPublished.push(p),
          destroy: () => {},
        };
      },
    });

    // Publish before fallback completes — should be buffered and flushed to MQTT!
    transport.publish(new Uint8Array([9, 8, 7]));
    await new Promise((r) => setTimeout(r, 80));

    expect(connectedEndpoint).toContain('broker.emqx.io');
    expect(transitions).toEqual(['p2p', 'mqtt']);
    expect(mqttPublished).toHaveLength(1);
    expect(Array.from(mqttPublished[0])).toEqual([9, 8, 7]);
    transport.destroy();
  });

  it('bridges asymmetric peers when P2P is healthy locally but remote peer falls back to MQTT', async () => {
    const mqttPublished: Uint8Array[] = [];
    const received: number[] = [];
    const transitions: ActiveSyncTransport[] = [];
    let triggerIncomingMqtt: ((payload: Uint8Array, senderId: number) => void) | null = null;

    const transport = new HybridP2pFirstTransport({
      topic: 'test-topic-asym',
      senderId: 3,
      fallbackTimeoutMs: 25,
      onTransportChange: (t) => transitions.push(t),
      onMessage: (payload) => received.push(payload[0]),
      createP2p: (opts): RelayTransport => {
        setTimeout(
          () =>
            opts.onConnected?.(
              'cf-worker:wss://coding-signaling.ghpages.workers.dev/signal/test',
            ),
          5,
        );
        return { isConnected: true, publish: () => {}, destroy: () => {} };
      },
      createMqtt: (opts): RelayTransport => {
        triggerIncomingMqtt = opts.onMessage;
        setTimeout(() => opts.onConnected?.('wss://broker.emqx.io:8084/mqtt'), 5);
        return {
          isConnected: true,
          publish: (p) => mqttPublished.push(p),
          destroy: () => {},
        };
      },
    });

    await new Promise((r) => setTimeout(r, 60));
    // Standby MQTT is listening, but hasn't published yet
    expect(mqttPublished).toHaveLength(0);
    expect(transitions).toEqual(['p2p']);

    // Firewall-blocked peer sends a message over MQTT fallback
    triggerIncomingMqtt!(new Uint8Array([42]), 99);
    transport.publish(new Uint8Array([43]));

    expect(received).toEqual([42]);
    expect(mqttPublished).toHaveLength(1);
    expect(Array.from(mqttPublished[0])).toEqual([43]);
    expect(transitions[transitions.length - 1]).toBe('mqtt');
    transport.destroy();
  });

  it('keeps P2P status when Tier 1 falls back to MQTT-signaled WebRTC P2P', async () => {
    const transitions: ActiveSyncTransport[] = [];
    let emitInnerMessage: ((payload: Uint8Array, senderId: number) => void) | null = null;

    const transport = new HybridP2pFirstTransport({
      topic: 'test-topic-mqtt-signaled-p2p',
      senderId: 4,
      fallbackTimeoutMs: 25,
      onTransportChange: (t) => transitions.push(t),
      onMessage: () => {},
      createP2p: (opts): RelayTransport => {
        setTimeout(() => opts.onFallbackHint?.('signaling-unavailable'), 5);
        return { isConnected: false, publish: () => {}, destroy: () => {} };
      },
      createMqtt: (opts): RelayTransport => {
        emitInnerMessage = opts.onMessage;
        setTimeout(() => {
          opts.onTransportChange?.('p2p');
          opts.onConnected?.('wss://broker.emqx.io:8084/mqtt');
        }, 10);
        return { isConnected: true, publish: () => {}, destroy: () => {} };
      },
    });

    await new Promise((r) => setTimeout(r, 50));
    // Receiving a message over MQTT-signaled WebRTC must NOT clobber status back to 'mqtt'
    emitInnerMessage!(new Uint8Array([77]), 88);

    expect(transitions[transitions.length - 1]).toBe('p2p');
    transport.destroy();
  });

  it('excludes known broken public Nostr relays from CURATED_NOSTR_RELAYS', () => {
    expect(CURATED_NOSTR_RELAYS.length).toBeGreaterThanOrEqual(3);
    expect(CURATED_NOSTR_RELAYS.some((url) => url.includes('soloco.nl'))).toBe(false);
    expect(CURATED_NOSTR_RELAYS.some((url) => url.includes('snort.social'))).toBe(false);
  });

  it('defers public MQTT retained subscription when deferRetainedSubscribe is true and P2P peer connects', async () => {
    let mqttCreated = 0;

    const transport = new HybridP2pFirstTransport({
      topic: 'test-ctrl-topic',
      retainedTopic: 'test-ctrl-topic/cmd',
      deferRetainedSubscribe: true,
      senderId: 5,
      fallbackTimeoutMs: 40,
      onMessage: () => {},
      createP2p: (opts): RelayTransport => {
        setTimeout(() => {
          opts.onConnected?.('cf-worker:wss://coding-signaling.ghpages.workers.dev/signal/ctrl');
          opts.onPeerConnected?.('peer-ctrl-1');
        }, 5);
        return {
          isConnected: true,
          hasP2pPeer: true,
          publish: () => {},
          destroy: () => {},
        };
      },
      createMqtt: (): RelayTransport => {
        mqttCreated += 1;
        return { isConnected: true, publish: () => {}, destroy: () => {} };
      },
    });

    await new Promise((r) => setTimeout(r, 70));
    expect(mqttCreated).toBe(0);
    expect(transport.hasP2pPeer).toBe(true);
    transport.destroy();
  });

  it('starts MQTT fallback immediately in parallel when startFallbackImmediately is true (avoids double ICE stall)', async () => {
    let mqttCreated = 0;
    const mqttPublished: Uint8Array[] = [];

    const transport = new HybridP2pFirstTransport({
      topic: 'test-fast-fallback',
      senderId: 9,
      startFallbackImmediately: true,
      fallbackTimeoutMs: 5000,
      onMessage: () => {},
      createP2p: (): RelayTransport => ({
        isConnected: false,
        hasP2pPeer: false,
        publish: () => {},
        destroy: () => {},
      }),
      createMqtt: (opts): RelayTransport => {
        mqttCreated += 1;
        setTimeout(() => opts.onConnected?.('wss://broker.emqx.io:8084/mqtt'), 5);
        return {
          isConnected: true,
          publish: (p) => mqttPublished.push(p),
          destroy: () => {},
        };
      },
    });

    // MQTT starts at t=0 (not waiting 5000ms for fallbackTimeoutMs!)
    expect(mqttCreated).toBe(1);
    transport.publish(new Uint8Array([1, 2, 3]));
    await new Promise((r) => setTimeout(r, 25));
    expect(mqttPublished.length).toBeGreaterThanOrEqual(1);
    transport.destroy();
  });
});
