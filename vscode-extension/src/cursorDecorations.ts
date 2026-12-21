import * as vscode from 'vscode';
import type { RemotePeerCursor } from './sessionBridge';

interface PeerDecorationBundle {
  color: string;
  name: string;
  caretType: vscode.TextEditorDecorationType;
  selectionType: vscode.TextEditorDecorationType;
}

/**
 * Manages VS Code TextEditorDecorationTypes for remote Coding Pages collaborators'
 * carets, name badges, and text selections.
 */
export class RemoteCursorDecorationManager {
  private readonly bundles = new Map<number, PeerDecorationBundle>();

  render(editors: readonly vscode.TextEditor[], peers: RemotePeerCursor[]): void {
    const activeIds = new Set(peers.map((p) => p.clientId));

    // Dispose decorations for peers that left
    for (const [clientId, bundle] of this.bundles.entries()) {
      if (!activeIds.has(clientId)) {
        bundle.caretType.dispose();
        bundle.selectionType.dispose();
        this.bundles.delete(clientId);
      }
    }

    for (const peer of peers) {
      let bundle = this.bundles.get(peer.clientId);
      if (!bundle || bundle.color !== peer.color || bundle.name !== peer.name) {
        bundle?.caretType.dispose();
        bundle?.selectionType.dispose();
        bundle = {
          color: peer.color,
          name: peer.name,
          caretType: vscode.window.createTextEditorDecorationType({
            borderStyle: 'solid',
            borderWidth: '0 0 0 2px',
            borderColor: peer.color,
            after: {
              contentText: ` ${peer.name} `,
              backgroundColor: peer.color,
              color: '#ffffff',
              margin: '0 0 0 2px',
              fontWeight: '600',
            },
          }),
          selectionType: vscode.window.createTextEditorDecorationType({
            backgroundColor: `${peer.color}33`,
            borderRadius: '2px',
          }),
        };
        this.bundles.set(peer.clientId, bundle);
      }

      for (const editor of editors) {
        const doc = editor.document;
        const maxOffset = doc.getText().length;
        if (peer.headOffset === null || peer.anchorOffset === null) {
          editor.setDecorations(bundle.caretType, []);
          editor.setDecorations(bundle.selectionType, []);
          continue;
        }

        const anchor = Math.max(0, Math.min(peer.anchorOffset, maxOffset));
        const head = Math.max(0, Math.min(peer.headOffset, maxOffset));
        const headPos = doc.positionAt(head);
        editor.setDecorations(bundle.caretType, [new vscode.Range(headPos, headPos)]);

        if (anchor !== head) {
          const fromPos = doc.positionAt(Math.min(anchor, head));
          const toPos = doc.positionAt(Math.max(anchor, head));
          editor.setDecorations(bundle.selectionType, [new vscode.Range(fromPos, toPos)]);
        } else {
          editor.setDecorations(bundle.selectionType, []);
        }
      }
    }
  }

  clearEditors(editors: readonly vscode.TextEditor[]): void {
    for (const bundle of this.bundles.values()) {
      for (const editor of editors) {
        editor.setDecorations(bundle.caretType, []);
        editor.setDecorations(bundle.selectionType, []);
      }
    }
  }

  dispose(): void {
    for (const bundle of this.bundles.values()) {
      bundle.caretType.dispose();
      bundle.selectionType.dispose();
    }
    this.bundles.clear();
  }
}
