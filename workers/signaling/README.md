# `coding-pages-signaling` Cloudflare Worker

Dedicated ephemeral **WebRTC Signaling** server for `coding-pages`, built on **Cloudflare Durable Objects (SQLite)** with **WebSocket Hibernation API** (supported on the Cloudflare Workers Free Plan).

## Privacy & Architecture

- **Zero document storage**: Only forwards lightweight WebRTC SDP/ICE signaling JSON messages (`hello`, `offer`, `answer`, `ice`, `bye`). Never persists code, Markdown, or snapshots.
- **Opaque topics**: Clients connect to `wss://<worker-host>/signal/<sha256-topic>`; the Worker never sees room IDs, room encryption keys (`#k=`), or plaintext.
- **P2P-first**: Once browser-to-browser `RTCDataChannel` connections open, all E2EE Yjs CRDT & Awareness packets flow purely peer-to-peer while the Durable Object hibernates.
- **Zero-wakeup keepalive**: Uses `setWebSocketAutoResponse('ping', 'pong')` so idle sockets do not wake the isolate.

## Deploy on Cloudflare Workers (Free Plan)

### Option A: Cloudflare Dashboard (GitHub Integration — recommended)

1. Open **Cloudflare Dashboard → Workers & Pages → Create → Workers → Connect to Git**.
2. Select your `coding-pages` repository.
3. Under **Advanced settings → Path**, set:
   ```
   workers/signaling
   ```
4. Click **Deploy**. Your Worker will be live at `https://coding-pages-signaling.<your-subdomain>.workers.dev`.
5. Verify health check:
   ```bash
   curl https://coding-pages-signaling.<your-subdomain>.workers.dev/health
   ```

### Option B: Wrangler CLI

```bash
cd workers/signaling
npx wrangler deploy
```

## Custom Endpoint Override

Set `VITE_SIGNALING_WS_URL` at build time if you host this Worker under a different subdomain or custom domain:

```bash
VITE_SIGNALING_WS_URL=wss://your-signaling-worker.example.workers.dev npm run build
```
