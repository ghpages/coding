import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CPP_COMPILER_CONFIG,
  ExternalCompilerSandbox,
  GO_COMPILER_CONFIG,
  RUST_COMPILER_CONFIG,
} from './externalCompilerSandbox';

describe('ExternalCompilerSandbox (Go, Rust, C++)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('compiles and runs Go via Compiler Explorer (godbolt.org)', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 0,
          didExecute: true,
          stdout: [{ text: 'Hello Go 42' }],
          stderr: [],
          buildResult: { code: 0, stderr: [] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const sandbox = new ExternalCompilerSandbox(GO_COMPILER_CONFIG);
    const logs: Array<{ level: string; text: string }> = [];
    let done: { ok: boolean; durationMs: number } | null = null;

    await sandbox.run(1, 'package main\nfunc main() {}', {
      onStatus: () => {},
      onLog: (level, text) => logs.push({ level, text }),
      onDone: (res) => {
        done = res;
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/compiler/gl1260/compile');
    expect(done).toMatchObject({ ok: true });
    expect(logs).toContainEqual({ level: 'log', text: 'Hello Go 42' });
  });

  it('passes -std=c++23 to GCC 15.3 for C++ and surfaces compile errors cleanly', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 1,
          didExecute: false,
          stdout: [],
          stderr: [],
          buildResult: {
            code: 1,
            stderr: [{ text: '<source>:2:12: error: expected ; before } token' }],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const sandbox = new ExternalCompilerSandbox(CPP_COMPILER_CONFIG);
    const logs: Array<{ level: string; text: string }> = [];
    let done: { ok: boolean; durationMs: number } | null = null;

    await sandbox.run(1, 'int main() { return 0 }', {
      onStatus: () => {},
      onLog: (level, text) => logs.push({ level, text }),
      onDone: (res) => {
        done = res;
      },
    });

    const reqBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(reqBody.options.userArguments).toBe('-std=c++23');
    expect(done).toMatchObject({ ok: false });
    expect(logs.some((l) => l.level === 'error' && l.text.includes('expected ;'))).toBe(true);
  });

  it('automatically fails over to Judge0 CE when Godbolt is unreachable for Rust', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            stdout: 'Hello Rust Fallback\n',
            stderr: null,
            compile_output: null,
            status: { id: 3, description: 'Accepted' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const sandbox = new ExternalCompilerSandbox(RUST_COMPILER_CONFIG);
    const logs: Array<{ level: string; text: string }> = [];
    let done: { ok: boolean; durationMs: number } | null = null;

    await sandbox.run(1, 'fn main() { println!("Hello Rust Fallback"); }', {
      onStatus: () => {},
      onLog: (level, text) => logs.push({ level, text }),
      onDone: (res) => {
        done = res;
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('ce.judge0.com/submissions');
    const j0Body = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(j0Body.language_id).toBe(108);
    expect(done).toMatchObject({ ok: true });
    expect(logs).toContainEqual({ level: 'log', text: 'Hello Rust Fallback' });
  });

  it('aborts cleanly without firing onDone when stop() is called mid-flight', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );

    const sandbox = new ExternalCompilerSandbox(GO_COMPILER_CONFIG);
    const onDone = vi.fn();
    const runPromise = sandbox.run(1, 'package main\nfunc main() {}', {
      onStatus: () => {},
      onLog: () => {},
      onDone,
    });
    sandbox.stop();
    await runPromise;

    expect(onDone).not.toHaveBeenCalled();
  });
});
