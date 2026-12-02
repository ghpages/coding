# Vim Commands & Shortcuts

`coding-pages` uses a standard CodeMirror 6 keymap by default (`STANDARD`) and includes an optional Vim mode (`@replit/codemirror-vim`) you can toggle on/off anytime with the **Vim** button in the top toolbar (your preference is persisted in `localStorage`).

## Global Shortcuts

Global shortcuts work across the workspace, including for View-only guests and regardless of whether Vim mode is enabled:

| Shortcut | Action |
| --- | --- |
| `Ctrl + Enter` / `⌘ + Enter` | Run current buffer |
| `Ctrl + K` / `⌘ + K` | Clear console output |
| `Ctrl + Z` / `⌘ + Z` | Undo edit (`Y.UndoManager`) |
| `Ctrl + Shift + Z` / `⌘ + Shift + Z` / `Ctrl + Y` | Redo edit (`Y.UndoManager`) |
| `u` / `Ctrl + R` (Vim Normal mode) | Undo / Redo via `Y.UndoManager` (supports repeat counts like `3u` and `2<C-r>`, plus `:u` / `:undo` / `:red` / `:redo`) |

## Custom Ex Commands

Press `:` in Vim `NORMAL` mode to open the command bar at the bottom of the editor.

| Command | Alias | Action |
| --- | --- | --- |
| `:write` | `:w` | Run current buffer |
| `:run` | `:run` | Run current buffer |
| `:clear` | `:cl` | Clear console output |
| `:lang <name>` | `:lang` | Switch runtime language (`js`, `ts`, `py`, `kt`, `dart`); synced across room peers |
| `:share` | `:share` | Copy compressed offline snapshot URL (`#s=...`) to clipboard |
| `:help` | `:h` | Open the inline **Room & Access** tab |

## Supported `:set` Options

You can pass one or more options to `:set` (or `:se`), including `!` to toggle boolean options:

| Option | Effect |
| --- | --- |
| `:set nu` / `:set nonu` / `:set nu!` | Show, hide, or toggle line numbers (`nonu` also disables `rnu`) |
| `:set rnu` / `:set nornu` / `:set rnu!` | Enable, disable, or toggle relative line numbers |
| `:set wrap` / `:set nowrap` / `:set wrap!` | Enable, disable, or toggle soft line wrapping |
| `:set ts=4` (or `tabstop`, `sw`, `shiftwidth`) | Set indentation width (`1`–`8` spaces) |
| `:set vim` / `:set novim` / `:set vim!` | Enable, disable, or toggle Vim keybindings |
| `:set bg=dark` / `:set bg=light` (or `theme=`) | Switch between GitHub Primer Dark and Primer Light |
| `:set ft=kt` (or `lang=`, `filetype=`) | Switch runtime language (`js`, `ts`, `py`, `kt`, `dart`) |
| `:set` (no arguments) | Show current editor option values in the status bar |
