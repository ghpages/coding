import { afterEach, describe, expect, it, vi } from 'vitest';
import { DartSandbox } from './dartSandbox';

describe('DartSandbox compile & error handling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports Dart compiler diagnostics when DDC returns non-200', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => "main.dart:1:23: Error: A value of type 'String' can't be assigned to 'int'.",
      }),
    );

    const sandbox = new DartSandbox();
    const logs: Array<{ level: string; text: string }> = [];
    let doneResult: { ok: boolean; durationMs: number } | null = null;

    await sandbox.run(1, 'void main() { int x = "bad"; }', {
      onStatus: () => undefined,
      onLog: (level, text) => logs.push({ level, text }),
      onDone: (res) => {
        doneResult = res;
      },
    });

    expect(doneResult).not.toBeNull();
    expect(doneResult!.ok).toBe(false);
    expect(logs.some((l) => l.level === 'error' && l.text.includes('main.dart:1:23'))).toBe(true);
    sandbox.destroy();
  });

  it('reports an error when DDC returns empty result payload', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ error: { message: 'Compilation produced no JS' } }),
      }),
    );

    const sandbox = new DartSandbox();
    const logs: Array<{ level: string; text: string }> = [];
    let doneOk: boolean | null = null;

    await sandbox.run(2, 'void main() {}', {
      onStatus: () => undefined,
      onLog: (level, text) => logs.push({ level, text }),
      onDone: (res) => {
        doneOk = res.ok;
      },
    });

    expect(doneOk).toBe(false);
    expect(logs.some((l) => l.level === 'error' && l.text.includes('Compilation produced no JS'))).toBe(
      true,
    );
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
    const runPromise = sandbox.run(3, 'void main() {}', {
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
