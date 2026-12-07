import { afterEach, describe, expect, it, vi } from 'vitest';
import { SwiftSandbox } from './swiftSandbox';

describe('SwiftSandbox (Compiler Explorer Swift 6.4 + Judge0 CE failover)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('executes Swift 6 code via Compiler Explorer and streams stdout lines', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          code: 0,
          didExecute: true,
          timedOut: false,
          stdout: [{ text: 'Hello from Swift 6!' }, { text: 'Squares: [1, 4, 9]' }],
          stderr: [],
          buildResult: { code: 0, stderr: [] },
        }),
      }),
    );

    const sandbox = new SwiftSandbox();
    const logs: Array<{ level: string; text: string }> = [];
    let doneResult: { ok: boolean; durationMs: number } | null = null;

    await sandbox.run(1, 'print("Hello from Swift 6!")', {
      onStatus: () => undefined,
      onLog: (level, text) => logs.push({ level, text }),
      onDone: (res) => {
        doneResult = res;
      },
    });

    expect(doneResult).not.toBeNull();
    expect(doneResult!.ok).toBe(true);
    expect(logs.filter((l) => l.level === 'log').map((l) => l.text)).toEqual([
      'Hello from Swift 6!',
      'Squares: [1, 4, 9]',
    ]);
    sandbox.destroy();
  });

  it('reports Swift compiler diagnostics when buildResult fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          code: -1,
          didExecute: false,
          buildResult: {
            code: 1,
            stderr: [
              { text: "example.swift:1:14: error: cannot convert value of type 'String' to specified type 'Int'" },
            ],
          },
          stderr: [],
          stdout: [],
        }),
      }),
    );

    const sandbox = new SwiftSandbox();
    const logs: Array<{ level: string; text: string }> = [];
    let doneResult: { ok: boolean; durationMs: number } | null = null;

    await sandbox.run(2, 'let x: Int = "bad"', {
      onStatus: () => undefined,
      onLog: (level, text) => logs.push({ level, text }),
      onDone: (res) => {
        doneResult = res;
      },
    });

    expect(doneResult).not.toBeNull();
    expect(doneResult!.ok).toBe(false);
    expect(logs.some((l) => l.level === 'error' && l.text.includes('example.swift:1:14'))).toBe(true);
    sandbox.destroy();
  });

  it('automatically falls back to Judge0 CE when Compiler Explorer is unavailable', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        text: async () => 'Service Unavailable',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          stdout: 'Fallback Swift OK\n',
          stderr: null,
          compile_output: null,
          status: { id: 3, description: 'Accepted' },
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const sandbox = new SwiftSandbox();
    const logs: Array<{ level: string; text: string }> = [];
    let doneOk: boolean | null = null;

    await sandbox.run(3, 'print("Fallback Swift OK")', {
      onStatus: () => undefined,
      onLog: (level, text) => logs.push({ level, text }),
      onDone: (res) => {
        doneOk = res.ok;
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(doneOk).toBe(true);
    expect(logs.some((l) => l.level === 'log' && l.text === 'Fallback Swift OK')).toBe(true);
    sandbox.destroy();
  });

  it('suppresses completion callbacks when stopped mid-flight', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
          }),
      ),
    );

    const sandbox = new SwiftSandbox();
    let doneCalled = false;

    const runPromise = sandbox.run(4, 'print("slow")', {
      onStatus: () => undefined,
      onLog: () => undefined,
      onDone: () => {
        doneCalled = true;
      },
    });
    sandbox.stop();
    await runPromise;

    expect(doneCalled).toBe(false);
    sandbox.destroy();
  });
});
