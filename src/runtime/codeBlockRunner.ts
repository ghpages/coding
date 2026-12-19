import type { RunCallbacks, RuntimeRunner } from '@/runtime/runner';
import type { RunnableCodeLanguage } from '@/lib/syntaxHighlight';

let sharedRunner: RuntimeRunner | null = null;
let sharedRunnerPromise: Promise<RuntimeRunner> | null = null;
let activeTicket = 0;
let activeAbortCallback: (() => void) | null = null;

function ensureSharedCodeBlockRunner(): Promise<RuntimeRunner> {
  if (sharedRunner) return Promise.resolve(sharedRunner);
  if (!sharedRunnerPromise) {
    sharedRunnerPromise = import('@/runtime/runner').then(({ RuntimeRunner: RunnerCls }) => {
      sharedRunner = new RunnerCls();
      return sharedRunner;
    });
  }
  return sharedRunnerPromise;
}

export interface CodeBlockRunHandle {
  stop: () => void;
}

/**
 * Executes a single runnable Markdown code block inside the shared lazy-loaded
 * RuntimeRunner sandbox (JS/TS/Python locally; Kotlin/Dart/Swift via external API
 * after caller-side privacy confirmation).
 */
export function runMarkdownCodeBlock(
  language: RunnableCodeLanguage,
  code: string,
  callbacks: RunCallbacks,
): CodeBlockRunHandle {
  // If another Markdown code block is still running, mark it aborted cleanly before starting this one
  const prevAbort = activeAbortCallback;
  activeAbortCallback = null;
  prevAbort?.();

  const ticket = ++activeTicket;
  let finished = false;

  const notifyAborted = () => {
    if (finished) return;
    finished = true;
    if (activeTicket === ticket) {
      activeAbortCallback = null;
    }
    callbacks.onRuntimeState('idle');
    callbacks.onComplete({ ok: false, durationMs: 0, aborted: true });
  };
  activeAbortCallback = notifyAborted;

  void ensureSharedCodeBlockRunner()
    .then((runner) => {
      if (finished || activeTicket !== ticket) return;
      runner.run(language, code, {
        onLog: (level, text) => {
          if (finished || activeTicket !== ticket) return;
          callbacks.onLog(level, text);
        },
        onClear: () => {
          if (finished || activeTicket !== ticket) return;
          callbacks.onClear();
        },
        onRuntimeState: (state, detail) => {
          if (finished || activeTicket !== ticket) return;
          callbacks.onRuntimeState(state, detail);
        },
        onComplete: (result) => {
          if (finished || activeTicket !== ticket) return;
          finished = true;
          if (activeTicket === ticket) {
            activeAbortCallback = null;
          }
          callbacks.onComplete(result);
        },
      });
    })
    .catch((err) => {
      if (finished || activeTicket !== ticket) return;
      finished = true;
      if (activeTicket === ticket) {
        activeAbortCallback = null;
      }
      const msg = err instanceof Error ? err.message : String(err);
      callbacks.onLog('error', `Failed to load runtime: ${msg}`);
      callbacks.onRuntimeState('error');
      callbacks.onComplete({ ok: false, durationMs: 0 });
    });

  return {
    stop: () => {
      if (finished) return;
      if (activeTicket === ticket) {
        sharedRunner?.stop();
      }
      notifyAborted();
    },
  };
}
