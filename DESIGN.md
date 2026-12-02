---
name: coding-pages
description: GitHub Primer engineering workbench for real-time collaborative Vim editing and in-browser code execution across Primer Dark and Primer Light themes.
colors:
  primary: "#238636"
  primary-hover: "#2ea043"
  success-fg: "#3fb950"
  success-subtle: "rgba(46, 160, 67, 0.15)"
  accent-fg: "#4493f8"
  accent-emphasis: "#1f6feb"
  accent-subtle: "rgba(56, 139, 253, 0.14)"
  underline-active: "#f78166"
  attention-fg: "#d29922"
  attention-subtle: "rgba(187, 128, 9, 0.15)"
  danger-emphasis: "#da3633"
  danger-hover: "#b62324"
  danger-fg: "#f85149"
  danger-subtle: "rgba(248, 81, 73, 0.15)"
  done-emphasis: "#8957e5"
  done-fg: "#a371f7"
  canvas-inset: "#010409"
  canvas-default: "#0d1117"
  canvas-subtle: "#161b22"
  control-bg: "#21262d"
  control-bg-active: "#282e33"
  border-default: "#30363d"
  fg-subtle: "#7d8590"
  fg-muted: "#8d96a0"
  fg-default: "#e6edf3"
  fg-on-emphasis: "#ffffff"
  primary-light: "#1f883d"
  accent-light: "#0969da"
  underline-active-light: "#fd8c73"
  danger-light: "#cf222e"
  done-light: "#8250df"
  canvas-default-light: "#ffffff"
  canvas-subtle-light: "#f6f8fa"
  canvas-inset-light: "#eff2f5"
  border-default-light: "#d0d7de"
  fg-default-light: "#1f2328"
  fg-muted-light: "#59636e"
typography:
  title:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif'
    fontSize: "13.5px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.015em"
  section-heading:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif'
    fontSize: "12.5px"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif'
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif'
    fontSize: "12.5px"
    fontWeight: 500
    lineHeight: 1
  code:
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace'
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.65
  console:
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace'
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.6
  telemetry:
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace'
    fontSize: "11.5px"
    fontWeight: 500
    lineHeight: 1.4
    fontFeature: '"tnum"'
