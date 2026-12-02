import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseKotlinResponse, runKotlinCode } from './kotlinRunner';

describe('Kotlin compiler response parser & runner', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses stdout stream and decodes HTML entities', () => {
    const parsed = parseKotlinResponse({
      errors: { 'File.kt': [] },
      exception: null,
      text: '<outStream>List&lt;Int&gt; = [1, 4, 9]\n</outStream>',
    });

    expect(parsed.ok).toBe(true);
    expect(parsed.entries).toEqual([
      { level: 'log', text: 'List<Int> = [1, 4, 9]' },
    ]);
  });

  it('formats compiler errors and warnings with 1-based line and column numbers', () => {
    const parsed = parseKotlinResponse({
      errors: {
        'File.kt': [
          {
            interval: { start: { line: 0, ch: 17 } },
            message: 'Variable is unused.',
            severity: 'WARNING',
          },
          {
            interval: { start: { line: 0, ch: 24 } },
            message: "Initializer type mismatch: expected 'Int', actual 'String'.",
            severity: 'ERROR',
          },
        ],
      },
      exception: null,
      text: '',
    });

    expect(parsed.ok).toBe(false);
    expect(parsed.entries).toEqual([
      { level: 'warn', text: 'File.kt:1:18 — Variable is unused.' },
      {
        level: 'error',
        text: "File.kt:1:25 — Initializer type mismatch: expected 'Int', actual 'String'.",
      },
    ]);
  });

  it('formats runtime exceptions and filters internal reflection frames', () => {
    const parsed = parseKotlinResponse({
      errors: { 'File.kt': [] },
      exception: {
        fullName: 'java.lang.IllegalStateException',
        message: 'boom',
        stackTrace: [
          { className: 'FileKt', methodName: 'main', fileName: 'File.kt', lineNumber: 4 },
          { className: 'jdk.internal.reflect.NativeMethodAccessorImpl', methodName: 'invoke0', fileName: null, lineNumber: -2 },
        ],
      },
      text: '<outStream>before crash\n</outStream>',
    });

    expect(parsed.ok).toBe(false);
    expect(parsed.entries).toEqual([
      { level: 'log', text: 'before crash' },
      {
        level: 'error',
        text: 'java.lang.IllegalStateException: boom\n    at FileKt.main(File.kt:4)',
      },
    ]);
  });

  it('executes Kotlin via JetBrains API and returns parsed output', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        errors: { 'File.kt': [] },
        exception: null,
        text: '<outStream>Hello Kotlin!\n</outStream>',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    const res = await runKotlinCode('fun main() { println("Hello Kotlin!") }', controller.signal);

    expect(res.ok).toBe(true);
    expect(res.entries).toEqual([{ level: 'log', text: 'Hello Kotlin!' }]);
    expect(res.durationMs).toBeGreaterThanOrEqual(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws a clear error when JetBrains API responds with non-200', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: async () => 'Service Unavailable',
      }),
    );

    const controller = new AbortController();
    await expect(runKotlinCode('fun main() {}', controller.signal)).rejects.toThrow(
      'Kotlin compiler API returned HTTP 503: Service Unavailable',
    );
  });
});
