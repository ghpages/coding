# coding-pages

Serverless real-time collaborative coding pad built for **GitHub Pages** with **GitHub Primer + shadcn/ui**, featuring native **Vim keybindings**, **P2P CRDT sync (Yjs + WebRTC)**, **offline URL snapshots**, and **JavaScript / TypeScript / Python (Pyodide Wasm) / Kotlin / Dart** execution.

## Features

- **CodeMirror 6 + Optional Vim Mode (`@replit/codemirror-vim`)**
  - Standard editor keymap by default; toggle Vim mode anytime from the top toolbar (`Vim` button, persisted in `localStorage`) with live statusline (`NORMAL`, `INSERT`, `VISUAL`, `V-LINE`, `V-BLOCK`, `REPLACE`)
  - Custom Ex commands:
    - `:w` / `:run` — run current buffer
    - `:clear` — clear console output
    - `:lang js|ts|py|kt|dart` — switch runtime language (synced across peers)
    - `:set nu|nonu|rnu|nornu|wrap|nowrap|ts=N|vim|novim|bg=dark|light`
    - `:share` — copy compressed offline snapshot URL
    - `:help` — open the inline Shortcuts & Room tab
  - Global shortcuts: `Ctrl/⌘ + Enter` to run, `Ctrl/⌘ + K` to clear output
- **Zero-Backend Real-Time Collaboration**
  - **Yjs CRDT** synced in real time over public **MQTT WebSocket relays** (`broker.emqx.io` + automatic failover to `test.mosquitto.org`, works reliably across NAT/VPN/firewalls) + `BroadcastChannel` (instant same-browser multi-tab sync) + **IndexedDB** local persistence (`y-indexeddb`)
  - Live remote cursors, participant badges, and **shared synced console output** (everyone in the room sees execution logs & who triggered the run in real time)
  - Share `?room=<room-id>` for live collaboration, or click **Snapshot** (`#s=...`) for a self-contained compressed URL that works offline
- **Privacy, E2EE & Host Approval**
  - **Host Approval (Waiting Room)** enabled by default (`?room=<id>&access=approval`) with **ECDH P-256** key delivery, **Editor / View-only** roles, and **Revoke & Re-key**
  - All room sync traffic is end-to-end encrypted with **AES-256-GCM**; hosts can also switch to **E2EE Link** (`#k=...`) for instant join-by-link collaboration
- **Multi-Language Runtime (In-Browser Local vs External Compiler API)**

  | Language | Execution Mode | Compiler / Runtime | Source leaves browser on Run? |
  | --- | --- | --- | --- |
  | **JavaScript** | **Local (In-Browser)** | Native browser engine in isolated Web Worker | **No** — 100% local |
  | **TypeScript** | **Local (In-Browser)** | Bundled `sucrase` transpiler + local Web Worker | **No** — 100% local |
  | **Python** | **Local (In-Browser Wasm)** | Pyodide (CPython Wasm) in local Web Worker (runtime fetched once from CDN) | **No** — 100% local |
  | **Kotlin** | **External Compiler API** | JetBrains public compiler server (`api.kotlinlang.org`) | **Yes** — sent over HTTPS when clicking Run |
  | **Dart** | **External Compile API + Local Sandbox** | Google DartPad DDC (`stable.api.dartpad.dev`) → isolated sandboxed `<iframe>` (`hotRestart()`) | **Yes** — sent over HTTPS to compile when clicking Run |

  > Editing & room sync remain **end-to-end encrypted (AES-256-GCM)** for all languages. For confidential code that must never leave your browser even during execution, use **JavaScript**, **TypeScript**, or **Python (Wasm)**.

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

- [Architecture](docs/architecture.md) — Yjs CRDT + MQTT-over-WSS sync, IndexedDB persistence, `#s=` snapshots, and Primer + shadcn/ui system
- [Privacy & Access Control](docs/privacy-and-access.md) — AES-256-GCM E2EE, ECDH Host Approval waiting room, Editor/View-only roles, and key rotation
- [Language Runtimes](docs/runtimes.md) — JavaScript, TypeScript, Python (Pyodide Wasm), Kotlin, and Dart execution details
- [Vim Commands & Shortcuts](docs/vim-commands.md) — `:w`, `:run`, `:clear`, `:lang`, `:set`, `:share`, `:help`, and global bindings
- [Deployment & Development](docs/deployment.md) — Local dev, Vitest test suite, and GitHub Pages CI/CD

## GitHub Pages Deployment

A GitHub Actions workflow is included at [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).
In your GitHub repository settings (**Settings → Pages → Build and deployment → Source**), select **GitHub Actions**. Every push to `main` will typecheck, test, build, and publish `dist/` automatically.
