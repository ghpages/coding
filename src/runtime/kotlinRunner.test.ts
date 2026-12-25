import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseKotlinResponse, prepareKotlinSource, runKotlinCode } from './kotlinRunner';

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

  it('wraps bare Kotlin expressions/snippets in fun main() and remaps line numbers', async () => {
    const prepared = prepareKotlinSource('listOf(1,2,3)');
    expect(prepared.wrapped).toBe(true);
    expect(prepared.code).toContain('fun main() { val __res: Any? = run {');
    expect(prepared.code).toContain('\nlistOf(1,2,3)\n');
    expect(prepared.code).toContain('if (__res !== Unit) println(__res)');
    // Line 2 in wrapped file corresponds to user line 1
    expect(prepared.remapLine(2)).toBe(1);

    // Leading imports stay outside fun main(), and lines after the wrapper remap cleanly
    const withImport = prepareKotlinSource('import kotlin.math.sqrt\n\nsqrt(16.0)');
    expect(withImport.wrapped).toBe(true);
    expect(withImport.code.startsWith('import kotlin.math.sqrt\nfun main() {')).toBe(true);
    expect(withImport.remapLine(1)).toBe(1);
    expect(withImport.remapLine(4)).toBe(3);

    // Full programs with top-level fun main are left untouched
    const withMain = prepareKotlinSource('fun main(args: Array<String>) {\n  println("ok")\n}');
    expect(withMain.wrapped).toBe(false);
    expect(withMain.code).toBe('fun main(args: Array<String>) {\n  println("ok")\n}');

    // Commented or nested fun main must still trigger wrapping
    const commentedMain = prepareKotlinSource('// fun main()\nlistOf(1, 2, 3)');
    expect(commentedMain.wrapped).toBe(true);

    // End-to-end runKotlinCode remaps compiler error lines back to original line 1
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        errors: {
          'File.kt': [
            {
              interval: { start: { line: 1, ch: 0 } },
              message: "Unresolved reference 'nope'.",
              severity: 'ERROR',
            },
          ],
        },
        exception: null,
        text: '',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await runKotlinCode('nope()', new AbortController().signal);
    expect(res.ok).toBe(false);
    expect(res.entries).toEqual([
      { level: 'error', text: "File.kt:1:1 — Unresolved reference 'nope'." },
    ]);
    const sentBody = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body) as {
      files: Array<{ name: string; text: string }>;
    };
    expect(sentBody.files[0].text).toContain('fun main()');
    expect(sentBody.files[0].text).toContain('nope()');
  });
});
