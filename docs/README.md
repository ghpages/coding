# coding-pages Documentation

**English** | [繁體中文](zh-TW/README.md) · [Interactive Web Docs (`docs.html`)](https://ghpages.github.io/coding/docs.html)

Welcome to the documentation for **coding-pages** — a zero-backend, end-to-end encrypted real-time collaborative coding pad with PyTogether-style Draw Over Code & Whiteboard, Git-like edit history, IndexedDB saved sessions, optional Vim keybindings, and multi-language browser sandboxes built for GitHub Pages.

## Guides

- **[Architecture & Serverless P2P](architecture.md)** — Why static GitHub Pages needs a public rendezvous layer, comparison with Conclave (WebRTC + PeerJS), Yjs CRDT sync (code, shared output, drawings), IndexedDB sessions, and Git-like idle edit history.
- **[Privacy & Access Control](privacy-and-access.md)** — AES-256-GCM + AAD encryption, ECDSA-signed Host Approval waiting room with SAS verification codes, ECDH + HKDF key delivery, Editor/View-only roles, Revoke & Re-key + local purge, and honest security boundaries.
- **[Language Runtimes](runtimes.md)** — Opaque-origin sandboxes for JavaScript, TypeScript, Python (Pyodide Wasm), and Dart, plus JetBrains Kotlin API details.
- **[Vim Commands & Shortcuts](vim-commands.md)** — Built-in Ex commands (`:w`, `:run`, `:clear`, `:lang`, `:set`, `:share`, `:help`) and global shortcuts including Undo/Redo.
- **[Deployment & Development](deployment.md)** — Local dev workflow, Vitest unit tests, and least-privilege GitHub Pages CI/CD.

## Design & Product Specifications

- **[PRODUCT.md](../PRODUCT.md)** — Durable product truth, target users, capabilities, and constraints.
- **[DESIGN.md](../DESIGN.md)** — Complete GitHub Primer Dark & Light token specification, typography ramp, layout rules, and component inventory.