rounded:
  sm: "4px"
  kbd: "5px"
  md: "6px"
  lg: "8px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "6px"
  md: "8px"
  base: "12px"
  lg: "16px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.fg-on-emphasis}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 10px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.fg-on-emphasis}"
  button-default:
    backgroundColor: "{colors.control-bg}"
    textColor: "{colors.fg-default}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 10px"
  button-default-hover:
    backgroundColor: "{colors.border-default}"
    textColor: "{colors.fg-default}"
  button-destructive:
    backgroundColor: "{colors.danger-emphasis}"
    textColor: "{colors.fg-on-emphasis}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 10px"
  button-destructive-hover:
    backgroundColor: "{colors.danger-hover}"
    textColor: "{colors.fg-on-emphasis}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.fg-muted}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 10px"
  button-ghost-hover:
    backgroundColor: "{colors.border-default}"
    textColor: "{colors.fg-default}"
  button-toggle:
    backgroundColor: "{colors.control-bg}"
    textColor: "{colors.fg-muted}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 10px"
  button-toggle-pressed:
    backgroundColor: "{colors.accent-subtle}"
    textColor: "{colors.accent-fg}"
  select-trigger:
    backgroundColor: "{colors.control-bg}"
    textColor: "{colors.fg-default}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 10px"
  input-default:
    backgroundColor: "{colors.canvas-default}"
    textColor: "{colors.fg-default}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 10px"
  tab-trigger:
    backgroundColor: "transparent"
    textColor: "{colors.fg-muted}"
    typography: "{typography.body}"
    height: "40px"
    padding: "0 10px"
  tab-trigger-active:
    textColor: "{colors.fg-default}"
  badge-default:
    backgroundColor: "{colors.canvas-subtle}"
    textColor: "{colors.fg-muted}"
    typography: "{typography.telemetry}"
    rounded: "{rounded.full}"
    padding: "2px 8px"
  badge-success:
    backgroundColor: "{colors.success-subtle}"
    textColor: "{colors.success-fg}"
    typography: "{typography.telemetry}"
    rounded: "{rounded.full}"
    padding: "2px 8px"
  badge-danger:
    backgroundColor: "{colors.danger-subtle}"
    textColor: "{colors.danger-fg}"
    typography: "{typography.telemetry}"
    rounded: "{rounded.full}"
    padding: "2px 8px"
  badge-accent:
    backgroundColor: "{colors.accent-subtle}"
    textColor: "{colors.accent-fg}"
    typography: "{typography.telemetry}"
    rounded: "{rounded.full}"
    padding: "2px 8px"
  box-container:
    backgroundColor: "{colors.canvas-default}"
    textColor: "{colors.fg-default}"
    rounded: "{rounded.md}"
    padding: "12px"
  vim-mode-normal:
    backgroundColor: "{colors.accent-emphasis}"
    textColor: "{colors.fg-on-emphasis}"
    typography: "{typography.telemetry}"
    height: "28px"
    padding: "0 10px"
  vim-mode-insert:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.fg-on-emphasis}"
    typography: "{typography.telemetry}"
    height: "28px"
    padding: "0 10px"
  vim-mode-visual:
    backgroundColor: "{colors.done-emphasis}"
    textColor: "{colors.fg-on-emphasis}"
    typography: "{typography.telemetry}"
    height: "28px"
    padding: "0 10px"
  vim-mode-replace:
    backgroundColor: "{colors.danger-emphasis}"
    textColor: "{colors.fg-on-emphasis}"
    typography: "{typography.telemetry}"
    height: "28px"
    padding: "0 10px"
  kbd-cap:
    backgroundColor: "{colors.canvas-subtle}"
    textColor: "{colors.fg-default}"
    typography: "{typography.telemetry}"
    rounded: "{rounded.kbd}"
    padding: "0 5px"
---

# Design System: coding-pages

## Overview

**Creative North Star: "The Primer Engineering Bench"**

coding-pages is an Operate-mode collaborative Vim workbench modeled directly on GitHub Primer's restrained engineering grammar. Every pixel of chrome exists to keep code, Vim modal state, and execution output immediately scannable—using GitHub's familiar inset repository bar, aligned blob header and UnderlineNav tabs, hairline structural borders, and single green primary Run button instead of decorative playground styling.

The visual system supports full dual polarity across Primer Dark Default (shipped HTML default) and Primer Light Default (also auto-selected when a first-time visitor prefers light color scheme). Density stays compact and consistent—48px header, 40px pane sub-headers, 28px controls and bottom status line—so two developers sharing a laptop viewport still have generous vertical space for source code and console logs.

Visual decoration is deliberately absent: there are no glassmorphism blurs, ambient accent glows, gradient hero banners, or emoji-as-icons. Semantic emphasis is reserved for real state—execution readiness, Vim modes, P2P sync connectivity, and log severity.

**Key Characteristics:**
- Hairline-bordered Primer surface hierarchy (`canvas-inset` → `canvas-subtle` → `canvas-default`) across both Primer Dark and Primer Light themes.
- Crisp system UI sans chrome paired with JetBrains Mono (`tabular-nums`) for source code, line gutters, console output, and status telemetry.
- Singular Primer green primary execution button (`Run`) and coral-underlined UnderlineNav tabs (`Output`, `Shortcuts & Room`) aligned horizontally with the editor's 40px Blob Header.
- High-legibility Vim modal status bar (`NORMAL`, `INSERT`, `VISUAL`, `REPLACE`, `STANDARD`) anchored flush to the bottom-left edge of the 28px footer.
- Compact, keyboard-first shadcn/ui + Radix primitives styled exclusively through semantic Primer CSS custom properties.

## Colors

A disciplined GitHub Primer palette where neutral canvas steps and 1px hairline borders carry structure, while saturated colors are strictly reserved for execution state, active navigation, Vim modes, and diagnostic severity. Primer Dark is the default polarity; Primer Light mirrors every semantic custom property under `:root[data-theme="light"]`.

