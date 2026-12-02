# Architecture

`coding-pages` runs entirely as static files on GitHub Pages with no custom backend server or database.

## System Overview

```mermaid
flowchart TB
  subgraph Host["Browser A (Host)"]
    direction TB
    DocA["Y.Doc (code, output, drawings)"]
    CryptoA["AES-256-GCM + AAD (roomId)"]
    BcA["BroadcastChannel (same browser)"]
    IdbA["IndexedDB (offline & history)"]
    DocA --> CryptoA
    DocA --> BcA
    DocA --> IdbA
  end

  subgraph Guest["Browser B (Approved Guest)"]
    direction TB
    DocB["Y.Doc (code, output, drawings)"]
    CryptoB["AES-256-GCM + AAD (roomId)"]
    BcB["BroadcastChannel (same browser)"]
    IdbB["IndexedDB (offline & history)"]
    DocB --> CryptoB
    DocB --> BcB
    DocB --> IdbB
  end

  Relay["Public MQTT-over-WSS Relay (emqx.io <-> mosquitto.org failover)<br/>Cannot decrypt · Cannot enumerate rooms · Cannot forge host signature"]

  BcA -. "Zero-network local tab sync" .- BcB
  CryptoA <-->|"WSS Ciphertext Only<br/>Topic: coding-pages/v1/t/<sha256>"| Relay
  CryptoB <-->|"WSS Ciphertext Only<br/>Topic: coding-pages/v1/t/<sha256>"| Relay
```

## Module Layout

- **`src/lib/`** — Deep, framework-agnostic domain modules:
  - `crypto.ts` — Web Crypto primitives: CSPRNG IDs, AES-256-GCM + AAD, ECDH P-256 + HKDF-SHA-256 key wrapping, ECDSA P-256 host signing, SAS codes, and SHA-256 opaque MQTT topic derivation.
  - `accessControl.ts` — Signed Host Approval state machine (`knock` / `approve` / `deny` / `rekey` / `role-update` / `revoked`) with strict schema validation, replay sequence checks, and pending queue bounds.
  - `collab.ts` — `CollabSession` wrapping `Y.Doc`, `Y.UndoManager`, `y-indexeddb`, `BroadcastChannel`, opaque-topic `MqttRelayTransport`, awareness CSS sanitizer, IV replay cache, and shared output sync.
  - `mqttTransport.ts` — Zero-dependency MQTT 3.1.1 over WSS binary client with automatic broker failover and payload size caps.
  - `sessionStore.ts` — IndexedDB (`coding-pages-meta`) repository for Saved Sessions and per-room Edit Revisions, with full room cleanup (`deleteSessionAndRoomData`, `clearAllLocalData`).
  - `lineDiff.ts` & `editHistory.ts` — LCS-based unified line diff engine, hunk collapser, deterministic 7-char revision hashes, and 3-second idle-debounced `EditHistoryTracker`.
  - `snapshot.ts` — Bounded `lz-string` `#s=` snapshot encoding and `#k=` / `#h=` URL builders.
- **`src/runtime/`** — Isolated execution sandboxes (`jsSandbox.ts`, `pySandbox.ts`, `dartSandbox.ts`, `kotlinRunner.ts`, `runner.ts`).
- **`src/hooks/`** — Focused React hooks (`useRoomSession.ts`, `useRuntimeExecution.ts`, `useSplitPane.ts`, `useCopyFeedback.ts`).
- **`src/components/`** — Modular GitHub Primer + shadcn/ui components (`HeaderToolbar`, `CodeEditor`, `ConsolePanel`, `OutputTab`, `HistoryTab`, `RoomAccessTab`, `ApprovalActions`, `WaitingRoom`, `StatusBar`, `ErrorBoundary`).

## Real-Time Collaboration (`src/lib/collab.ts`, `src/lib/mqttTransport.ts`)

1. **CRDT State (`Y.Doc`)**
   - `yText` (`doc.getText('codemirror')`): collaborative editor buffer with local per-user undo/redo via `Y.UndoManager`.
   - `yMeta` (`doc.getMap('meta')`): synchronizes the active runtime language (`javascript`, `typescript`, `python`, `kotlin`, `dart`).
   - `yOutput` (`doc.getArray('output')`) & `yOutputMeta` (`doc.getMap('outputMeta')`): synchronizes execution console logs (capped at 500 entries / 16 KB per entry), run status, duration, and runner attribution (`name`, `color`). View-only guests execute locally without overwriting room output.
   - `yDrawings` (`doc.getArray('drawings')`): synchronizes PyTogether-style collaborative drawing annotations (**Pen**, **Highlighter**, **Arrow**, **Box**, **Eraser**) stored in scroll-relative coordinates so strokes stay aligned with scrolling code lines and also support a toggleable solid dot-grid **Whiteboard** mode.
   - `Awareness`: broadcasts sanitized display name, Primer hex color, and live cursor/selection ranges.
