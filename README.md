# coding-pages

**English** | [繁體中文](README.zh-TW.md) · [Live Coding Pad](https://ghpages.github.io/coding/) · [Guide & Docs](https://ghpages.github.io/coding/docs.html) · [MCP Page](https://ghpages.github.io/coding/mcp.html)

[![Devcontainer](https://img.shields.io/badge/devcontainer-ready-blue.svg)](.devcontainer/README.md)

Serverless real-time collaborative coding pad built for **GitHub Pages** with **GitHub Primer + shadcn/ui**, featuring **end-to-end encryption (AES-256-GCM)**, **signed Host Approval (ECDSA + ECDH + SAS)**, **PyTogether-style Draw Over Code & Whiteboard**, **IndexedDB saved sessions**, **Undo/Redo + Git-like edit history with diff compare & restore**, **optional Vim keybindings**, **offline URL snapshots**, and **JavaScript / TypeScript / Python (Pyodide Wasm) / Kotlin / Dart** execution.

## Features

- **Collaborative Draw Over Code & Whiteboard (Serverless Yjs CRDT)**
  - Click **Draw** in the editor header to sketch with **Pen**, **Highlighter**, **Arrow**, **Box**, or **Eraser** directly over your code—strokes stay anchored to the exact code lines when scrolling!
  - Toggle **Board** inside the drawing toolbar to switch between transparent **Draw Over Code** and a clean dot-grid **Whiteboard**.
  - Synced in real time through the same **AES-256-GCM** encrypted `Y.Doc` (`yDrawings`) and persisted in IndexedDB—zero extra backend required.
- **CodeMirror 6 + Undo/Redo + Git-Like Edit History**
  - Built-in **Undo** (`Ctrl/⌘+Z`) and **Redo** (`Ctrl/⌘+Shift+Z` / `Ctrl+Y`) backed by `Y.UndoManager` with toolbar controls in the editor header.
  - **Git-like Edit History (`History` tab):** Automatically records revisions in local IndexedDB after 3 seconds of idle typing, before each code run, or via manual **Checkpoints**.
  - **Unified Diff Compare & Restore:** Inspect line-by-line additions/deletions (`Commit diff` or `vs Current` buffer) with GitHub-style unified diffs and restore any version in one click.
- **IndexedDB Saved Sessions**
  - Automatically remembers coding sessions you create or join in local IndexedDB (`Room & Access` → **Saved Sessions**) with code previews, language tags, inline renaming, one-click room switching, per-room deletion, and a one-click **Clear all** local wipe.
- **Optional Vim Mode (`@replit/codemirror-vim`)**
  - Standard editor keymap by default (`STANDARD`); toggle Vim mode anytime from the top toolbar (`Vim` button, persisted in `localStorage`) with live statusline (`NORMAL`, `INSERT`, `VISUAL`, `V-LINE`, `V-BLOCK`, `REPLACE`).
  - Custom Ex commands (`:w`, `:run`, `:clear`, `:lang`, `:set`, `:share`, `:help`) and global shortcuts (`Ctrl/⌘+Enter`, `Ctrl/⌘+K`, `Ctrl/⌘+Z` / `⇧Z`).
- **Zero-Backend Real-Time Sync & Why Public Relays Are Used**
  - GitHub Pages is a pure static file host (HTTP GET only) and cannot host WebSocket signaling or packet relays. Even WebRTC P2P editors like Conclave require a public **Signaling Server + STUN** (and a **TURN** relay behind strict corporate firewalls / symmetric NATs).
  - `coding-pages` encrypts all Yjs CRDT updates (`yText`, `yOutput`, `yDrawings`, `Awareness`) with **AES-256-GCM + AAD** in the browser and publishes only ciphertext over **opaque SHA-256 hashed topics** to public MQTT-over-WSS brokers (`broker.emqx.io` + automatic failover to `test.mosquitto.org`), paired with `BroadcastChannel` (same-browser zero-network sync) and `y-indexeddb`. See [Architecture](docs/architecture.md) for the full comparison.
- **Privacy, Signed Host Approval & Sandboxed Execution**
  - **Host Approval (Waiting Room)** enabled by default (`?room=<id>&access=approval#h=<host-fp>`) with **ECDSA P-256** host signatures, 6-character **SAS verification codes**, **ECDH P-256 + HKDF-SHA-256** key wrapping, **Editor / View-only** roles, and **Revoke & Re-key** (which also purges local IndexedDB state on the revoked guest).
- **Multi-Language Runtime (In-Browser Local Sandbox vs External Compiler API)**

  | Language | Execution Mode | Compiler / Runtime | Source leaves browser on Run? |
  | --- | --- | --- | --- |
  | **JavaScript** | **Local (In-Browser)** | Native browser engine in opaque-origin `<iframe sandbox="allow-scripts">` (CSP `connect-src 'none'`) | **No** — 100% local |
  | **TypeScript** | **Local (In-Browser)** | Bundled `sucrase` transpiler + opaque-origin `<iframe sandbox="allow-scripts">` (CSP `connect-src 'none'`) | **No** — 100% local |
  | **Python** | **Local (In-Browser Wasm)** | Pyodide `v0.29.5` (CPython Wasm) in opaque-origin `<iframe sandbox="allow-scripts">` | **No** — 100% local |
  | **Kotlin** | **External Compiler API** | JetBrains public compiler server (`api.kotlinlang.org`) | **Yes** — sent over HTTPS when clicking Run |
  | **Dart** | **External Compile API + Local Sandbox** | Google DartPad DDC (`stable.api.dartpad.dev`) → opaque-origin `<iframe sandbox="allow-scripts">` (`hotRestart()`) | **Yes** — sent over HTTPS to compile when clicking Run |

## Development

```bash
npm install
npm run dev
```

- Coding pad: `http://localhost:5173/`
- Interactive Guide & Docs: `http://localhost:5173/docs.html`

### Verification & Build

```bash
npm run typecheck
npm test
npm run build
```

## Documentation

- **Web Docs Portal (Bilingual EN / 繁體中文):** [`docs.html`](https://ghpages.github.io/coding/docs.html)
- **Markdown Docs (English):** [`docs/`](docs/README.md) — [Architecture](docs/architecture.md) · [Privacy & Access](docs/privacy-and-access.md) · [Runtimes](docs/runtimes.md) · [Vim & Shortcuts](docs/vim-commands.md) · [Deployment](docs/deployment.md)
- **Markdown 文件（繁體中文）：** [`docs/zh-TW/`](docs/zh-TW/README.md) — [系統架構與 P2P 原理](docs/zh-TW/architecture.md) · [隱私與權限控制](docs/zh-TW/privacy-and-access.md) · [多語言執行環境](docs/zh-TW/runtimes.md) · [Vim 與快捷鍵](docs/zh-TW/vim-commands.md) · [開發與部署](docs/zh-TW/deployment.md)
