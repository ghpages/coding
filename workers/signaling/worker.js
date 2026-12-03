/**
 * Ephemeral WebRTC Signaling Worker for coding-pages.
 *
 * - Runs on Cloudflare Workers Free Plan using SQLite-backed Durable Objects +
 *   WebSocket Hibernation API (`new_sqlite_classes = ["SignalingRoom"]`).
 * - Strictly relays lightweight WebRTC SDP/ICE signaling JSON frames
 *   (`hello`, `offer`, `answer`, `ice`, `bye`) scoped to opaque room topics.
 * - Stores ZERO document content, ZERO snapshots, and NEVER sees room keys or code.
 * - Once RTCDataChannels open, all Yjs CRDT & Awareness traffic flows purely P2P
 *   between browsers while the Durable Object hibernates.
 */

import { DurableObject } from 'cloudflare:workers';

const MAX_PEERS_PER_ROOM = 24;
const MAX_SIGNAL_BYTES = 65_536;
const MAX_PEER_ID_LEN = 48;
const SAFE_TOPIC_RE = /^[a-zA-Z0-9._-]{8,128}$/;
const ALLOWED_SIGNAL_TYPES = new Set(['hello', 'offer', 'answer', 'ice']);

function isOriginAllowed(origin, env) {
  if (!origin) return true;
  if (/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin)) return true;
  const allowedList = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedList.length === 0) return true;
  return allowedList.includes(origin);
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '*';
  const allowOrigin = isOriginAllowed(origin, env) ? origin : 'null';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function parseSignalMessage(raw) {
  if (typeof raw !== 'string') return null;
  if (raw.length === 0 || raw.length > MAX_SIGNAL_BYTES) return null;

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  if (typeof parsed.t !== 'string' || !ALLOWED_SIGNAL_TYPES.has(parsed.t)) return null;
  if (typeof parsed.from !== 'string' || parsed.from.length === 0 || parsed.from.length > MAX_PEER_ID_LEN) {
    return null;
  }

  if (parsed.t === 'hello') {
    const senderId =
      typeof parsed.senderId === 'number' && Number.isFinite(parsed.senderId)
        ? parsed.senderId >>> 0
        : undefined;
    return { t: 'hello', from: parsed.from, ...(senderId !== undefined ? { senderId } : {}) };
  }

  if (typeof parsed.to !== 'string' || parsed.to.length === 0 || parsed.to.length > MAX_PEER_ID_LEN) {
    return null;
  }

  if (parsed.t === 'offer' || parsed.t === 'answer') {
    if (typeof parsed.sdp !== 'string' || parsed.sdp.length < 20 || parsed.sdp.length > MAX_SIGNAL_BYTES) {
      return null;
    }
    const senderId =
      typeof parsed.senderId === 'number' && Number.isFinite(parsed.senderId)
        ? parsed.senderId >>> 0
        : undefined;
    return {
      t: parsed.t,
      from: parsed.from,
      to: parsed.to,
      sdp: parsed.sdp,
      ...(senderId !== undefined ? { senderId } : {}),
    };
  }

  if (parsed.t === 'ice') {
    if (!parsed.candidate || typeof parsed.candidate !== 'object') return null;
    return {
      t: 'ice',
      from: parsed.from,
      to: parsed.to,
      candidate: parsed.candidate,
    };
  }

  return null;
}

export class SignalingRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Answer keepalive pings without waking the Durable Object isolate from hibernation.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const upgradeHeader = request.headers.get('Upgrade');
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
      return new Response('Expected Upgrade: websocket', { status: 426 });
    }

    const activeSockets = this.ctx.getWebSockets();
    if (activeSockets.length >= MAX_PEERS_PER_ROOM) {
      return new Response('Room signaling capacity reached', { status: 503 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ peerId: null });

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }

  async webSocketMessage(ws, message) {
    const signal = parseSignalMessage(message);
    if (!signal) return;

    const attachment = ws.deserializeAttachment() || { peerId: null };
    if (attachment.peerId !== signal.from) {
      ws.serializeAttachment({ peerId: signal.from });
    }

    const wire = JSON.stringify(signal);
    const sockets = this.ctx.getWebSockets();

    if (signal.to) {
      // Unicast offer/answer/ice directly to the target peer (fallback broadcast if peer hasn't registered yet)
      let delivered = false;
      for (const peer of sockets) {
        if (peer === ws) continue;
        const meta = peer.deserializeAttachment();
        if (meta && meta.peerId === signal.to) {
          try {
            peer.send(wire);
            delivered = true;
          } catch {
            // ignore dead socket
          }
        }
      }
      if (!delivered) {
        for (const peer of sockets) {
          if (peer === ws) continue;
          const meta = peer.deserializeAttachment();
          if (!meta || !meta.peerId) {
            try {
              peer.send(wire);
            } catch {
              // ignore dead socket
            }
          }
        }
      }
      return;
    }

    // Broadcast `hello` to all other connected peers in this room
    for (const peer of sockets) {
      if (peer === ws) continue;
      try {
        peer.send(wire);
      } catch {
        // ignore dead socket
      }
    }
  }

  async webSocketClose(ws, code, reason) {
    this.notifyPeerDeparted(ws);
    try {
      ws.close(code || 1000, reason || 'Closed');
    } catch {
      // ignore
    }
  }

  async webSocketError(ws) {
    this.notifyPeerDeparted(ws);
    try {
      ws.close(1011, 'Socket error');
    } catch {
      // ignore
    }
  }

  notifyPeerDeparted(ws) {
    const meta = ws.deserializeAttachment();
    if (!meta || !meta.peerId) return;
    const bye = JSON.stringify({ t: 'bye', from: meta.peerId });
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === ws) continue;
      try {
        peer.send(bye);
      } catch {
        // ignore
      }
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (request.method === 'GET' && url.pathname === '/health') {
      return new Response(
        JSON.stringify({
          ok: true,
          service: 'coding-pages-signaling',
          storage: 'ephemeral-only',
        }),
        {
          status: 200,
          headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
        },
      );
    }

    if (request.method === 'GET' && url.pathname.startsWith('/signal/')) {
      const origin = request.headers.get('Origin') || '';
      if (!isOriginAllowed(origin, env)) {
        return new Response('Origin not allowed', { status: 403, headers });
      }

      const topic = decodeURIComponent(url.pathname.slice('/signal/'.length));
      if (!SAFE_TOPIC_RE.test(topic)) {
        return new Response('Invalid signaling topic', { status: 400, headers });
      }

      const id = env.SIGNALING_ROOM.idFromName(topic);
      const stub = env.SIGNALING_ROOM.get(id);
      return stub.fetch(request);
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    });
  },
};
