import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { generateRoomKeyBase64Url } from '../../src/lib/crypto';
import { RemoteCursorDecorationManager } from './cursorDecorations';
import {
  buildCodingPagesShareUrl,
  generateHumanRoomId,
  mapVsCodeLanguageToCodingPages,
  parseCodingPagesRoomUrl,
} from './roomUrl';
import {
  VsCodeCollabBridge,
  type BridgeConnectionState,
  type RemotePeerCursor,
} from './sessionBridge';
import { computeMinimalTextDiff } from './textDiff';

interface ActiveFileSession {
  uriKey: string;
  document: vscode.TextDocument;
  bridge: VsCodeCollabBridge;
  shareUrl: string;
  decorations: RemoteCursorDecorationManager;
  connectionState: BridgeConnectionState;
  peers: RemotePeerCursor[];
  applyingRemote: boolean;
  pendingRemoteText: string | null;
  autoSaveTimer: ReturnType<typeof setTimeout> | null;
}

const activeSessions = new Map<string, ActiveFileSession>();
let statusBarItem: vscode.StatusBarItem | null = null;

function getConfig() {
  const cfg = vscode.workspace.getConfiguration('codingPages');
  const baseUrl = cfg.get<string>('baseUrl', 'https://ghpages.github.io/coding');
  const configuredName = cfg.get<string>('userName', '').trim();
  const userName = configuredName || os.userInfo().username || 'VS Code';
  const userColor = cfg.get<string>('userColor', '#2f81f7');
  const autoSaveOnRemoteEdit = cfg.get<boolean>('autoSaveOnRemoteEdit', false);
  return { baseUrl, userName, userColor, autoSaveOnRemoteEdit };
}

function getVisibleEditorsForUri(uriKey: string): vscode.TextEditor[] {
  return vscode.window.visibleTextEditors.filter(
    (editor) => editor.document.uri.toString() === uriKey,
  );
}

function updateStatusBar(): void {
  if (!statusBarItem) return;
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    statusBarItem.hide();
    return;
  }

  const session = activeSessions.get(editor.document.uri.toString());
  if (!session) {
    statusBarItem.text = '$(broadcast) Coding Pages';
    statusBarItem.tooltip = 'Share this local file live with Coding Pages (E2EE)';
    statusBarItem.command = 'codingPages.shareCurrentFile';
    statusBarItem.backgroundColor = undefined;
    statusBarItem.show();
    return;
  }

  const peerCount = session.peers.length;
  const peerSuffix = peerCount > 0 ? ` (${peerCount + 1})` : '';
  if (session.connectionState === 'connected') {
    statusBarItem.text = `$(radio-tower) Coding Pages: Live${peerSuffix}`;
    statusBarItem.tooltip = `Room: ${session.bridge.roomId}\nClick to copy link, open in browser, or stop sharing.`;
  } else if (session.connectionState === 'connecting') {
    statusBarItem.text = '$(sync~spin) Coding Pages: Connecting…';
    statusBarItem.tooltip = `Connecting to E2EE room ${session.bridge.roomId}…`;
  } else {
    statusBarItem.text = '$(warning) Coding Pages: Reconnecting…';
    statusBarItem.tooltip = `Disconnected from room ${session.bridge.roomId}. Attempting to reconnect…`;
  }
  statusBarItem.command = 'codingPages.copyShareLink';
  statusBarItem.show();
}

async function flushRemoteTextToDocument(session: ActiveFileSession): Promise<void> {
  if (session.applyingRemote) return;

  while (session.pendingRemoteText !== null) {
    const targetText = session.pendingRemoteText;
    session.pendingRemoteText = null;

    const currentText = session.document.getText();
    if (currentText === targetText) continue;

    const diff = computeMinimalTextDiff(currentText, targetText);
    const startPos = session.document.positionAt(diff.prefix);
    const endPos = session.document.positionAt(diff.prefix + diff.deleteCount);

    const edit = new vscode.WorkspaceEdit();
    edit.replace(session.document.uri, new vscode.Range(startPos, endPos), diff.insertText);

    session.applyingRemote = true;
    try {
      await vscode.workspace.applyEdit(edit);
    } finally {
      session.applyingRemote = false;
    }

    const { autoSaveOnRemoteEdit } = getConfig();
    if (autoSaveOnRemoteEdit && !session.document.isUntitled) {
      if (session.autoSaveTimer) clearTimeout(session.autoSaveTimer);
      session.autoSaveTimer = setTimeout(() => {
        session.autoSaveTimer = null;
        void session.document.save();
      }, 600);
    }
  }
}

