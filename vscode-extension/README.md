# Coding Pages — VS Code Extension

Share and collaboratively edit **local VS Code files** in real time with Coding Pages browser peers using **Yjs CRDT** and **AES-256-GCM end-to-end encryption** — no backend server or account required.

## Features

- **Native VS Code Editor Sync**: Keep your LSP, Vim, Git diff, Copilot, and themes while remote browser peers collaborate on the exact same local file.
- **100% Protocol-Compatible E2EE**: Uses the exact same AES-256-GCM room encryption, SHA-256 opaque MQTT topics, and Yjs Sync/Awareness protocol as the Coding Pages web app.
- **Remote Cursor & Selection Decorations**: See remote collaborators' colored carets, name badges, and selections (including peers editing in Markdown Preview or Source mode).
- **Minimal Diff Updates**: Remote edits apply minimal prefix/suffix range replacements so your local cursor, scroll position, and Git gutter stay stable.

## Commands

| Command | Description |
| --- | --- |
| `Coding Pages: Share Current File` | Creates an E2EE room from the active local file and copies a shareable `?sync=mqtt#k=...` link to the clipboard. |
| `Coding Pages: Join Room in Current File` | Joins an existing Coding Pages room URL (`#k=...`) and syncs it live with the active local file. |
| `Coding Pages: Copy Share Link` | Opens quick actions to copy the share link, open the room in your browser, or stop sharing. |
| `Coding Pages: Stop Sharing Current File` | Disconnects the current file from live collaboration. |

## Local Development & Packaging

```bash
cd vscode-extension
npm install
npm run typecheck
npm test
npm run build
```

To run in VS Code Extension Development Host:
1. Open `vscode-extension/` in VS Code.
2. Press `F5` to launch an Extension Development Host window.
3. Open any local `.md` / `.ts` / `.py` / `.dart` file and click **Coding Pages** in the bottom-right status bar (or run `Coding Pages: Share Current File`).

To package a `.vsix` for local installation:

```bash
npx @vscode/vsce package
code --install-extension coding-pages-vscode-0.1.0.vsix
```

## Settings

- `codingPages.baseUrl`: Web app base URL used when building share links (default: `https://ghpages.github.io/coding`, or set to `http://localhost:4173` when using `npm run serve`).
- `codingPages.userName`: Display name shown on your remote cursor (defaults to OS username).
- `codingPages.userColor`: Hex color for your remote cursor and selection highlight.
- `codingPages.autoSaveOnRemoteEdit`: Automatically save the local file after remote collaborators edit it (default: `false`).