2. **Why Static GitHub Pages Uses Public MQTT-over-WSS Relays (vs Conclave / WebRTC)**
   - **GitHub Pages limitation:** GitHub Pages is a pure static file CDN (HTTP GET only). It has no server-side sockets and cannot directly bridge two browsers behind residential or corporate NATs.
   - **Comparison with Conclave (WebRTC + PeerJS):** Even WebRTC P2P tools like [Conclave](https://conclave-team.github.io/conclave-site/#is-webrtc-secure) require a publicly reachable **Signaling Server** (PeerJS) and **STUN** servers for initial SDP/ICE exchange. Once connected, data travels directly peer-to-peer—which works well on open networks, but frequently stalls at `ice=checking` behind symmetric NATs, VPNs, or corporate firewalls unless a public **TURN** relay server is also provisioned.
   - **`coding-pages` approach:** Encrypts every Yjs CRDT message inside the browser with **AES-256-GCM + AAD** and publishes ciphertext only over standard TLS WebSockets (`wss://broker.emqx.io:8084/mqtt` with automatic failover to `wss://test.mosquitto.org:8081/mqtt`) using **opaque SHA-256 hashed topics** (`coding-pages/v1/t/<sha256>`). This achieves near-100% firewall traversal with zero backend ops while keeping public brokers cryptographically blind.
3. **Three-Layer Sync & Persistence**
   - **Local persistence (`y-indexeddb` + `coding-pages-meta`)**: stores CRDT room content (`coding-pages:<roomId>`), Saved Sessions list, and Git-like Edit History revisions in IndexedDB.
   - **Same-browser tab sync (`BroadcastChannel`)**: zero-latency sync between tabs on the same browser with zero network traffic.
   - **Cross-device real-time sync (`MqttRelayTransport`)**: binary MQTT 3.1.1 over TLS WebSockets on opaque hashed topics derived from `roomId` + secret. Rotating the room key automatically rotates the MQTT topic as well.

## Undo/Redo & Git-Like Edit History (`src/lib/editHistory.ts`, `src/lib/lineDiff.ts`)

- **Instant Undo / Redo:** `CodeEditor` binds `yUndoManagerKeymap` (`Ctrl/⌘+Z`, `Ctrl/⌘+Shift+Z` / `Ctrl+Y`) and exposes Undo/Redo icon buttons in the 40px Blob Header with live disabled states.
- **Idle-Debounced Revisions:** Typing edits reset a 3-second idle timer; once typing pauses for 3 seconds (or before a code Run, or when clicking **Checkpoint**), an immutable revision with a 7-char hash and `+N -M` diffstat is saved to IndexedDB.
- **Compare & Restore:** Any revision can be compared against its parent revision (`Commit diff`) or against the current working buffer (`vs Current`) using GitHub-style unified diffs, and restored in one click (creating a new `Restored from <hash>` record without losing history).

## Offline Snapshots (`src/lib/snapshot.ts`)

- Clicking **Snapshot** (or running `:share` in Vim) serializes `{ v: 1, lang, code }`, compresses it synchronously with `lz-string`, and writes it to `#s=<payload>`.
- Decoding enforces strict length limits (64 KB encoded / 512 KB decompressed / 256 KB code) to guard against decompression bombs.

## UI & Design System

- Built with **React 19**, **Tailwind CSS v4**, and **shadcn/ui** (Radix UI primitives in `src/components/ui/`).
- Semantic tokens in `src/index.css` implement **GitHub Primer Dark Default** and **GitHub Primer Light Default**, mirrored in CodeMirror 6.
- Three-band `100dvh` Operate layout:
  1. `48px` Primer inset header (`coding-pages / <room-id>`, peers, language selector, green primary **Run** action, Snapshot, Vim, theme, and Access toggles).
  2. Resizable split pane (horizontal on `> 820px`, vertical stack on `≤ 820px`) pairing the `40px` Blob Header (filename, line/byte counts, Undo/Redo, Copy) + CodeMirror editor with the aligned `40px` Primer UnderlineNav (`Output` | `History` | `Room & Access`).
  3. `28px` status bar (`STANDARD` or Vim mode badge, sync status, `NU`/`RNU`, `WRAP`, tab size, cursor `Ln / Col`).
