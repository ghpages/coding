import type { ConsoleLevel } from '@/types';

const GODBOLT_SWIFT_URL = 'https://godbolt.org/api/compiler/swift643/compile';
const JUDGE0_SWIFT_URL = 'https://ce.judge0.com/submissions?base64_encoded=false&wait=true';
const JUDGE0_SWIFT_LANG_ID = 83;

interface GodboltLine {
  text?: string;
}

interface GodboltResponse {
  code?: number;
  didExecute?: boolean;
  timedOut?: boolean;
  stdout?: GodboltLine[];
  stderr?: GodboltLine[];
  buildResult?: {
    code?: number;
    timedOut?: boolean;
    stdout?: GodboltLine[];
    stderr?: GodboltLine[];
  };
}

interface Judge0Response {
  stdout?: string | null;
  stderr?: string | null;
  compile_output?: string | null;
  message?: string | null;
  status?: { id?: number; description?: string };
}

export interface SwiftSandboxCallbacks {
  onStatus: (status: 'loading' | 'running', message: string) => void;
  onLog: (level: ConsoleLevel, text: string) => void;
  onDone: (result: { ok: boolean; durationMs: number }) => void;
}

function joinLines(lines?: GodboltLine[]): string {
  if (!Array.isArray(lines) || lines.length === 0) return '';
  return lines
    .map((l) => (typeof l?.text === 'string' ? l.text : ''))
    .join('\n')
    .replace(/\n+$/, '');
}

async function runViaGodbolt(
  code: string,
  signal: AbortSignal,
): Promise<{
  ok: boolean;
  logs: Array<{ level: ConsoleLevel; text: string }>;
}> {
  const res = await fetch(GODBOLT_SWIFT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      source: code,
      options: {
        compilerOptions: { executorRequest: true },
        filters: { execute: true },
      },
    }),
    signal,
  });

  if (!res.ok) {
    throw new Error(`Compiler Explorer Swift API returned HTTP ${res.status}`);
  }

  const data = (await res.json()) as GodboltResponse;
  const logs: Array<{ level: ConsoleLevel; text: string }> = [];

  const buildErr = joinLines(data.buildResult?.stderr);
  const runOut = joinLines(data.stdout);
  const runErr = joinLines(data.stderr);

  if (data.didExecute === false || (data.buildResult?.code ?? 0) !== 0) {
    if (buildErr) {
      logs.push({ level: 'error', text: buildErr });
    } else if (runErr) {
      logs.push({ level: 'error', text: runErr });
    } else {
      logs.push({ level: 'error', text: 'Swift compilation failed.' });
    }
    return { ok: false, logs };
  }

  if (runOut) {
    for (const line of runOut.split('\n')) {
      logs.push({ level: 'log', text: line });
    }
  }
  if (runErr) {
    logs.push({ level: 'error', text: runErr });
  }
  if (data.timedOut) {
    logs.push({ level: 'error', text: 'Swift execution timed out.' });
    return { ok: false, logs };
  }

  const ok = (data.code ?? 0) === 0;
  if (!ok && !runErr) {
    logs.push({ level: 'error', text: `Process exited with code ${data.code}` });
  }
  return { ok, logs };
}

async function runViaJudge0(
  code: string,
  signal: AbortSignal,
): Promise<{
  ok: boolean;
  logs: Array<{ level: ConsoleLevel; text: string }>;
}> {
  const res = await fetch(JUDGE0_SWIFT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      language_id: JUDGE0_SWIFT_LANG_ID,
      source_code: code,
    }),
    signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => `HTTP ${res.status}`);
    throw new Error(errText.trim() || `Judge0 Swift API returned HTTP ${res.status}`);
  }

  const data = (await res.json()) as Judge0Response;
  const logs: Array<{ level: ConsoleLevel; text: string }> = [];
  const statusId = data.status?.id ?? 0;

  if (data.stdout) {
    const trimmed = data.stdout.replace(/\n+$/, '');
    if (trimmed) {
      for (const line of trimmed.split('\n')) {
        logs.push({ level: 'log', text: line });
      }
    }
  }

  const ok = statusId === 3;
  if (!ok) {
    const errDetail = [data.compile_output, data.stderr, data.message]
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .map((s) => s.trim())
      .join('\n');
    logs.push({
      level: 'error',
      text: errDetail || data.status?.description || 'Swift execution failed.',
    });
  } else if (data.stderr && data.stderr.trim().length > 0) {
    logs.push({ level: 'error', text: data.stderr.trim() });
  }

  return { ok, logs };
}

/**
 * Compiles and executes Swift 6 code via Compiler Explorer (godbolt.org, swiftc 6.4.3)
 * with automatic failover to Judge0 CE if the primary endpoint is unreachable.
 */
export class SwiftSandbox {
  private abortController: AbortController | null = null;
  private activeRunId: number | null = null;

  async run(runId: number, code: string, callbacks: SwiftSandboxCallbacks): Promise<void> {
    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;
    this.activeRunId = runId;

    const start = performance.now();

    try {
      callbacks.onStatus('loading', 'Compiling & running Swift 6...');
      callbacks.onLog('system', 'Compiling Swift 6.4 via Compiler Explorer (godbolt.org)...');

      let result: { ok: boolean; logs: Array<{ level: ConsoleLevel; text: string }> };
      try {
        result = await runViaGodbolt(code, controller.signal);
      } catch (primaryErr) {
        if (controller.signal.aborted || this.activeRunId !== runId) return;
        callbacks.onStatus('loading', 'Retrying via Judge0 CE Swift...');
        callbacks.onLog(
          'system',
          `Primary Swift compiler unavailable (${primaryErr instanceof Error ? primaryErr.message : String(primaryErr)}); retrying via Judge0 CE...`,
        );
        result = await runViaJudge0(code, controller.signal);
      }

      if (controller.signal.aborted || this.activeRunId !== runId) return;

      for (const entry of result.logs) {
        callbacks.onLog(entry.level, entry.text);
      }
      this.activeRunId = null;
      callbacks.onDone({
        ok: result.ok,
        durationMs: Math.round(performance.now() - start),
      });
    } catch (err) {
      if (controller.signal.aborted || this.activeRunId !== runId) return;
      const msg = err instanceof Error ? err.message : String(err);
      callbacks.onLog('error', msg);
      this.activeRunId = null;
      callbacks.onDone({ ok: false, durationMs: Math.round(performance.now() - start) });
    }
  }

  stop(): void {
    this.abortController?.abort();
    this.abortController = null;
    this.activeRunId = null;
  }

  destroy(): void {
    this.stop();
  }
}
