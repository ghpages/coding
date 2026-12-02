# Architecture

`coding-pages` runs entirely as static files on GitHub Pages with no custom backend server or database.

## System Overview

```text
Browser A (Device 1)                         Browser B (Device 2 / Incognito)
┌────────────────────────────────────┐      ┌────────────────────────────────────┐
│ CodeMirror 6 + @replit/codemirror-vim │   │ CodeMirror 6 + @replit/codemirror-vim │
│  └── y-codemirror.next binding     │      │  └── y-codemirror.next binding     │
│       └── Y.Doc (yText + yMeta)    │◄────►│       └── Y.Doc (yText + yMeta)    │
│            ├── MQTT-over-WSS Relay │      │            ├── MQTT-over-WSS Relay │
│            ├── BroadcastChannel    │      │            ├── BroadcastChannel    │
│            └── y-indexeddb (local) │      │            └── y-indexeddb (local) │
└────────────────────────────────────┘      └────────────────────────────────────┘
```

## Real-Time Collaboration (`src/lib/collab.ts`, `src/lib/mqttTransport.ts`)

1. **CRDT State (`Y.Doc`)**
   - `yText` (`doc.getText('codemirror')`): stores the collaborative editor buffer with shared undo/redo via `Y.UndoManager`.
   - `yMeta` (`doc.getMap('meta')`): synchronizes the active runtime language (`javascript`, `typescript`, `python`, `kotlin`, `dart`) across every participant in the room.
   - `yOutput` (`doc.getArray('output')`) & `yOutputMeta` (`doc.getMap('outputMeta')`): synchronizes execution console logs, run status, duration, and runner attribution (`name`, `color`) across everyone in the room (encrypted with the same AES-256-GCM room key; View-only guests run locally without overwriting room output).
   - `Awareness`: broadcasts each peer's display name, Primer avatar color, and live cursor/selection ranges rendered by `y-codemirror.next`.
2. **Three-Layer Sync & Persistence**
   - **Local persistence (`y-indexeddb`)**: persists room content in IndexedDB (`coding-pages:<roomId>`) so page reloads keep your work even offline.
   - **Same-browser tab sync (`BroadcastChannel`)**: zero-latency synchronization between tabs on the same browser (`coding-pages:room:<roomId>`).
   - **Cross-device real-time sync (`MqttRelayTransport`)**: zero-dependency MQTT 3.1.1 binary pub/sub over TLS WebSockets (`wss://broker.emqx.io:8084/mqtt` with automatic failover to `wss://test.mosquitto.org:8081/mqtt`) on topic `coding-pages/v1/room/<roomId>`. Works reliably across symmetric NAT, corporate firewalls, VPNs, and mobile networks where STUN-only WebRTC ICE stalls. Each binary frame carries a 4-byte sender `clientID` prefix for instant echo filtering, runs standard `y-protocols/sync` SyncStep1/SyncStep2 convergence, heartbeats awareness every 20s, and prunes stale disconnected peers automatically.
3. **Seed Safety**
   - Starter code is inserted only when opening a newly generated room (no `?room=` query parameter) after IndexedDB hydration confirms the document is empty. Joining an existing `?room=<id>` never injects starter templates over peers' content.

## Offline Snapshots (`src/lib/snapshot.ts`)

- Clicking **Snapshot** (or running `:share` in Vim) serializes `{ v: 1, lang, code }`, compresses it synchronously with `lz-string` (`compressToEncodedURIComponent`), and writes it to `#s=<payload>`.
- Opening a `#s=...` link hydrates a fresh local room with that snapshot's language and code and displays a subtle banner allowing the user to switch the URL to a live `?room=` link at any time.

## UI & Design System

- Built with **React 19**, **Tailwind CSS v4**, and **shadcn/ui** (Radix UI primitives in `src/components/ui/`).
- Semantic tokens in `src/index.css` implement **GitHub Primer Dark Default** and **GitHub Primer Light Default**, mirrored in CodeMirror 6's syntax highlighting theme.
- Three-band `100dvh` Operate layout:
  1. `48px` Primer inset header (`coding-pages / <room-id>` breadcrumb, peers, language selector, green primary **Run** action, Snapshot, Vim, theme, and Shortcuts toggles).
  2. Resizable split pane (horizontal on `> 820px`, vertical stack on `≤ 820px`) pairing the `40px` Blob Header + CodeMirror editor with the aligned `40px` Primer UnderlineNav (`Output` | `Shortcuts & Room`).
  3. `28px` Vim status bar (`NORMAL`/`INSERT`/`VISUAL`, sync status, `NU`/`RNU`, `WRAP`, tab size, cursor `Ln / Col`).
