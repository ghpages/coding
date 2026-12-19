import type { ConsoleLevel } from '@/types';

const JUDGE0_SUBMISSIONS_URL = 'https://ce.judge0.com/submissions?base64_encoded=false&wait=true';

export interface ExternalCompilerConfig {
  label: string;
  versionLabel: string;
  godboltCompilerId: string;
  godboltUserArguments?: string;
  judge0LanguageId: number;
}

export const GO_COMPILER_CONFIG: ExternalCompilerConfig = {
  label: 'Go',
  versionLabel: 'Go 1.26',
  godboltCompilerId: 'gl1260',
  judge0LanguageId: 107,
};

export const RUST_COMPILER_CONFIG: ExternalCompilerConfig = {
  label: 'Rust',
  versionLabel: 'Rust 1.99',
  godboltCompilerId: 'r1990',
  judge0LanguageId: 108,
};

export const CPP_COMPILER_CONFIG: ExternalCompilerConfig = {
  label: 'C++',
  versionLabel: 'C++23 (GCC 15.3)',
  godboltCompilerId: 'g153',
  godboltUserArguments: '-std=c++23',
  judge0LanguageId: 105,
};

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

export interface ExternalCompilerCallbacks {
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
  config: ExternalCompilerConfig,
  code: string,
  signal: AbortSignal,
): Promise<{
  ok: boolean;
  logs: Array<{ level: ConsoleLevel; text: string }>;
}> {
  const url = `https://godbolt.org/api/compiler/${config.godboltCompilerId}/compile`;
  const options: Record<string, unknown> = {
    compilerOptions: { executorRequest: true },
    filters: { execute: true },
  };
  if (config.godboltUserArguments) {
    options.userArguments = config.godboltUserArguments;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      source: code,
      options,
    }),
    signal,
  });

  if (!res.ok) {
    throw new Error(`Compiler Explorer ${config.label} API returned HTTP ${res.status}`);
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
      logs.push({ level: 'error', text: `${config.label} compilation failed.` });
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
    logs.push({ level: 'error', text: `${config.label} execution timed out.` });
    return { ok: false, logs };
  }

  const ok = (data.code ?? 0) === 0;
  if (!ok && !runErr) {
    logs.push({ level: 'error', text: `Process exited with code ${data.code}` });
  }
  return { ok, logs };
}

async function runViaJudge0(
  config: ExternalCompilerConfig,
  code: string,
  signal: AbortSignal,
): Promise<{
  ok: boolean;
  logs: Array<{ level: ConsoleLevel; text: string }>;
}> {
  const res = await fetch(JUDGE0_SUBMISSIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      language_id: config.judge0LanguageId,
      source_code: code,
    }),
    signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => `HTTP ${res.status}`);
    throw new Error(errText.trim() || `Judge0 ${config.label} API returned HTTP ${res.status}`);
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
      text: errDetail || data.status?.description || `${config.label} execution failed.`,
    });
  } else if (data.stderr && data.stderr.trim().length > 0) {
    logs.push({ level: 'error', text: data.stderr.trim() });
  }

  return { ok, logs };
}

/**
 * Compiles and executes compiled languages (Go, Rust, C++) via Compiler Explorer (godbolt.org)
 * with automatic failover to Judge0 CE if the primary endpoint is unreachable.
 */
export class ExternalCompilerSandbox {
  private readonly config: ExternalCompilerConfig;
  private abortController: AbortController | null = null;
  private activeRunId: number | null = null;

  constructor(config: ExternalCompilerConfig) {
    this.config = config;
  }

  async run(
    runId: number,
    code: string,
    callbacks: ExternalCompilerCallbacks,
  ): Promise<void> {
    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;
    this.activeRunId = runId;

    const start = performance.now();

    try {
      callbacks.onStatus('loading', `Compiling & running ${this.config.label}...`);
      callbacks.onLog(
        'system',
        `Compiling ${this.config.versionLabel} via Compiler Explorer (godbolt.org)...`,
      );

      let result: { ok: boolean; logs: Array<{ level: ConsoleLevel; text: string }> };
      try {
        result = await runViaGodbolt(this.config, code, controller.signal);
      } catch (primaryErr) {
        if (controller.signal.aborted || this.activeRunId !== runId) return;
        callbacks.onStatus('loading', `Retrying via Judge0 CE ${this.config.label}...`);
        callbacks.onLog(
          'system',
          `Primary ${this.config.label} compiler unavailable (${primaryErr instanceof Error ? primaryErr.message : String(primaryErr)}); retrying via Judge0 CE...`,
        );
        result = await runViaJudge0(this.config, code, controller.signal);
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
