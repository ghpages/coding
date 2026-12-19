import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoSandbox } from './goSandbox';

describe('GoSandbox (Yaegi WebAssembly opaque-origin iframe)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('boots sandbox-go.html with sandbox=allow-scripts, runs Go via MessageChannel, and tears down cleanly', async () => {
    let messageHandler: ((ev: MessageEvent) => void) | null = null;
    let connectedPort: {
      onmessage: ((ev: MessageEvent) => void) | null;
      postMessage: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    } | null = null;

    const fakeContentWindow = {
      postMessage: vi.fn((_msg: unknown, _origin: string, transfer?: unknown[]) => {
        connectedPort = (transfer?.[0] as typeof connectedPort) ?? null;
      }),
    };

    const attrs: Record<string, string> = {};
    const fakeIframe = {
      setAttribute: vi.fn((k: string, v: string) => {
        attrs[k] = v;
      }),
      tabIndex: 0,
      style: { cssText: '' },
      src: '',
      contentWindow: fakeContentWindow,
      remove: vi.fn(),
    };

    const port1 = {
      onmessage: null as ((ev: MessageEvent) => void) | null,
      postMessage: vi.fn((msg: { type: string; runId: number; code: string }) => {
        if (msg.type === 'run') {
          port1.onmessage?.({
            data: { type: 'status', status: 'loading', message: 'Loading Go runtime (Yaegi Wasm)...' },
          } as MessageEvent);
          port1.onmessage?.({
            data: { type: 'status', status: 'ready', message: 'Go Wasm ready' },
          } as MessageEvent);
          port1.onmessage?.({
            data: { type: 'status', status: 'running', message: 'Running Go...' },
          } as MessageEvent);
          port1.onmessage?.({
            data: { type: 'log', runId: msg.runId, level: 'log', text: 'Go Wasm ready: 42' },
          } as MessageEvent);
          port1.onmessage?.({
            data: { type: 'done', runId: msg.runId, ok: true, durationMs: 12 },
          } as MessageEvent);
        }
      }),
      close: vi.fn(),
    };
    const port2 = {
      onmessage: null,
      postMessage: vi.fn(),
      close: vi.fn(),
    };

    vi.stubGlobal('MessageChannel', class {
      port1 = port1;
      port2 = port2;
    });
    vi.stubGlobal('window', {
      location: { href: 'https://ghpages.github.io/coding/abc-defg-hij' },
      addEventListener: vi.fn((type: string, fn: (ev: MessageEvent) => void) => {
        if (type === 'message') messageHandler = fn;
      }),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('document', {
      createElement: vi.fn(() => fakeIframe),
      body: {
        appendChild: vi.fn(() => {
          // Simulate sandbox-go.html posting its ready handshake
          queueMicrotask(() => {
            messageHandler?.({
              source: fakeContentWindow,
              data: { sender: 'coding-pages-go', type: 'ready' },
            } as unknown as MessageEvent);
          });
        }),
      },
    });

    const sandbox = new GoSandbox();
    const statuses: Array<[string, string]> = [];
    const logs: Array<[string, string]> = [];
    let doneResult: { ok: boolean; durationMs: number } | null = null;

    await sandbox.run(1, 'package main\nfunc main() {}', {
      onStatus: (s, m) => statuses.push([s, m]),
      onLog: (l, t) => logs.push([l, t]),
      onDone: (res) => {
        doneResult = res;
      },
    });

    expect(attrs.sandbox).toBe('allow-scripts');
    expect(fakeIframe.src).toContain('sandbox-go.html');
    expect(connectedPort).toBe(port2);
    expect(sandbox.isReady).toBe(true);
    expect(logs).toContainEqual(['log', 'Go Wasm ready: 42']);
    expect(doneResult).toEqual({ ok: true, durationMs: 12 });

    sandbox.destroy();
    expect(port1.close).toHaveBeenCalledTimes(1);
    expect(fakeIframe.remove).toHaveBeenCalledTimes(1);
    expect(sandbox.isReady).toBe(false);
  });
});
