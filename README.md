# coding-pages

Serverless real-time collaborative coding pad built for **GitHub Pages** with **GitHub Primer + shadcn/ui**, featuring **end-to-end encryption (AES-256-GCM)**, **signed Host Approval (ECDSA + ECDH + SAS)**, **IndexedDB saved sessions**, **Undo/Redo + Git-like edit history with diff compare & restore**, **optional Vim keybindings**, **offline URL snapshots**, and **JavaScript / TypeScript / Python (Pyodide Wasm) / Kotlin / Dart** execution.

## Features

- **CodeMirror 6 + Undo/Redo + Git-Like Edit History**
  - Built-in **Undo** (`Ctrl/⌘+Z`) and **Redo** (`Ctrl/⌘+Shift+Z` / `Ctrl+Y`) backed by `Y.UndoManager` with toolbar controls in the editor header
  - **Git-like Edit History (`History` tab):** Automatically records revisions in local IndexedDB after 3 seconds of idle typing, before each code run, or via manual **Checkpoints**
  - **Unified Diff Compare & Restore:** Inspect line-by-line additions/deletions (`Commit diff` or `vs Current` buffer) with GitHub-style unified diffs and restore any version in one click
- **IndexedDB Saved Sessions**
  - Automatically remembers coding sessions you create or join in local IndexedDB (`Room & Access` → **Saved Sessions**) with code previews, language tags, inline renaming, one-click room switching, per-room deletion, and a one-click **Clear all** local wipe
- **Optional Vim Mode (`@replit/codemirror-vim`)**
  - Standard editor keymap by default (`STANDARD`); toggle Vim mode anytime from the top toolbar (`Vim` button, persisted in `localStorage`) with live statusline (`NORMAL`, `INSERT`, `VISUAL`, `V-LINE`, `V-BLOCK`, `REPLACE`)
  - Custom Ex commands:
    - `:w` / `:run` — run current buffer
    - `:clear` — clear console output
    - `:lang js|ts|py|kt|dart` — switch runtime language (synced across peers)
    - `:set nu|nonu|rnu|nornu|wrap|nowrap|ts=N|vim|novim|bg=dark|light`
    - `:share` — copy compressed offline snapshot URL
    - `:help` — open the inline **Room & Access** tab
  - Global shortcuts: `Ctrl/⌘ + Enter` to run, `Ctrl/⌘ + K` to clear output, `Ctrl/⌘ + Z` / `Ctrl/⌘ + Shift + Z` to undo/redo
- **Zero-Backend Real-Time Collaboration**
  - **Yjs CRDT** synced in real time over public **MQTT WebSocket relays** (`broker.emqx.io` + automatic failover to `test.mosquitto.org`) on **opaque SHA-256 hashed topics** + `BroadcastChannel` (same-browser instant sync) + **IndexedDB** (`y-indexeddb`)
  - Live remote cursors (CSS-sanitized), participant badges, and **shared synced console output** (everyone in the room sees execution logs & who triggered the run in real time)
  - Share `?room=<id>&access=approval#h=<host-fp>` for gated collaboration, `?room=<id>#k=<key>` for E2EE link mode, or **Snapshot** (`#s=...`) for a self-contained offline URL
- **Privacy, Signed Host Approval & Sandboxed Execution**
  - **Host Approval (Waiting Room)** enabled by default (`?room=<id>&access=approval#h=<host-fp>`) with **ECDSA P-256** host signatures, 6-character **SAS verification codes**, **ECDH P-256 + HKDF-SHA-256** key wrapping, **Editor / View-only** roles, and **Revoke & Re-key** (which also purges local IndexedDB state on the revoked guest)
  - All room sync traffic is end-to-end encrypted with **AES-256-GCM + AAD** and IV replay protection
- **Multi-Language Runtime (In-Browser Local Sandbox vs External Compiler API)**

  | Language | Execution Mode | Compiler / Runtime | Source leaves browser on Run? |
  | --- | --- | --- | --- |
  | **JavaScript** | **Local (In-Browser)** | Native browser engine in opaque-origin `<iframe sandbox="allow-scripts">` (network disabled via CSP) | **No** — 100% local |
  | **TypeScript** | **Local (In-Browser)** | Bundled `sucrase` transpiler + opaque-origin `<iframe sandbox="allow-scripts">` (network disabled via CSP) | **No** — 100% local |
  | **Python** | **Local (In-Browser Wasm)** | Pyodide `v0.29.5` (CPython Wasm) in opaque-origin `<iframe sandbox="allow-scripts">` (runtime fetched once from CDN) | **No** — 100% local |
  | **Kotlin** | **External Compiler API** | JetBrains public compiler server (`api.kotlinlang.org`) | **Yes** — sent over HTTPS when clicking Run |
  | **Dart** | **External Compile API + Local Sandbox** | Google DartPad DDC (`stable.api.dartpad.dev`) → opaque-origin `<iframe sandbox="allow-scripts">` (`hotRestart()`) | **Yes** — sent over HTTPS to compile when clicking Run |

  > Editing & room sync remain **end-to-end encrypted (AES-256-GCM)** for all languages. If another peer switches the room to an external compiler (`Kotlin` / `Dart`), `coding-pages` prompts for confirmation once before sending your code over HTTPS.

## Development

```bash
npm install
npm run dev
```

### Verification & Build

```bash
npm run typecheck
npm test
npm run build
```

## Documentation

Full guides live in [`docs/`](docs/README.md):

- [Architecture](docs/architecture.md) — Yjs CRDT + opaque MQTT-over-WSS sync, IndexedDB sessions & edit history, `#s=` snapshots, and Primer + shadcn/ui system
- [Privacy & Access Control](docs/privacy-and-access.md) — AES-256-GCM + AAD E2EE, ECDSA-signed Host Approval with SAS verification, Editor/View-only roles, Revoke & Re-key, and honest security boundaries
- [Language Runtimes](docs/runtimes.md) — Opaque-origin sandboxes for JavaScript, TypeScript, Python (Pyodide Wasm), and Dart, plus Kotlin API details
- [Vim Commands & Shortcuts](docs/vim-commands.md) — `:w`, `:run`, `:clear`, `:lang`, `:set`, `:share`, `:help`, and global bindings
- [Deployment & Development](docs/deployment.md) — Local dev, Vitest test suite, and least-privilege GitHub Pages CI/CD

## GitHub Pages Deployment

A least-privilege GitHub Actions workflow is included at [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).
In your GitHub repository settings (**Settings → Pages → Build and deployment → Source**), select **GitHub Actions**. Every push to `main` will typecheck, test, build, and publish `dist/` automatically.
