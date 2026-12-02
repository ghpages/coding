import type { ConsoleLevel } from '@/types';

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.29.5/full/';
const PYODIDE_MODULE_URL = `${PYODIDE_INDEX_URL}pyodide.mjs`;
const PY_EXEC_TIMEOUT_MS = 60_000;

export interface PySandboxCallbacks {
  onStatus: (status: 'loading' | 'running', message: string) => void;
  onLog: (level: ConsoleLevel, text: string) => void;
  onDone: (result: { ok: boolean; durationMs: number }) => void;
}

const PY_SANDBOX_SRCDOC = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://cdn.jsdelivr.net blob:; connect-src https://cdn.jsdelivr.net; worker-src blob:; object-src 'none';"
  />
  <script type="module">
    let port = null;
    let pyodidePromise = null;
    let currentRunId = 0;

    function post(msg) {
      if (port) port.postMessage(msg);
    }

    async function ensurePyodide() {
      if (pyodidePromise) return pyodidePromise;
      pyodidePromise = (async () => {
        post({ type: 'status', status: 'loading', message: 'Loading Python runtime (Pyodide Wasm)...' });
        const mod = await import('${PYODIDE_MODULE_URL}');
        const pyodide = await mod.loadPyodide({ indexURL: '${PYODIDE_INDEX_URL}' });
        pyodide.setStdout({
          batched: (text) => post({ type: 'log', runId: currentRunId, level: 'log', text: String(text) }),
        });
        pyodide.setStderr({
          batched: (text) => post({ type: 'log', runId: currentRunId, level: 'error', text: String(text) }),
        });
        post({ type: 'status', status: 'ready', message: 'Pyodide ready' });
        return pyodide;
      })();
      pyodidePromise.catch(() => { pyodidePromise = null; });
      return pyodidePromise;
    }

    window.addEventListener('message', (event) => {
      if (event.source !== parent) return;
      if (event.data && event.data.command === 'connect' && event.ports && event.ports[0]) {
        port = event.ports[0];
        port.onmessage = async (ev) => {
          const msg = ev.data;
          if (!msg || msg.type !== 'run') return;
          const runId = msg.runId;
          currentRunId = runId;
          const start = performance.now();
          try {
            const pyodide = await ensurePyodide();
            post({ type: 'status', status: 'running', message: 'Running Python...' });
            try {
              await pyodide.loadPackagesFromImports(msg.code);
            } catch {
              // Let Python's ImportError surface normally
            }
            const ns = pyodide.toPy({ __name__: '__main__' });
            try {
              const result = await pyodide.runPythonAsync(msg.code, { globals: ns });
              if (result !== undefined && result !== null) {
                const text = String(result);
                if (text && text !== 'undefined') {
                  post({ type: 'log', runId, level: 'result', text: '← ' + text });
                }
              }
            } finally {
              if (ns && typeof ns.destroy === 'function') ns.destroy();
            }
            post({ type: 'done', runId, ok: true, durationMs: Math.round(performance.now() - start) });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            post({ type: 'log', runId, level: 'error', text: message });
            post({ type: 'done', runId, ok: false, durationMs: Math.round(performance.now() - start) });
          }
        };
      }
    });

    parent.postMessage({ sender: 'coding-pages-py', type: 'ready' }, '*');
  </script>