function stopSession(uriKey: string): void {
  const session = activeSessions.get(uriKey);
  if (!session) return;
  activeSessions.delete(uriKey);
  if (session.autoSaveTimer) clearTimeout(session.autoSaveTimer);
  session.decorations.clearEditors(getVisibleEditorsForUri(uriKey));
  session.decorations.dispose();
  session.bridge.destroy();
  updateStatusBar();
}

async function startSessionForDocument(
  document: vscode.TextDocument,
  roomId: string,
  roomKeyB64: string,
  isHost: boolean,
): Promise<ActiveFileSession> {
  const uriKey = document.uri.toString();
  if (activeSessions.has(uriKey)) {
    stopSession(uriKey);
  }

  const { baseUrl, userName, userColor } = getConfig();
  const filename = path.basename(document.fileName || 'untitled.md');
  const initialText = document.getText();
  const language = mapVsCodeLanguageToCodingPages(document.languageId, filename, initialText);
  const shareUrl = buildCodingPagesShareUrl(baseUrl, roomId, roomKeyB64);
  const decorations = new RemoteCursorDecorationManager();

  const session: ActiveFileSession = {
    uriKey,
    document,
    bridge: null as unknown as VsCodeCollabBridge,
    shareUrl,
    decorations,
    connectionState: 'connecting',
    peers: [],
    applyingRemote: false,
    pendingRemoteText: null,
    autoSaveTimer: null,
  };

  const bridge = new VsCodeCollabBridge({
    roomId,
    roomKeyB64,
    userName,
    userColor,
    language,
    filename,
    initialText: isHost ? initialText : undefined,
    isHost,
    onRemoteTextChange: (nextText) => {
      session.pendingRemoteText = nextText;
      void flushRemoteTextToDocument(session);
    },
    onPeersChange: (peers) => {
      session.peers = peers;
      session.decorations.render(getVisibleEditorsForUri(uriKey), peers);
      updateStatusBar();
    },
    onConnectionStateChange: (state) => {
      session.connectionState = state;
      updateStatusBar();
    },
  });

  session.bridge = bridge;
  activeSessions.set(uriKey, session);
  updateStatusBar();

  await bridge.connect();

  // Broadcast initial cursor position if the document is currently active
  const activeEditor = vscode.window.activeTextEditor;
  if (activeEditor && activeEditor.document.uri.toString() === uriKey) {
    const sel = activeEditor.selection;
    bridge.setLocalCursor(document.offsetAt(sel.anchor), document.offsetAt(sel.active));
  }

  return session;
}

