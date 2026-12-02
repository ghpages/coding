---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["src/index.css","src/components/HeaderToolbar.tsx","src/components/ConsolePanel.tsx","src/components/StatusBar.tsx","src/components/CodeEditor.tsx"]
---

# Surface Brief — coding-pages Workspace

- **Scope:** Main collaborative coding workspace (`src/App.tsx`, `src/index.css`, `src/components/*`)
- **Visitor Mode:** Operate (code-led)
- **Audience & Task:** Vim-fluent developers running pair programming, live interviews, or quick JS/TS/Python experiments on static GitHub Pages.
- **Constraints:** Static GitHub Pages build (`base: './'`), Tailwind CSS + shadcn/ui (Radix primitives), GitHub Primer Dark & Light themes, zero fabricated claims, no decorative blurs/glows/emoji-as-icons.

## Direction contract

THESIS: A zero-backend collaborative Vim IDE modeled on GitHub Primer's restrained engineering grammar—trading generic dark-neon playground chrome for Primer's crisp inset header, breadcrumb identity (`coding-pages / <room>`), coral-underlined workspace tabs, and green primary Run action.

OWN-WORLD: GitHub Primer semantic token architecture mapped onto Tailwind CSS + shadcn/ui components across full Primer Dark (`#0d1117` canvas, `#161b22` subtle, `#010409` inset header, `#30363d` hairline borders, `#238636` primary green, `#2f81f7` focus/accent, `#f78166` active tab underline) and Primer Light (`#ffffff`, `#f6f8fa`, `#eff2f5`, `#d0d7de`, `#1f883d`, `#0969da`, `#fd8c73`), paired with system UI sans (`-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans"`) for chrome and `JetBrains Mono` with `tabular-nums` for code, gutters, durations, and status telemetry.

STORY: A developer opens the link, immediately recognizes GitHub's familiar repository-header and UnderlineNav structure, starts editing in Vim `NORMAL` mode, presses `:w` or clicks the Primer green Run button to verify output in milliseconds, and shares either the live `?room=` link or an offline `#s=` snapshot without leaving the workspace.

FIRST VIEWPORT: Full-viewport (`100dvh`) three-band Operate shell: (1) 48px Primer inset top bar with `coding-pages / <room-id>` breadcrumb + copy/new-room actions and peer avatars on the left, and language `Select`, Primer green `Run`/`Stop` button, `Snapshot` button, `Vim` toggle, theme toggle, and help trigger on the right; (2) resizable two-pane split with the CodeMirror 6 Primer-themed Vim editor on the left (~58%) and the right panel topped by a Primer UnderlineNav tab bar (`Output` with CounterLabel + execution badge, and `Shortcuts & Room` inline panel replacing heavy modal reliance); (3) compact 28px bottom status line with Vim mode indicator pill (`NORMAL`/`INSERT`/`VISUAL`), P2P sync state, clickable `NU`/`RNU`/`WRAP` toggles, tab width, and `Ln / Col`.

FORM: User-pinned GitHub Primer + shadcn/ui workspace (Operate mode; code-led; `seed:00534fb48899f510`).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
