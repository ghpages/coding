import { describe, expect, it } from 'vitest';
import { MCP_BRIDGE_CHANNEL, applyCodePatch, startMcpEditorBridge } from './mcpBridge';

describe('mcpBridge applyCodePatch', () => {
  it('replaces a unique matching snippet cleanly', () => {
    const src = 'const x = 1;\nconsole.log(x);\n';
    const res = applyCodePatch(src, 'const x = 1;', 'const x = 42;');
    expect(res).toEqual({
      ok: true,
      nextCode: 'const x = 42;\nconsole.log(x);\n',
      replacements: 1,
    });
  });

  it('rejects ambiguous matches unless replaceAll is true', () => {
    const src = 'foo();\nfoo();\n';
    const amb = applyCodePatch(src, 'foo()', 'bar()');
    expect(amb.ok).toBe(false);
    expect(amb.error).toContain('multiple');

    const all = applyCodePatch(src, 'foo()', 'bar()', true);
    expect(all).toEqual({
      ok: true,
      nextCode: 'bar();\nbar();\n',
      replacements: 2,
    });
  });

  it('rejects missing or empty oldText', () => {
    expect(applyCodePatch('hello', '', 'world').ok).toBe(false);
    expect(applyCodePatch('hello', 'missing', 'world').ok).toBe(false);
  });

  it('enforces explicit human confirmWriteAction before applying patch_code, replace_code, or run_code', async () => {
    let code = 'const a = 1;\n';
    let runs = 0;
    let allowNext = false;

    const stop = startMcpEditorBridge({
      tabId: 'tab-test-1',
      getRoomId: () => 'room-mcp-guard',
      getLanguage: () => 'javascript',
      getCode: () => code,
      getEntries: () => [],
      getRole: () => 'host',
      getIsLockedOut: () => false,
      getPeers: () => [],
      replaceCode: async (next) => {
        code = next;
      },
      runCode: () => {
        runs += 1;
      },
      confirmWriteAction: async () => allowNext,
    });

    const client = new BroadcastChannel(MCP_BRIDGE_CHANNEL);
    const sendReq = (action: string, payload?: Record<string, unknown>) =>
      new Promise<{ ok: boolean; error?: string }>((resolve) => {
        const requestId = `req-${Math.random().toString(36).slice(2, 8)}`;
        const onMsg = (ev: MessageEvent) => {
          if (ev.data?.kind === 'mcp-bridge-response' && ev.data?.requestId === requestId) {
            client.removeEventListener('message', onMsg);
            resolve({ ok: Boolean(ev.data.ok), error: ev.data.error });
          }
        };
        client.addEventListener('message', onMsg);
        client.postMessage({
          kind: 'mcp-bridge-request',
          requestId,
          action,
          roomId: 'room-mcp-guard',
          tabId: 'tab-test-1',
          payload,
        });
      });

    // Denied by human -> must NOT modify code or run
    const deniedPatch = await sendReq('patch_code', { oldText: 'const a = 1;', newText: 'const a = 2;' });
    expect(deniedPatch.ok).toBe(false);
    expect(code).toBe('const a = 1;\n');

    const deniedRun = await sendReq('run_code');
    expect(deniedRun.ok).toBe(false);
    expect(runs).toBe(0);

    // Approved by human -> applies cleanly
    allowNext = true;
    const okPatch = await sendReq('patch_code', { oldText: 'const a = 1;', newText: 'const a = 99;' });
    expect(okPatch.ok).toBe(true);
    expect(code).toBe('const a = 99;\n');

    const okRun = await sendReq('run_code');
    expect(okRun.ok).toBe(true);
    expect(runs).toBe(1);

    client.close();
    stop();
  });
});
