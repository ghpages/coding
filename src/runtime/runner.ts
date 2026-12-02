import type { ConsoleLevel, Language, RuntimeState } from '@/types';
import { DartSandbox } from './dartSandbox';
import type { JsWorkerRequest, WorkerResponse } from './jsWorker';
import { runKotlinCode } from './kotlinRunner';
import type { PyWorkerRequest } from './pyWorker';

export interface RunCallbacks {
  onLog: (level: ConsoleLevel, text: string) => void;
  onClear: () => void;
  onRuntimeState: (state: RuntimeState, detail?: string) => void;
  onComplete: (result: { ok: boolean; durationMs: number; aborted?: boolean }) => void;
}

type ActiveKind = 'js' | 'py' | 'dart' | 'kotlin';

export class RuntimeRunner {
  private jsWorker: Worker | null = null;
  private pyWorker: Worker | null = null;
  private dartSandbox: DartSandbox | null = null;
  private pyReady = false;
  private runSeq = 0;
  private activeRun: {
    runId: number;
    kind: ActiveKind;
    abortController?: AbortController;
    callbacks: RunCallbacks;
  } | null = null;

  private getJsWorker(): Worker {
    if (!this.jsWorker) {
      this.jsWorker = new Worker(new URL('./jsWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.jsWorker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        this.handleWorkerMessage('js', event.data);
      };
      this.jsWorker.onerror = (err) => {
        if (this.activeRun?.kind === 'js') {
          this.activeRun.callbacks.onLog('error', err.message || 'Worker runtime error');
          this.finishActiveRun({ ok: false, durationMs: 0 });
        }
      };
    }
    return this.jsWorker;
  }

  private getPyWorker(): Worker {
    if (!this.pyWorker) {
      this.pyWorker = new Worker(new URL('./pyWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.pyWorker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        this.handleWorkerMessage('py', event.data);
      };
      this.pyWorker.onerror = (err) => {
        this.pyReady = false;
        if (this.activeRun?.kind === 'py') {
          this.activeRun.callbacks.onLog('error', err.message || 'Pyodide worker error');
          this.finishActiveRun({ ok: false, durationMs: 0 });
        }
      };
    }
    return this.pyWorker;
  }

  private getDartSandbox(): DartSandbox {
    if (!this.dartSandbox) {
      this.dartSandbox = new DartSandbox();
    }
    return this.dartSandbox;
  }

  private handleWorkerMessage(kind: 'js' | 'py', msg: WorkerResponse): void {
    if (msg.type === 'status') {
      if (kind === 'py') {
        this.pyReady = msg.status === 'ready';
      }
      if (this.activeRun?.kind === kind) {
        this.activeRun.callbacks.onRuntimeState(
          msg.status === 'loading' ? 'loading' : 'running',
          msg.message,
        );
        if (msg.status === 'loading') {
          this.activeRun.callbacks.onLog('system', msg.message);
        }
      }
      return;
    }

    if (!this.activeRun || this.activeRun.runId !== msg.runId) {
      return;
    }

    if (msg.type === 'clear') {
      this.activeRun.callbacks.onClear();
      return;
    }

    if (msg.type === 'log') {
      this.activeRun.callbacks.onLog(msg.level, msg.text);
      return;
    }

    if (msg.type === 'done') {
      this.finishActiveRun({ ok: msg.ok, durationMs: msg.durationMs });
    }
  }

  private finishActiveRun(result: { ok: boolean; durationMs: number; aborted?: boolean }): void {
    const active = this.activeRun;
    if (!active) return;
    this.activeRun = null;
    active.callbacks.onRuntimeState(result.ok ? 'ready' : 'error');
    active.callbacks.onComplete(result);
  }

  run(language: Language, code: string, callbacks: RunCallbacks): void {
    if (this.activeRun) {
      this.stop();
    }

    const runId = ++this.runSeq;

    if (language === 'javascript' || language === 'typescript') {
      this.activeRun = { runId, kind: 'js', callbacks };
      callbacks.onRuntimeState(
        'running',
        language === 'typescript' ? 'Transpiling & running TS...' : 'Running JS...',
      );
      const worker = this.getJsWorker();
      const payload: JsWorkerRequest = {
        type: 'run',
        runId,
        language,
        code,
      };
      worker.postMessage(payload);
      return;
    }

    if (language === 'python') {
      this.activeRun = { runId, kind: 'py', callbacks };
      callbacks.onRuntimeState(
        this.pyReady ? 'running' : 'loading',
        this.pyReady ? 'Running Python...' : 'Loading Python (Pyodide)...',
      );
      const worker = this.getPyWorker();
      const payload: PyWorkerRequest = { type: 'run', runId, code };
      worker.postMessage(payload);
      return;
    }

    if (language === 'dart') {
      this.activeRun = { runId, kind: 'dart', callbacks };
      void this.getDartSandbox().run(runId, code, {
        onStatus: (status, message) => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onRuntimeState(status, message);
        },
        onLog: (level, text) => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onLog(level, text);
        },
        onDone: ({ ok, durationMs }) => {
          if (this.activeRun?.runId !== runId) return;
          this.finishActiveRun({ ok, durationMs });
        },
      });
      return;
    }

    // Kotlin via official JetBrains Kotlin Compiler Server API
    const abortController = new AbortController();
    this.activeRun = { runId, kind: 'kotlin', abortController, callbacks };
    callbacks.onRuntimeState('loading', 'Compiling & running Kotlin...');
    callbacks.onLog('system', 'Compiling via JetBrains Kotlin API...');

    runKotlinCode(code, abortController.signal)
      .then((res) => {
        if (this.activeRun?.runId !== runId) return;
        for (const entry of res.entries) {
          callbacks.onLog(entry.level, entry.text);
        }
        this.finishActiveRun({ ok: res.ok, durationMs: res.durationMs });
      })
      .catch((err) => {
        if (this.activeRun?.runId !== runId) return;
        if (abortController.signal.aborted) return;
        const message = err instanceof Error ? err.message : String(err);
        callbacks.onLog('error', message);
        this.finishActiveRun({ ok: false, durationMs: 0 });
      });
  }

  stop(): void {
    const active = this.activeRun;
    if (!active) return;

    if (active.kind === 'js' && this.jsWorker) {
      this.jsWorker.terminate();
      this.jsWorker = null;
    } else if (active.kind === 'py' && this.pyWorker) {
      this.pyWorker.terminate();
      this.pyWorker = null;
      this.pyReady = false;
    } else if (active.kind === 'dart' && this.dartSandbox) {
      this.dartSandbox.stop();
    } else if (active.kind === 'kotlin' && active.abortController) {
      active.abortController.abort();
    }

    active.callbacks.onLog('system', 'Execution terminated by user.');
    this.activeRun = null;
    active.callbacks.onRuntimeState('idle', 'Stopped');
    active.callbacks.onComplete({ ok: false, durationMs: 0, aborted: true });
  }

  destroy(): void {
    this.activeRun?.abortController?.abort();
    this.activeRun = null;
    if (this.jsWorker) {
      this.jsWorker.terminate();
      this.jsWorker = null;
    }
    if (this.pyWorker) {
      this.pyWorker.terminate();
      this.pyWorker = null;
      this.pyReady = false;
    }
    if (this.dartSandbox) {
      this.dartSandbox.destroy();
      this.dartSandbox = null;
    }
  }
}
