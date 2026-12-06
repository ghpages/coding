import { isSupportedLanguage } from '@/lib/defaults';
import type { ConsoleEntry, Language, ParticipantRole, PeerUser } from '@/types';

export const MCP_BRIDGE_CHANNEL = 'coding-pages:mcp-bridge';

export interface McpBridgeRoomSummary {
  tabId: string;
  roomId: string;
  language: Language;
  lineCount: number;
  role: ParticipantRole;
  isLockedOut: boolean;
  peers: Array<{ name: string; color: string; isSelf: boolean }>;
  updatedAt: number;
}

export interface McpWriteConfirmationRequest {
  action: 'patch_code' | 'replace_code' | 'run_code';
  roomId: string;
  summary: string;
}

export interface McpBridgeAdapter {
  tabId: string;
  getRoomId: () => string;
  getLanguage: () => Language;
  getCode: () => string;
  getEntries: () => ConsoleEntry[];
  getRole: () => ParticipantRole;
  getIsLockedOut: () => boolean;
  getPeers: () => PeerUser[];
  replaceCode: (code: string, language?: Language) => Promise<void>;
  runCode: () => void;
  /**
   * Security [#12]: Explicit human confirmation hook before applying write/execute MCP actions
   * (`patch_code`, `replace_code`, `run_code`) to defend against indirect prompt injection.
   */
  confirmWriteAction?: (req: McpWriteConfirmationRequest) => Promise<boolean>;
}

export interface PatchResult {
  ok: boolean;
  nextCode?: string;
  replacements?: number;
  error?: string;
}

/**
 * Applies a deterministic search-and-replace patch to source code.
 * Rejects missing or ambiguous targets (when `replaceAll` is false) so AI edits
 * never corrupt unrelated lines.
 */
export function applyCodePatch(
  source: string,
  oldText: string,
  newText: string,
  replaceAll = false,
): PatchResult {
  if (!oldText) {
    return { ok: false, error: 'oldText must be a non-empty string.' };
  }
  const firstIdx = source.indexOf(oldText);
  if (firstIdx < 0) {
    return { ok: false, error: 'oldText was not found in the active editor buffer.' };
  }
  if (!replaceAll) {
    const secondIdx = source.indexOf(oldText, firstIdx + oldText.length);
    if (secondIdx >= 0) {
      return {
        ok: false,
        error:
          'oldText matched multiple locations. Provide more surrounding context or set replaceAll: true.',
      };
    }
    const nextCode = source.slice(0, firstIdx) + newText + source.slice(firstIdx + oldText.length);
    return { ok: true, nextCode, replacements: 1 };
  }

  const parts = source.split(oldText);
  return {
    ok: true,
    nextCode: parts.join(newText),
    replacements: parts.length - 1,
  };
}

interface BridgeRequestMessage {
  kind: 'mcp-bridge-request';
  requestId: string;
  action: 'list_active_rooms' | 'get_active_code' | 'replace_code' | 'patch_code' | 'run_code';
  roomId?: string;
  tabId?: string;
  payload?: Record<string, unknown>;
}

/**
 * Bridges an open coding-pages editor tab to the same-origin `mcp.html` WebMCP page
 * over ephemeral BroadcastChannel (zero storage, zero encryption key exposure).
 */
