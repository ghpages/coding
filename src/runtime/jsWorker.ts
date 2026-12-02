/// <reference lib="webworker" />
import type { ConsoleLevel } from '../types';
import { formatArgs, formatTable, formatValue, transpileTypeScript } from './jsFormat';

export interface JsWorkerRequest {
  type: 'run';
  runId: number;
  language: 'javascript' | 'typescript';
  code: string;
}

export type WorkerResponse =
  | { type: 'status'; status: 'loading' | 'ready'; message: string }
  | { type: 'log'; runId: number; level: ConsoleLevel; text: string }
  | { type: 'clear'; runId: number }
  | { type: 'done'; runId: number; durationMs: number; ok: boolean };

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
  ...args: string[]
) => (...fnArgs: unknown[]) => Promise<unknown>;

self.onmessage = async (event: MessageEvent<JsWorkerRequest>) => {
  const msg = event.data;
  if (msg.type !== 'run') return;

  const { runId, language, code } = msg;
  const start = performance.now();
  const timers = new Map<string, number>();

  const emit = (level: ConsoleLevel, text: string) => {
    const payload: WorkerResponse = { type: 'log', runId, level, text };
    self.postMessage(payload);
  };

  const sandboxConsole = {
    log: (...args: unknown[]) => emit('log', formatArgs(args)),
    info: (...args: unknown[]) => emit('info', formatArgs(args)),
    warn: (...args: unknown[]) => emit('warn', formatArgs(args)),
    error: (...args: unknown[]) => emit('error', formatArgs(args)),
    debug: (...args: unknown[]) => emit('log', formatArgs(args)),
    dir: (obj: unknown) => emit('log', formatValue(obj)),
    table: (data: unknown) => emit('log', formatTable(data)),
    clear: () => {
      const payload: WorkerResponse = { type: 'clear', runId };
      self.postMessage(payload);
    },
    assert: (condition: unknown, ...args: unknown[]) => {
      if (!condition) {
        emit('error', `Assertion failed${args.length ? `: ${formatArgs(args)}` : ''}`);
      }
    },
    time: (label = 'default') => {
      timers.set(label, performance.now());
    },
    timeEnd: (label = 'default') => {
      const started = timers.get(label);
      if (started !== undefined) {
        timers.delete(label);
        emit('info', `${label}: ${(performance.now() - started).toFixed(2)} ms`);
      } else {
        emit('warn', `Timer '${label}' does not exist`);
      }
    },
  };

  try {
    const executableCode = language === 'typescript' ? transpileTypeScript(code) : code;
    const fn = new AsyncFunction('console', `"use strict";\n${executableCode}`);
    const returnVal = await fn(sandboxConsole);
    if (returnVal !== undefined) {
      emit('result', `← ${formatValue(returnVal)}`);
    }

    const done: WorkerResponse = {
      type: 'done',
      runId,
      durationMs: Math.round(performance.now() - start),
      ok: true,
    };
    self.postMessage(done);
  } catch (err) {
    const formatted = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    emit('error', formatted);
    const done: WorkerResponse = {
      type: 'done',
      runId,
      durationMs: Math.round(performance.now() - start),
      ok: false,
    };
    self.postMessage(done);
  }
};
