import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';

const ALLOWED_SIGNAL_TYPES = new Set(['hello', 'offer', 'answer', 'ice']);

export interface RecordedSignalFrame {
  topic: string;
  raw: string;
  type: string;
}

export interface LocalSignalingServer {
  url: string;
  port: number;
  connectedTopics: string[];
  frames: RecordedSignalFrame[];
  close: () => Promise<void>;
}

/**
 * Local in-process WebSocket signaling server mirroring `workers/signaling/worker.js`
 * (`welcome`, `hello`, `offer`, `answer`, `ice`, `bye`, `ping`/`pong`).
 *
 * Used by Playwright E2E tests to run real browser-to-browser WebRTC P2P connections
 * deterministically while asserting that ZERO document plaintext ever traverses signaling.
 */
export async function startLocalSignalingServer(): Promise<LocalSignalingServer> {
  const rooms = new Map<string, Map<WebSocket, string>>();
  const connectedTopics: string[] = [];
  const frames: RecordedSignalFrame[] = [];

  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'local-e2e-signaling', storage: 'ephemeral-only' }));
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = req.url ?? '';
    if (!url.startsWith('/signal/')) {
      socket.destroy();
      return;
    }
    const topic = decodeURIComponent(url.slice('/signal/'.length));
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, topic);
    });
  });

  wss.on('connection', (ws: WebSocket, topic: string) => {
    connectedTopics.push(topic);
    let peers = rooms.get(topic);
    if (!peers) {
      peers = new Map();
      rooms.set(topic, peers);
    }
    const peerId = `p-${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    peers.set(ws, peerId);
    ws.send(JSON.stringify({ t: 'welcome', peerId }));

    ws.on('message', (data) => {
      const raw = typeof data === 'string' ? data : data.toString('utf8');
      if (raw === 'ping') {
        ws.send('pong');
        return;
      }
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object' || typeof parsed.t !== 'string') return;
      if (!ALLOWED_SIGNAL_TYPES.has(parsed.t)) return;

      frames.push({ topic, raw, type: parsed.t });

      const stamped = { ...parsed, from: peerId };
      const wire = JSON.stringify(stamped);
      const roomPeers = rooms.get(topic);
      if (!roomPeers) return;

      if (typeof stamped.to === 'string') {
        for (const [peerWs, pid] of roomPeers) {
          if (peerWs !== ws && pid === stamped.to && peerWs.readyState === WebSocket.OPEN) {
            peerWs.send(wire);
            break;
          }
        }
        return;
      }

      for (const [peerWs] of roomPeers) {
        if (peerWs !== ws && peerWs.readyState === WebSocket.OPEN) {
          peerWs.send(wire);
        }
      }
    });

    const cleanup = () => {
      const roomPeers = rooms.get(topic);
      if (!roomPeers) return;
      roomPeers.delete(ws);
      const bye = JSON.stringify({ t: 'bye', from: peerId });
      for (const [peerWs] of roomPeers) {
        if (peerWs.readyState === WebSocket.OPEN) {
          peerWs.send(bye);
        }
      }
      if (roomPeers.size === 0) {
        rooms.delete(topic);
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const port = addr.port;

  return {
    url: `ws://127.0.0.1:${port}`,
    port,
    connectedTopics,
    frames,
    close: async () => {
      for (const client of wss.clients) {
        try {
          client.close();
        } catch {
          // ignore
        }
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