export function startMcpEditorBridge(adapter: McpBridgeAdapter): () => void {
  if (typeof BroadcastChannel === 'undefined') {
    return () => undefined;
  }

  let channel: BroadcastChannel;
  try {
    channel = new BroadcastChannel(MCP_BRIDGE_CHANNEL);
  } catch {
    return () => undefined;
  }

  const buildSummary = (): McpBridgeRoomSummary => {
    const code = adapter.getCode();
    return {
      tabId: adapter.tabId,
      roomId: adapter.getRoomId(),
      language: adapter.getLanguage(),
      lineCount: code ? code.split('\n').length : 0,
      role: adapter.getRole(),
      isLockedOut: adapter.getIsLockedOut(),
      peers: adapter.getPeers().map((p) => ({
        name: p.name,
        color: p.color,
        isSelf: p.isSelf,
      })),
      updatedAt: Date.now(),
    };
  };

  const reply = (requestId: string, ok: boolean, data?: unknown, error?: string) => {
    try {
      channel.postMessage({
        kind: 'mcp-bridge-response',
        requestId,
        tabId: adapter.tabId,
        roomId: adapter.getRoomId(),
        ok,
        data,
        error,
      });
    } catch {
      // ignore closed channel
    }
  };

  channel.onmessage = (event: MessageEvent<BridgeRequestMessage>) => {
    const msg = event.data;
    if (!msg || msg.kind !== 'mcp-bridge-request' || typeof msg.requestId !== 'string') {
      return;
    }

    if (msg.action === 'list_active_rooms') {
      reply(msg.requestId, true, buildSummary());
      return;
    }

    // Filter by tabId / roomId when caller explicitly targeted a specific tab or room
    if (msg.tabId && msg.tabId !== adapter.tabId) {
      return;
    }
    if (msg.roomId && msg.roomId !== adapter.getRoomId()) {
      return;
    }

    if (adapter.getIsLockedOut()) {
      reply(
        msg.requestId,
        false,
        undefined,
        `Room "${adapter.getRoomId()}" is currently locked in Waiting Room.`,
      );
      return;
    }

    if (msg.action === 'get_active_code') {
      const code = adapter.getCode();
      reply(msg.requestId, true, {
        ...buildSummary(),
        code,
        recentOutput: adapter.getEntries().slice(-30).map((e) => ({
          level: e.level,
          text: e.text,
          timestamp: e.timestamp,
        })),
      });
      return;
    }

    const authorizeWriteAction = async (
      action: 'patch_code' | 'replace_code' | 'run_code',
      summary: string,
    ): Promise<boolean> => {
      if (!adapter.confirmWriteAction) return true;
      try {
        return await adapter.confirmWriteAction({
          action,
          roomId: adapter.getRoomId(),
          summary,
        });
      } catch {
        return false;
      }
    };

    if (msg.action === 'run_code') {
      void authorizeWriteAction('run_code', `Run ${adapter.getLanguage()} code in room ${adapter.getRoomId()}`).then(
        (approved) => {
          if (!approved) {
            reply(msg.requestId, false, undefined, 'Execution denied by user in the active coding-pages tab.');
            return;
          }
          adapter.runCode();
          reply(msg.requestId, true, {
            roomId: adapter.getRoomId(),
            language: adapter.getLanguage(),
            triggered: true,
            note: 'Execution started in the live coding-pages tab. Call get_active_code shortly to read updated console output.',
          });
        },
      );
      return;
    }

    // Write operations require edit permission (Host or Editor)
    if (adapter.getRole() === 'viewer') {
      reply(
        msg.requestId,
        false,
        undefined,
        `Room "${adapter.getRoomId()}" is View-only; code edits are disabled.`,
      );
      return;
    }

    if (msg.action === 'replace_code') {
      const rawCode = msg.payload?.code;
      const rawLang = msg.payload?.language;
      if (typeof rawCode !== 'string') {
        reply(msg.requestId, false, undefined, 'code must be a string.');
        return;
      }
      if (rawCode.length > 256_000) {
        reply(msg.requestId, false, undefined, 'code exceeds 256 KB limit.');
        return;
      }
      const nextLang = isSupportedLanguage(rawLang) ? rawLang : undefined;
      const lineCount = rawCode ? rawCode.split('\n').length : 0;
      void authorizeWriteAction(
        'replace_code',
        `Replace entire buffer (${lineCount} lines${nextLang ? `, switch to ${nextLang}` : ''})`,
      ).then((approved) => {
        if (!approved) {
          reply(msg.requestId, false, undefined, 'Code replacement denied by user in the active coding-pages tab.');
          return;
        }
        return adapter
          .replaceCode(rawCode, nextLang)
          .then(() => {
            reply(msg.requestId, true, {
              roomId: adapter.getRoomId(),
              language: nextLang ?? adapter.getLanguage(),
              lineCount,
              applied: true,
            });
          })
          .catch((err) => {
            reply(
              msg.requestId,
              false,
              undefined,
              err instanceof Error ? err.message : String(err),
            );
          });
      });
      return;
    }

    if (msg.action === 'patch_code') {
      const oldText = msg.payload?.oldText;
      const newText = msg.payload?.newText;
      const replaceAll = Boolean(msg.payload?.replaceAll);
      if (typeof oldText !== 'string' || typeof newText !== 'string') {
        reply(msg.requestId, false, undefined, 'oldText and newText must be strings.');
        return;
      }
      const currentCode = adapter.getCode();
      const patched = applyCodePatch(currentCode, oldText, newText, replaceAll);
      if (!patched.ok || typeof patched.nextCode !== 'string') {
        reply(msg.requestId, false, undefined, patched.error || 'Patch failed.');
        return;
      }
      const nextCode = patched.nextCode;
      void authorizeWriteAction(
        'patch_code',
        `Patch ${patched.replacements} snippet${patched.replacements === 1 ? '' : 's'} in room ${adapter.getRoomId()}`,
      ).then((approved) => {
        if (!approved) {
          reply(msg.requestId, false, undefined, 'Code patch denied by user in the active coding-pages tab.');
          return;
        }
        return adapter
          .replaceCode(nextCode)
          .then(() => {
            reply(msg.requestId, true, {
              roomId: adapter.getRoomId(),
              language: adapter.getLanguage(),
              replacements: patched.replacements,
              lineCount: nextCode ? nextCode.split('\n').length : 0,
              applied: true,
            });
          })
          .catch((err) => {
            reply(
              msg.requestId,
              false,
              undefined,
              err instanceof Error ? err.message : String(err),
            );
          });
      });
    }
  };

  return () => {
    try {
      channel.close();
    } catch {
      // ignore
    }
  };
}
