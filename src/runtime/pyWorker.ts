/// <reference lib="webworker" />
import type { WorkerResponse } from './jsWorker';

export interface PyWorkerRequest {
  type: 'run' | 'preload';
  runId?: number;
  code?: string;
}

interface PyodideInstance {
  runPythonAsync: (code: string, options?: { globals?: unknown }) => Promise<unknown>;
  loadPackagesFromImports: (code: string) => Promise<void>;
  setStdout: (options: { batched: (text: string) => void }) => void;
  setStderr: (options: { batched: (text: string) => void }) => void;
  globals: {
    get: (name: string) => unknown;
  };
  toPy: (obj: Record<string, unknown>) => { destroy?: () => void };
}

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.29.5/full/';
const PYODIDE_MODULE_URL = `${PYODIDE_INDEX_URL}pyodide.mjs`;

let pyodidePromise: Promise<PyodideInstance> | null = null;
let currentRunId = 0;

function post(msg: WorkerResponse): void {
  self.postMessage(msg);
}

async function ensurePyodide(): Promise<PyodideInstance> {
  if (pyodidePromise) return pyodidePromise;

  pyodidePromise = (async () => {
    post({
      type: 'status',
      status: 'loading',
      message: 'Loading Python runtime (Pyodide Wasm)...',
    });

    const mod = (await import(/* @vite-ignore */ PYODIDE_MODULE_URL)) as {
      loadPyodide: (config: { indexURL: string }) => Promise<PyodideInstance>;
    };

    const pyodide = await mod.loadPyodide({ indexURL: PYODIDE_INDEX_URL });

    pyodide.setStdout({
      batched: (text: string) => {
        post({ type: 'log', runId: currentRunId, level: 'log', text });
      },
    });
    pyodide.setStderr({
      batched: (text: string) => {
        post({ type: 'log', runId: currentRunId, level: 'error', text });
      },
    });

    post({
      type: 'status',
      status: 'ready',
      message: 'Pyodide ready',
    });

    return pyodide;
  })();

  pyodidePromise.catch(() => {
    pyodidePromise = null;
  });

  return pyodidePromise;
}

self.onmessage = async (event: MessageEvent<PyWorkerRequest>) => {
  const msg = event.data;

  if (msg.type === 'preload') {
    try {
      await ensurePyodide();
    } catch {
      // Errors will surface on actual run
    }
    return;
  }

  if (msg.type !== 'run' || msg.runId === undefined || msg.code === undefined) return;

  const runId = msg.runId;
  currentRunId = runId;
  const start = performance.now();

  try {
    const pyodide = await ensurePyodide();

    try {
      await pyodide.loadPackagesFromImports(msg.code);
    } catch {
      // Let Python's normal ImportError surface if an unknown package was imported
    }

    const ns = pyodide.toPy({ __name__: '__main__' });
    try {
      const result = await pyodide.runPythonAsync(msg.code, { globals: ns });
      if (result !== undefined && result !== null) {
        const text = typeof result === 'object' && 'toString' in result
          ? String(result)
          : String(result);
        if (text && text !== 'undefined') {
          post({ type: 'log', runId, level: 'result', text: `← ${text}` });
        }
      }
    } finally {
      ns.destroy?.();
    }

    post({
      type: 'done',
      runId,
      durationMs: Math.round(performance.now() - start),
      ok: true,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    post({ type: 'log', runId, level: 'error', text: message });
    post({
      type: 'done',
      runId,
      durationMs: Math.round(performance.now() - start),
      ok: false,
    });
  }
};