### Primary
- **Primer Execution Green** (`#238636` dark / `#1f883d` light; hover `#2ea043` dark / `#1a7f37` light): Reserved exclusively for the primary `Run` button (`--primary` / `--success-emphasis`) and the Vim `INSERT` status pill.
- **Success Foreground & Wash** (`#3fb950` dark / `#1a7f37` light; subtle wash `rgba(46, 160, 67, 0.15)` dark / `#dafbe1` light): Used for `OK` execution badges, `result` console icons, clipboard confirmation checks, and connected P2P sync indicators.

### Secondary
- **Primer Focus Blue** (`#4493f8` foreground/ring and `#1f6feb` emphasis in dark; `#0969da` in light; subtle wash `rgba(56, 139, 253, 0.14)` dark / `#ddf4ff` light): Used for keyboard focus outlines (`--ring`), active toggle buttons (`Vim`, `Shortcuts & Room`), Vim `NORMAL` mode pill, Ex command code labels, `info` console rows, snapshot banners, and the CodeMirror caret/fat cursor. *(Note: the direction brief cited `#2f81f7`, which ships as the first peer presence swatch in `PEER_COLORS`, while UI chrome settled on `#4493f8` / `#1f6feb` for contrast compliance.)*

### Tertiary
- **Primer Coral Underline** (`#f78166` dark / `#fd8c73` light): Reserved strictly for the 2px active tab indicator on Primer UnderlineNav tabs (`Output` / `Shortcuts & Room`).
- **Danger Crimson** (`#da3633` emphasis, `#b62324` hover, `#f85149` fg in dark; `#cf222e` / `#a40e26` / `#d1242f` in light): Used for the `Stop` execution button, `ERR` status badges, `error` console rows (with subtle danger wash), and Vim `REPLACE` mode.
- **Attention Amber** (`#d29922` fg in dark / `#9a6700` in light; subtle wash `rgba(187, 128, 9, 0.15)` dark / `#fff8c5` light): Used for `warn` console rows and `connecting` sync dots.
- **Done Purple** (`#8957e5` emphasis / `#a371f7` fg in dark; `#8250df` in light): Used for Vim `VISUAL` / `V-LINE` / `V-BLOCK` status pills and `done` badge variants.

### Neutral
- **Inset Header Canvas** (`#010409` dark / `#eff2f5` light): Top 48px `HeaderToolbar` background, framing the workspace with deeper contrast than the editing surface.
- **Default Editor Canvas** (`#0d1117` dark / `#ffffff` light): Primary CodeMirror editor surface, console log canvas, Box card bodies, and text input fields.
- **Subtle Surface & Overlay** (`#161b22` dark / `#f6f8fa` light; overlay `#161b22` dark / `#ffffff` light): 40px Blob Header, UnderlineNav bar, 28px StatusBar, Box card headers, `.primer-kbd` keycaps, and floating overlays (`SelectContent`, `TooltipContent`, CodeMirror tooltips).
- **Interactive Control Surface** (`#21262d` resting, `#30363d` hover, `#282e33` active in dark; `#f6f8fa`, `#f3f4f6`, `#ebecf0` in light): Neutral buttons, select triggers, and resting toggle controls.
- **Hairline Borders** (`#30363d` default, `#21262d` muted in dark; `#d0d7de` default, `#d8dee4` muted in light): Structural 1px dividers between header, panes, gutters, boxes, and rows.
- **Ink Hierarchy** (`#e6edf3` default, `#8d96a0` muted, `#7d8590` subtle in dark; `#1f2328`, `#59636e`, `#656d76` in light; `#ffffff` on emphasis): Primary text, secondary labels/icons, and low-emphasis separators or placeholders.

### Named Rules
**The One Green Action Rule.** Primer Execution Green (`--success-emphasis`) appears on at most one toolbar button (`Run`) and the Vim `INSERT` status pill. Never tint secondary sharing or utility buttons green.