export function activate(context: vscode.ExtensionContext): void {
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  context.subscriptions.push(statusBarItem);

  const shareCmd = vscode.commands.registerCommand('codingPages.shareCurrentFile', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showWarningMessage('Open a file first to share it with Coding Pages.');
      return;
    }

    const uriKey = editor.document.uri.toString();
    const existing = activeSessions.get(uriKey);
    if (existing) {
      await vscode.env.clipboard.writeText(existing.shareUrl);
      const choice = await vscode.window.showInformationMessage(
        `Already sharing "${path.basename(editor.document.fileName)}". Share link copied!`,
        'Open in Browser',
        'Stop Sharing',
      );
      if (choice === 'Open in Browser') {
        void vscode.env.openExternal(vscode.Uri.parse(existing.shareUrl));
      } else if (choice === 'Stop Sharing') {
        stopSession(uriKey);
      }
      return;
    }

    const roomId = generateHumanRoomId();
    const roomKeyB64 = generateRoomKeyBase64Url();

    try {
      const session = await startSessionForDocument(editor.document, roomId, roomKeyB64, true);
      await vscode.env.clipboard.writeText(session.shareUrl);
      const choice = await vscode.window.showInformationMessage(
        `Live E2EE room ready for "${path.basename(editor.document.fileName)}" — link copied to clipboard.`,
        'Open in Browser',
        'Stop Sharing',
      );
      if (choice === 'Open in Browser') {
        void vscode.env.openExternal(vscode.Uri.parse(session.shareUrl));
      } else if (choice === 'Stop Sharing') {
        stopSession(uriKey);
      }
    } catch (err) {
      void vscode.window.showErrorMessage(
        `Failed to start Coding Pages session: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });

  const joinCmd = vscode.commands.registerCommand('codingPages.joinRoom', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showWarningMessage('Open a local file (or untitled tab) to sync with a Coding Pages room.');
      return;
    }

    const input = await vscode.window.showInputBox({
      prompt: 'Paste a Coding Pages room URL (including #k=... encryption key)',
      placeHolder: 'https://ghpages.github.io/coding/amber-fox-123456#k=...',
      ignoreFocusOut: true,
    });
    if (!input) return;

    const parsed = parseCodingPagesRoomUrl(input);
    if (!parsed || !parsed.roomKey) {
      void vscode.window.showErrorMessage(
        'Invalid Coding Pages link. Make sure the URL includes the #k=... encryption key.',
      );
      return;
    }

    if (editor.document.getText().trim().length > 0) {
      const confirm = await vscode.window.showWarningMessage(
        `Syncing room "${parsed.roomId}" will update "${path.basename(editor.document.fileName)}" with remote edits. Continue?`,
        { modal: true },
        'Sync Room',
      );
      if (confirm !== 'Sync Room') return;
    }

    try {
      await startSessionForDocument(editor.document, parsed.roomId, parsed.roomKey, false);
      void vscode.window.showInformationMessage(
        `Connected "${path.basename(editor.document.fileName)}" to Coding Pages room "${parsed.roomId}".`,
      );
    } catch (err) {
      void vscode.window.showErrorMessage(
        `Failed to join Coding Pages room: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });

  const copyLinkCmd = vscode.commands.registerCommand('codingPages.copyShareLink', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const session = activeSessions.get(editor.document.uri.toString());
    if (!session) {
      void vscode.commands.executeCommand('codingPages.shareCurrentFile');
      return;
    }
    const action = await vscode.window.showQuickPick(
      [
        { label: '$(copy) Copy Share Link', id: 'copy', description: session.shareUrl },
        { label: '$(globe) Open Room in Browser', id: 'open' },
        { label: '$(debug-disconnect) Stop Sharing This File', id: 'stop' },
      ],
      { placeHolder: `Coding Pages Room: ${session.bridge.roomId}` },
    );
    if (!action) return;
    if (action.id === 'copy') {
      await vscode.env.clipboard.writeText(session.shareUrl);
      void vscode.window.showInformationMessage('Coding Pages share link copied to clipboard.');
    } else if (action.id === 'open') {
      void vscode.env.openExternal(vscode.Uri.parse(session.shareUrl));
    } else if (action.id === 'stop') {
      stopSession(session.uriKey);
      void vscode.window.showInformationMessage('Stopped Coding Pages live sharing.');
    }
  });

  const stopCmd = vscode.commands.registerCommand('codingPages.stopSharing', () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const uriKey = editor.document.uri.toString();
    if (activeSessions.has(uriKey)) {
      stopSession(uriKey);
      void vscode.window.showInformationMessage('Stopped Coding Pages live sharing.');
    }
  });

  const docChangeListener = vscode.workspace.onDidChangeTextDocument((event) => {
    const session = activeSessions.get(event.document.uri.toString());
    if (!session || session.applyingRemote || event.contentChanges.length === 0) return;

    session.bridge.applyIncrementalLocalChanges(
      event.contentChanges.map((ch) => ({
        offset: ch.rangeOffset,
        deleteCount: ch.rangeLength,
        insertText: ch.text,
      })),
    );
  });

  const selectionListener = vscode.window.onDidChangeTextEditorSelection((event) => {
    const session = activeSessions.get(event.textEditor.document.uri.toString());
    if (!session || session.applyingRemote) return;
    const sel = event.selections[0];
    if (!sel) return;
    const doc = event.textEditor.document;
    session.bridge.setLocalCursor(doc.offsetAt(sel.anchor), doc.offsetAt(sel.active));
  });

  const activeEditorListener = vscode.window.onDidChangeActiveTextEditor((editor) => {
    updateStatusBar();
    if (!editor) return;
    const session = activeSessions.get(editor.document.uri.toString());
    if (session) {
      session.decorations.render([editor], session.peers);
    }
  });

  const docCloseListener = vscode.workspace.onDidCloseTextDocument((doc) => {
    stopSession(doc.uri.toString());
  });

  context.subscriptions.push(
    shareCmd,
    joinCmd,
    copyLinkCmd,
    stopCmd,
    docChangeListener,
    selectionListener,
    activeEditorListener,
    docCloseListener,
  );

  updateStatusBar();
}

export function deactivate(): void {
  for (const uriKey of Array.from(activeSessions.keys())) {
    stopSession(uriKey);
  }
}
