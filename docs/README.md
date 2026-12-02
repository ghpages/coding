# coding-pages Documentation

Welcome to the documentation for **coding-pages** — a zero-backend, real-time collaborative Vim coding pad and multi-language runtime built for GitHub Pages.

## Guides

- **[Architecture](architecture.md)** — Real-time Yjs CRDT synchronization, MQTT-over-WSS relays, offline `#s=` URL snapshots, and GitHub Primer + shadcn/ui design system structure.
- **[Privacy & Access Control](privacy-and-access.md)** — End-to-end AES-256-GCM encryption (`#k=...`), ECDH P-256 Host Approval waiting room, Editor/View-only roles, and Revoke & Re-key.
- **[Language Runtimes](runtimes.md)** — How JavaScript, TypeScript, Python (Pyodide Wasm), Kotlin, and Dart compile and execute safely without a custom backend server.
- **[Vim Commands & Shortcuts](vim-commands.md)** — Built-in Ex commands (`:w`, `:run`, `:clear`, `:lang`, `:set`, `:share`, `:help`) and global editor shortcuts.
- **[Deployment & Development](deployment.md)** — Local dev workflow, Vitest unit tests, and automated GitHub Pages deployment via GitHub Actions.

## Design & Product Specifications

- **[PRODUCT.md](../PRODUCT.md)** — Durable product truth, target users, capabilities, and constraints.
- **[DESIGN.md](../DESIGN.md)** — Complete GitHub Primer Dark & Light token specification, typography ramp, layout rules, and component inventory.