**The Semantic Color Discipline Rule.** Every non-neutral color must communicate live state (execution, Vim mode, sync status, console severity, or active tab). Purely decorative color fills are prohibited; peer presence chips use the 8-color Primer data-viz swatch set (`PEER_COLORS`) exclusively inside 8px circular indicators and Yjs remote cursor flags.

## Typography

**UI Sans Font:** `-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif` (GitHub Primer's native system UI stack)
**Code & Telemetry Font:** `"JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace` (loaded via Google Fonts in weights 400, 500, 600, and italic 400)

**Character:** Zero-latency native UI sans keeps toolbars, headings, and documentation crisp and unobtrusive, while JetBrains Mono gives source code, console streams, Ex commands, and numeric telemetry a distinct technical texture. Marketing display headings are intentionally omitted—this is a dense Operate workbench, not an editorial page.

### Hierarchy
- **Title** (600, 13.5px, 1.4 line-height, -0.015em tracking): Top-bar brand wordmark (`coding-pages`) and empty-state lead headline (`Ready to run ...`).
- **Section Heading** (600, 12.5px, 1.4 line-height): Primer Box headers (`Room & Sharing`, `Vim Ex Commands`, `Global Shortcuts`) and active editor filename (`main.js`).
- **Body** (400, 13px, 1.5 line-height): Inline reference descriptions, UnderlineNav tab labels (500 resting / 600 active), and snapshot banner text (12.5px).
- **Label** (500, 12.5px, 1.0 line-height; 600 on primary/destructive/pressed buttons): Buttons, select triggers, dropdown items, and text inputs (compact `sm` buttons step to 12px).
- **Code** (400, 13.5px, 1.65 line-height, JetBrains Mono): CodeMirror 6 editor buffer; line-number gutter steps down to 12px with `tabular-nums`, and the inline Vim Ex command panel renders at 12.5px.
- **Console** (400, 13px, 1.6 line-height, JetBrains Mono): Preformatted `role="log"` console output lines (`whitespace-pre-wrap break-words`).
- **Telemetry** (500–600, 11px–11.5px, 1.4 line-height, JetBrains Mono + `tabular-nums`): Bottom status bar (`Ln / Col`, `TS:2`, `RNU`/`WRAP`), Vim mode pill (11px, 600, +0.04em tracking), execution duration badges, counter pills, and `.primer-kbd` keycaps (11px).

### Named Rules
**The Tabular Numerals Rule.** All live-updating counters, line numbers, byte sizes, execution durations (`12ms`), and cursor coordinates (`Ln 1, Col 1`) must set `font-variant-numeric: tabular-nums` so columns never jitter during typing or execution.

**The Sans Chrome / Mono Data Rule.** Interactive labels, prose, and section headings stay in `--font-sans`; source code, room slugs, filenames, Vim Ex commands, console output, and status telemetry stay in `--font-mono`.

## Layout

coding-pages occupies a locked full-viewport shell (`height: 100dvh`, `overflow: hidden`) divided into three horizontal bands with zero outer page scroll:

1. **Top Inset Bar (`HeaderToolbar`):** Fixed `48px` height on `sm` (`≥640px`) viewports (wraps cleanly into two compact rows with `py-2 gap-y-2` below `640px`), separated by a 1px bottom hairline border. Left cluster anchors the repository-style breadcrumb (`coding-pages / <room-id>`), new-room trigger, and up to 4 peer presence chips (`md` and above). Right cluster groups language `Select`, primary `Run` / destructive `Stop`, a vertical `18px` separator, `Snapshot`, `Vim` toggle, theme switch, and `Shortcuts & Room` toggle.
2. **Optional Snapshot Banner:** Single-row full-width contextual bar (`px-3 py-2`) tinted with `--accent-subtle` and `--accent-muted` bottom border, rendered only when loaded from an offline `#s=` snapshot URL.
3. **Resizable Split Workspace (`main.workspace-split`):** Fills remaining height (`flex: 1; min-height: 0`).
   - **Desktop (`>820px`):** Side-by-side flex row with editor pane defaulting to `58%` (`--editor-basis`, clamped `25%–80%` via pointer drag or Arrow keys in 4% steps) and console/reference pane taking `flex: 1`. Separated by a `7px` transparent hit-target divider (`margin-inline: -3px`) rendering a centered `1px` `--border-default` hairline that expands to `2px` `--accent-emphasis` on hover or keyboard focus.
   - **Stacked (`≤820px`):** Switches to a vertical flex column (`editor` defaults to `54%`) with a `7px` horizontal `row-resize` divider.
   - **Aligned 40px Sub-Headers:** Both the left CodeEditor Blob Header (`h-[40px]`) and right ConsolePanel UnderlineNav bar (`h-[40px]`) share identical height, `--bg-canvas-subtle` fill, and bottom hairline border so they form one uninterrupted horizontal datum across the split.
4. **Bottom Status Bar (`StatusBar`):** Fixed `28px` height (`border-t`), edge-flush Vim mode indicator on the left, live P2P sync state and `role="status"` announcements in the middle-left, and clickable `NU`/`RNU`, `WRAP`/`NOWRAP`, tab width, runtime short code, and `Ln / Col` readout on the right.

**Spacing Rhythm:** Built on a tight 4px/6px/8px/12px/16px scale (`4px` inline button clusters, `6px` toolbar groups and icon-text gaps, `8px` box header vertical padding and list row gaps, `12px` pane horizontal padding and console/box interiors, `16px` Shortcuts & Room reference stack padding).

**Responsive Breakpoints:**
- `sm` (`640px`): Single-row `48px` header, full `Snapshot` label, byte size in Blob Header, full `Shortcuts & Room` tab label, sync & `RNU`/`TS` status readouts.
- `md` (`768px`): Peer presence chips appear in the top header.
- `split-stack` (`820px`): Split workspace transitions between horizontal side-by-side and vertical stacked panes.
- `xl` (`1280px`): Runtime environment badge (`JS Worker`, `TS · Sucrase`, `Pyodide Wasm`) appears in the ConsolePanel tab bar.

## Elevation & Depth

This system is **flat and hairline-layered by default**. Depth between structural regions is communicated through subtle Primer tonal surface steps (`--bg-canvas-inset` → `--bg-canvas-subtle` → `--bg-canvas-default`) and 1px hairline borders rather than drop shadows.

### Shadow Vocabulary
- **Control Tactile Edge (`--shadow-control`):** `0 1px 0 rgba(1, 4, 9, 0.35)` (dark) / `0 1px 0 rgba(31, 35, 40, 0.04)` (light). Applied strictly to resting filled buttons (`primary`, `default`, `destructive`) and `SelectTrigger` to reproduce Primer's crisp 1px bottom bevel.
- **Floating Overlay (`--shadow-overlay`):** `0 8px 24px rgba(1, 4, 9, 0.65), 0 1px 3px rgba(1, 4, 9, 0.45)` (dark) / `0 8px 24px rgba(31, 35, 40, 0.12), 0 1px 3px rgba(31, 35, 40, 0.08)` (light). Applied exclusively to portaled floating surfaces (`SelectContent`, `TooltipContent`, and CodeMirror `.cm-tooltip`).
- **Keycap Bevel (`.primer-kbd`):** `inset 0 -1px 0 var(--border-default)`. Gives inline keyboard shortcuts subtle physical depth without floating above the text baseline.

### Named Rules
**The Flat-Workspace Rule.** Persistent workspace panes, headers, Box cards, and console rows never carry outer drop shadows. Outer shadows are reserved strictly for portaled floating overlays (`--shadow-overlay`) and the 1px button lip (`--shadow-control`).

## Shapes

The form language follows GitHub Primer's crisp, machined corner radii—never sharply brutalist (`0px`) except on edge-flush full-height bands, and never overly soft (`12px+`) on rectangular controls:

- **Universal Control & Box Radius (`6px`):** Standard corner radius for buttons, select triggers, dropdown items, text inputs, tooltips, Primer Box cards, console log rows, tab hover pills, and the header brand icon frame.
- **Overlay Container Radius (`8px`):** Slightly wider outer radius on `SelectContent` dropdown panels so `6px` inner `SelectItem` rows nest concentrically inside `6px` (`p-1.5`) viewport padding.
- **Micro Utility Radius (`4px`):** Compact interactive toggles inside the `28px` status bar (`RNU`, `WRAP`) and the top/right corners of Yjs collaborator cursor labels (`4px 4px 4px 0`).
- **Keycap Radius (`5px`):** Dedicated corner radius for `.primer-kbd` shortcut caps.
- **Full Pill (`9999px`):** Badges, CounterLabels, peer presence chips, inline rename input in the header, 7px–8px status/peer color dots, 2px active tab underline caps, and thin scrollbars.
- **Edge-Flush Anchors (`0px`):** Top header, 40px sub-headers, bottom status bar, and the flush-left Vim mode indicator span meet viewport edges cleanly without rounding.

## Components

Controls feel compact, tactile, and unmistakably GitHub Primer: crisp 1px borders, 28px standard height, fast `150ms` color transitions, and high-visibility 2px Primer blue focus outlines (`focus-visible:outline-2 focus-visible:outline-[var(--ring)]`).

### Buttons
Compact `28px` height (`h-[28px] px-2.5`; `sm`: `26px px-2`; `icon`: `28px × 28px`), `6px` radius, `12.5px` medium sans label (`600` on emphasis variants), `6px` icon-to-label gap.
- **Primary (`variant="primary"`):** `--success-emphasis` background, white text, subtle translucent inner border (`border-black/15` light / `border-white/10` dark), `--shadow-control`, hover shifts to `--success-emphasis-hover`, active applies `brightness-95`. Used for `Run`.
- **Default (`variant="default"`):** `--control-bg` fill, `--fg-default` text, `--control-border` 1px stroke, `--shadow-control`. Hover shifts to `--control-bg-hover` and `--border-default`; active shifts to `--control-bg-active`. Used for room copy pill, `Snapshot`, and Box form actions.
- **Destructive (`variant="destructive"`):** `--danger-emphasis` fill, white text, `--shadow-control`, hover shifts to `--danger-emphasis-hover`. Replaces `Run` as `Stop` while execution is active.
- **Ghost (`variant="ghost"`):** Transparent fill, `--fg-muted` ink, fills with `--control-bg-hover` and `--fg-default` on hover. Used for icon actions (`New room`, theme switch, copy code, copy/clear console).
- **Toggle (`variant="toggle"`):** Resting state matches Default with muted ink; pressed state (`aria-pressed="true"`) adopts `--accent-subtle` fill, `--accent-fg` ink, `--accent-muted` border, and `600` weight. Used for `Vim` and `Shortcuts & Room` triggers.

### Badges & Chips
- **Status Badges (`Badge`):** Full pill (`9999px`), `11px` medium (`16px` line-height), `px-2 py-0.5`, 1px tinted border + subtle wash across `default`, `accent`, `success`, `attention`, `danger`, and `done` variants. Execution badges add `font-mono tabular-nums`.
- **CounterLabel (`Badge variant="counter"`):** Borderless pill (`--border-subtle` fill, `--fg-default` 600 weight, `min-w-[20px]`, `tabular-nums`) nested inside the `Output` tab trigger when log entries exist.
- **Peer Presence Chip:** `24px`-tall pill (`rounded-full`) with `--bg-canvas-default` fill, 1px `--border-default`, an 8px solid peer-color dot (`PEER_COLORS`), and truncated `11.5px` medium name (`max-w-[92px]`). Clicking your own chip swaps cleanly into an inline `24px` rounded-full `Input` for renaming.

### Boxes / Containers
- **Primer Box Card:** `6px` radius, `1px solid var(--border-default)`, `overflow-hidden`, zero drop shadow. Header strip uses `--bg-canvas-subtle` with a bottom hairline border (`px-3 py-2`, `12.5px` semibold heading); body sits on `--bg-canvas-default` (`p-3` or `divide-y divide-[var(--border-muted)]` for command tables). Used in the inline `Shortcuts & Room` tab (`Room & Sharing`, `Vim Ex Commands`, `Global Shortcuts`).

### Inputs & Selects
- **Text Input (`Input`):** `28px` height, `6px` radius, `--bg-canvas-default` fill, `1px solid var(--border-default)`, `12.5px` sans text, `--fg-subtle` placeholder. Focus shifts border and 2px inset outline (`outline-offset: -1px`) to `--ring`.
- **Select (`SelectTrigger` / `SelectContent` / `SelectItem`):** Trigger mirrors Default Button geometry (`28px`, `6px` radius, `--control-bg`, `--shadow-control`, muted 14px `ChevronDown`). Portaled dropdown uses `8px` radius, `--bg-overlay`, 1px `--border-default`, `--shadow-overlay`, and `p-1.5` padding around `6px`-rounded items with a left-aligned `--accent-fg` checkmark indicator and `--control-bg-hover` highlight.

### Navigation (UnderlineNav Tabs)
- **Primer UnderlineNav (`TabsList` / `TabsTrigger`):** Hosted inside a `40px` `--bg-canvas-subtle` bar with bottom hairline border. Each `40px`-tall trigger renders a `13px` label + 14px Lucide icon, a `6px` `--border-subtle` hover pill inset behind the label (`::before`), and a `2px` full-rounded `--underline-active` coral bottom bar (`::after`) on `data-[state=active]`. Replaces disruptive modals with an inline `Shortcuts & Room` pane.

### Signature Components
- **Primer Blob Header (`CodeEditor`):** `40px` `--bg-canvas-subtle` strip above CodeMirror showing a muted `FileCode2` icon, semibold mono filename (`main.js` / `main.ts` / `main.py`), `·`-separated tabular line count and byte size, and a ghost copy-raw-code icon button.
- **Vim Mode Status Pill (`StatusBar`):** Flush-left `28px`-tall, `min-w-[78px]` unrounded mono badge (`11px`, `600`, `0.04em` tracking) that changes fill instantaneously with Vim mode (`NORMAL` → `--accent-emphasis`, `INSERT` → `--success-emphasis`, `VISUAL`/`V-LINE`/`V-BLOCK` → `--done-emphasis`, `REPLACE` → `--danger-emphasis`, `STANDARD` → `--control-bg` with right hairline border).
- **Primer Keyboard Cap (`.primer-kbd`):** `20px` min-height inline mono cap (`11px`, `5px` radius, `0 5px` padding, `--bg-canvas-subtle`, 1px `--border-default`, `inset 0 -1px 0` bottom bevel) for keyboard and Ex command hints.

## Do's and Don'ts

### Do:
- **Do** bind all component colors, borders, and shadows to Primer semantic CSS custom properties (`--bg-canvas-*`, `--fg-*`, `--border-*`, `--control-*`, `--accent-*`, `--success-*`, `--danger-*`) so both Primer Dark and Primer Light themes stay synchronized.
- **Do** align paired split-pane sub-headers to `40px` (`h-[40px]`) on `--bg-canvas-subtle` with a shared bottom hairline border.
- **Do** keep standard toolbar controls (`Button`, `SelectTrigger`, `Input`) at `28px` height with `6px` border radius and visible `2px` `--ring` focus outlines.
- **Do** apply `tabular-nums` (`font-variant-numeric: tabular-nums`) to every live counter, line number, duration badge, byte size, and cursor coordinate.
- **Do** pair icons with accessible `aria-label` or visible text, mark decorative icons `aria-hidden="true"`, and respect `prefers-reduced-motion: reduce`.

### Don't:
- **Don't** add decorative backdrop blurs, neon glow shadows, gradient fills, or outer drop shadows to persistent panes or Primer Box containers.
- **Don't** use Primer Execution Green (`--success-emphasis`) on more than one primary action per toolbar or for non-execution utility buttons.
- **Don't** use emoji or raw Unicode glyphs as UI icons; use Lucide SVG icons sized consistently (`12px–16px`, stroke width `1.75–2`).
- **Don't** introduce heavy centered modals for reference or room utilities when the inline Primer UnderlineNav tab (`Shortcuts & Room`) can host them without covering the code buffer.
- **Don't** hardcode dark-only or light-only hex values inside new UI components; add or reuse paired theme tokens in `src/index.css`.
