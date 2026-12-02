# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Developers conducting pair programming, live technical interviews, study-group code notes, or quick multi-language prototyping who want an instant, zero-setup collaborative coding surface with optional Vim keybindings, strong browser-native privacy, and built-in version history.

## Product Purpose

Provide a real-time collaborative code editor, Git-like local edit history, and multi-language browser execution environment hosted entirely as a static site on GitHub Pages—no custom backend server or login required. Success means opening a URL, editing immediately (standard keymap by default, Vim one click away), collaborating over AES-256-GCM encrypted sync with Host Approval, running code safely in isolated sandboxes, and switching between saved IndexedDB sessions or offline snapshots effortlessly.

## Positioning

Combines CodeMirror 6 (with optional `@replit/codemirror-vim` Ex commands like `:w` and `:set rnu`), zero-backend Yjs CRDT collaboration over AES-256-GCM encrypted MQTT-over-WSS relays, ECDSA-signed Host Approval with SAS verification codes, IndexedDB saved sessions & Git-like idle edit history with unified diff compare/restore, offline compressed URL snapshots, and opaque-origin sandboxed browser execution in a single static GitHub Pages deployment.

## Operating Context

Used during live engineering sessions, interviews, and quick prototyping inside desktop and laptop browsers (and occasionally inspected on mobile viewports). Users switch rapidly between editing, undoing/comparing revisions, executing code via `Ctrl/⌘+Enter` or `:w`, reading shared console output, and managing room access (`?room=...&access=approval#h=...` or `#k=...`, plus `#s=...` offline snapshots).

## Capabilities and Constraints

- **Static hosting only:** Must build cleanly to static assets with relative paths (`base: './'`) for GitHub Pages via GitHub Actions.
- **Stack:** Vite + React + TypeScript + Tailwind CSS + shadcn/ui (Radix UI primitives) + CodeMirror 6 (`@replit/codemirror-vim`, `y-codemirror.next`) + Yjs + zero-dependency MQTT-over-WSS relay transport + `y-indexeddb` + IndexedDB (`coding-pages-meta`) + `lz-string`.
- **Runtimes:** JavaScript & TypeScript (Sucrase transpilation) in a fresh opaque-origin `<iframe sandbox="allow-scripts">` with network disabled via CSP; Python via lazy-loaded Pyodide WebAssembly in an opaque-origin `<iframe sandbox="allow-scripts">`; Kotlin via the official JetBrains Kotlin Compiler Server API (`api.kotlinlang.org`); Dart via DartPad DDC compilation (`stable.api.dartpad.dev`) executed locally in an opaque-origin `<iframe sandbox="allow-scripts">`.
- **Collaboration & Persistence:** Live `?room=<id>` encrypted MQTT-over-WSS + `BroadcastChannel` + `y-indexeddb` persistence + IndexedDB session library & idle-debounced revision history + self-contained `#s=<compressed>` URL snapshots.
- **No fabricated claims:** Never invent telemetry, user counts, cloud storage promises, or unsupported language runtimes.

## Brand Commitments

- **Product name:** `coding-pages`.
- **Visual language:** GitHub Primer design system tokens and component grammar implemented with Tailwind CSS + shadcn/ui primitives, supporting both Primer Dark and Primer Light themes.

## Product Principles

1. **Keyboard-first velocity:** Every core action (run, clear, undo/redo, switch runtime, toggle line numbers/wrap, share) is reachable from global shortcuts and optional Vim Ex commands without leaving the keyboard.
2. **Earned familiarity:** Follow GitHub Primer and standard IDE conventions so any developer trusts every control on first glance.
3. **Resilient zero-backend sync:** Work cleanly offline (local IndexedDB sessions + edit history + `#s=` snapshots), across tabs (`BroadcastChannel`), and across devices (AES-256-GCM encrypted MQTT-over-WSS) with honest sync state indicators.
4. **Defense-in-depth browser isolation:** Run untrusted JS/TS/Python/Dart code inside opaque-origin `<iframe sandbox="allow-scripts">` containers with strict CSPs and execution timeouts so user code never touches host origin storage or freezes the editor.

## Accessibility & Inclusion

- Keyboard navigable controls, visible focus rings, WCAG AA contrast (≥4.5:1 text) across both Primer Dark and Primer Light themes, `role="status"` announcements for clipboard/execution feedback, and `prefers-reduced-motion` respect.
