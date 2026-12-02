# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Developers comfortable with Vim keybindings who need an instant, zero-setup collaborative coding surface for pair programming, live technical interviews, study-group code notes, and quick JavaScript, TypeScript, or Python experiments.

## Product Purpose

Provide a real-time collaborative code editor and in-browser execution environment hosted entirely as a static site on GitHub Pages—no backend server, no login, and no external execution API required. Success means opening a URL, editing immediately in Vim mode, running code in milliseconds, and sharing either a live P2P room or an offline code snapshot in one click.

## Positioning

Combines authentic Vim modal editing (including custom Ex commands like `:w` to run and `:set rnu`), zero-backend Yjs CRDT peer-to-peer collaboration, offline compressed URL snapshots, and isolated Web Worker / Pyodide WebAssembly execution in a single static GitHub Pages deployment.

## Operating Context

Used during live engineering sessions, interviews, and quick prototyping inside desktop and laptop browsers (and occasionally inspected on mobile viewports). Users switch rapidly between editing in Vim, executing code via `:w` or `Ctrl/⌘+Enter`, reading structured console output, and sharing links (`?room=...` for live collaboration, `#s=...` for offline snapshots).

## Capabilities and Constraints

- **Static hosting only:** Must build cleanly to static assets with relative paths (`base: './'`) for GitHub Pages via GitHub Actions.
- **Stack:** Vite + React + TypeScript + Tailwind CSS + shadcn/ui (Radix UI primitives) + CodeMirror 6 (`@replit/codemirror-vim`, `y-codemirror.next`) + Yjs + Trystero (WebRTC over Nostr relays) + `y-indexeddb` + `lz-string`.
- **Runtimes:** JavaScript & TypeScript (Sucrase transpilation) in an isolated cancellable Web Worker; Python via lazy-loaded Pyodide WebAssembly in a dedicated Web Worker; Kotlin via the official JetBrains Kotlin Compiler Server API (`api.kotlinlang.org`); Dart via DartPad DDC compilation (`stable.api.dartpad.dev`) executed locally in a sandboxed iframe.
- **Collaboration:** Live `?room=<id>` P2P + `BroadcastChannel` + IndexedDB persistence, plus self-contained `#s=<compressed>` URL snapshots.
- **No fabricated claims:** Never invent telemetry, user counts, cloud storage promises, or unsupported language runtimes.

## Brand Commitments

- **Product name:** `coding-pages`.
- **Visual language:** GitHub Primer design system tokens and component grammar implemented with Tailwind CSS + shadcn/ui primitives, supporting both Primer Dark and Primer Light themes.

## Product Principles

1. **Keyboard-first velocity:** Every core action (run, clear, switch runtime, toggle line numbers/wrap, share) is reachable from Vim Ex commands and global shortcuts without leaving the keyboard.
2. **Earned familiarity:** Follow GitHub Primer and standard IDE conventions so any developer trusts every control on first glance.
3. **Resilient zero-backend sync:** Work cleanly offline (local IndexedDB + snapshots), across tabs (`BroadcastChannel`), and across devices (WebRTC P2P) with honest sync state indicators.
4. **Safe isolated execution:** Run user code off the main thread in cancellable workers so infinite loops never freeze the editor.

## Accessibility & Inclusion

- Keyboard navigable controls, visible focus rings, WCAG AA contrast (≥4.5:1 text) across both Primer Dark and Primer Light themes, `role="status"` announcements for clipboard/execution feedback, and `prefers-reduced-motion` respect.