</head>
<body></body>
</html>`;

/**
 * Executes Python (Pyodide WebAssembly) inside an opaque-origin `<iframe sandbox="allow-scripts">`,
 * preventing untrusted Python / `js` bridge code from accessing the host origin's IndexedDB,
 * localStorage keys, or BroadcastChannel buses.
 */
export class PySandbox {
  private iframe: HTMLIFrameElement | null = null;
  private port: MessagePort | null = null;
  private readyPromise: Promise<void> | null = null;
  private pyLoaded = false;
  private timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private activeRun: { runId: number; start: number; callbacks: PySandboxCallbacks } | null = null;

  get isReady(): boolean {
    return this.pyLoaded;
  }

  private ensureSandbox(): Promise<void> {
    if (this.readyPromise && this.iframe && this.port) {
      return this.readyPromise;
    }

    this.readyPromise = new Promise<void>((resolve) => {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.tabIndex = -1;
      iframe.style.cssText =
        'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;';

      const channel = new MessageChannel();
      this.port = channel.port1;
      this.iframe = iframe;

      channel.port1.onmessage = (event: MessageEvent) => {
        const msg = event.data as {
          type?: 'status' | 'log' | 'done';
          status?: 'loading' | 'ready' | 'running';
          message?: string;
          runId?: number;
          level?: ConsoleLevel;
          text?: string;
          ok?: boolean;
          durationMs?: number;
        };
        if (!msg) return;

        if (msg.type === 'status') {
          if (msg.status === 'ready') {
            this.pyLoaded = true;
            this.armExecutionTimer();
          }
          if (this.activeRun) {
            if (msg.status === 'loading') {
              this.activeRun.callbacks.onStatus('loading', msg.message || 'Loading Python...');
              this.activeRun.callbacks.onLog('system', msg.message || 'Loading Python...');
            } else if (msg.status === 'running') {
              this.activeRun.callbacks.onStatus('running', msg.message || 'Running Python...');
            }
          }
          return;
        }

        const active = this.activeRun;
        if (!active || msg.runId !== active.runId) return;

        if (msg.type === 'log' && msg.level && typeof msg.text === 'string') {
          active.callbacks.onLog(msg.level, msg.text);
        } else if (msg.type === 'done') {
          this.clearTimeout();
          this.activeRun = null;
          active.callbacks.onDone({
            ok: Boolean(msg.ok),
            durationMs:
              typeof msg.durationMs === 'number'
                ? msg.durationMs
                : Math.round(performance.now() - active.start),
          });
        }
      };

      const onReady = (event: MessageEvent) => {
        if (!this.iframe || event.source !== this.iframe.contentWindow) return;
        const data = event.data as { sender?: string; type?: string } | null;
        if (!data || data.sender !== 'coding-pages-py' || data.type !== 'ready') return;
        window.removeEventListener('message', onReady);
        this.iframe.contentWindow?.postMessage({ command: 'connect' }, '*', [channel.port2]);
        resolve();
      };

      window.addEventListener('message', onReady);
      iframe.srcdoc = PY_SANDBOX_SRCDOC;
      document.body.appendChild(iframe);
    });

    return this.readyPromise;
  }

  private armExecutionTimer(): void {
    this.clearTimeout();
    const active = this.activeRun;
    if (!active) return;
    this.timeoutTimer = setTimeout(() => {
      if (this.activeRun?.runId !== active.runId) return;
      this.activeRun = null;
      this.teardown();
      active.callbacks.onLog('error', `Python execution timed out after ${PY_EXEC_TIMEOUT_MS / 1000}s.`);
      active.callbacks.onDone({
        ok: false,
        durationMs: Math.round(performance.now() - active.start),
      });
    }, PY_EXEC_TIMEOUT_MS);
  }

  private clearTimeout(): void {
    if (this.timeoutTimer) {
      clearTimeout(this.timeoutTimer);
      this.timeoutTimer = null;
    }
  }

  private teardown(): void {
    this.clearTimeout();
    this.pyLoaded = false;
    this.readyPromise = null;
    if (this.port) {
      this.port.onmessage = null;
      this.port.close();
      this.port = null;
    }
    if (this.iframe) {
      this.iframe.remove();
      this.iframe = null;
    }
  }

  async run(runId: number, code: string, callbacks: PySandboxCallbacks): Promise<void> {
    this.clearTimeout();
    this.activeRun = { runId, start: performance.now(), callbacks };
    callbacks.onStatus(
      this.pyLoaded ? 'running' : 'loading',
      this.pyLoaded ? 'Running Python...' : 'Loading Python (Pyodide)...',
    );

    await this.ensureSandbox();
    if (this.activeRun?.runId !== runId || !this.port) return;

    if (this.pyLoaded) {
      this.armExecutionTimer();
    }
    this.port.postMessage({ type: 'run', runId, code });
  }

  stop(): void {
    this.activeRun = null;
    this.teardown();
  }

  destroy(): void {
    this.stop();
  }
}
