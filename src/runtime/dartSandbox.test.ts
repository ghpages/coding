import { afterEach, describe, expect, it, vi } from 'vitest';
import { DartSandbox } from './dartSandbox';

describe('DartSandbox (Compiler Explorer Dart 3.9 + Judge0 CE failover)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('executes Dart 3 code via Compiler Explorer and streams stdout lines', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          code: 0,
          didExecute: true,
          timedOut: false,
          stdout: [{ text: 'Hello from Dart 3!' }, { text: 'Squares: [1, 4, 9]' }],
          stderr: [],
          buildResult: { code: 0, stderr: [] },
        }),
      }),
    );

    const sandbox = new DartSandbox();
    const logs: Array<{ level: string; text: string }> = [];
    let doneResult: { ok: boolean; durationMs: number } | null = null;

    await sandbox.run(1, 'void main() { print("Hello from Dart 3!"); }', {
      onStatus: () => undefined,
      onLog: (level, text) => logs.push({ level, text }),
      onDone: (res) => {
        doneResult = res;
      },
    });

    expect(doneResult).not.toBeNull();
    expect(doneResult!.ok).toBe(true);
    expect(logs.filter((l) => l.level === 'log').map((l) => l.text)).toEqual([
      'Hello from Dart 3!',
      'Squares: [1, 4, 9]',
    ]);
    sandbox.destroy();
  });

  it('reports Dart compiler diagnostics when buildResult fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          code: -1,
          didExecute: false,
          buildResult: {
            code: 254,
            stderr: [
              { text: "example.dart:1:23: Error: A value of type 'String' can't be assigned to 'int'." },
            ],
          },
          stderr: [{ text: 'Build failed' }],
          stdout: [],
        }),
      }),
    );

    const sandbox = new DartSandbox();
    const logs: Array<{ level: string; text: string }> = [];
    let doneResult: { ok: boolean; durationMs: number } | null = null;

    await sandbox.run(2, 'void main() { int x = "bad"; }', {
      onStatus: () => undefined,
      onLog: (level, text) => logs.push({ level, text }),
      onDone: (res) => {
        doneResult = res;
      },
    });

    expect(doneResult).not.toBeNull();
    expect(doneResult!.ok).toBe(false);
    expect(logs.some((l) => l.level === 'error' && l.text.includes('example.dart:1:23'))).toBe(true);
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
          stdout: 'Fallback Dart OK\n',
          stderr: null,
          compile_output: null,
          status: { id: 3, description: 'Accepted' },
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const sandbox = new DartSandbox();
    const logs: Array<{ level: string; text: string }> = [];
    let doneOk: boolean | null = null;

    await sandbox.run(3, 'void main() { print("Fallback Dart OK"); }', {
      onStatus: () => undefined,
      onLog: (level, text) => logs.push({ level, text }),
      onDone: (res) => {
        doneOk = res.ok;
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(doneOk).toBe(true);
    expect(logs.some((l) => l.level === 'log' && l.text === 'Fallback Dart OK')).toBe(true);
    sandbox.destroy();
  });

  it('ignores errors gracefully when aborted via stop()', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            });
          }),
      ),
    );

    const sandbox = new DartSandbox();
    const errors: string[] = [];
    const runPromise = sandbox.run(4, 'void main() {}', {
      onStatus: () => undefined,
      onLog: (level, text) => {
        if (level === 'error') errors.push(text);
      },
      onDone: () => undefined,
    });

    sandbox.stop();
    await runPromise;

    expect(errors).toEqual([]);
    sandbox.destroy();
  });
});
