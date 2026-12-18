import { resolveAppAssetUrl } from '@/lib/snapshot';
import type { ConsoleLevel } from '@/types';

const PY_BOOT_TIMEOUT_MS = 15_000;
const PY_EXEC_TIMEOUT_MS = 60_000;

export interface PySandboxCallbacks {
  onStatus: (status: 'loading' | 'running', message: string) => void;
  onLog: (level: ConsoleLevel, text: string) => void;
  onDone: (result: { ok: boolean; durationMs: number }) => void;
}

/**
 * Executes Python (Pyodide WebAssembly) inside an opaque-origin `<iframe sandbox="allow-scripts">`
 * loaded from a dedicated static HTML document (`sandbox-py.html`), avoiding parent CSP inheritance
 * while preventing untrusted Python / `js` bridge code from accessing the host origin's IndexedDB,
 * localStorage keys, or BroadcastChannel buses.
 */
export class PySandbox {
  private iframe: HTMLIFrameElement | null = null;
  private port: MessagePort | null = null;
  private readyPromise: Promise<void> | null = null;
  private readyListener: ((event: MessageEvent) => void) | null = null;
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

    this.readyPromise = new Promise<void>((resolve, reject) => {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.tabIndex = -1;
      iframe.style.cssText =
        'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;';

      const channel = new MessageChannel();
      this.port = channel.port1;
      this.iframe = iframe;

      let settled = false;
      const bootTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.teardown();
        reject(new Error('Python sandbox failed to initialize in time.'));
      }, PY_BOOT_TIMEOUT_MS);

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
        if (settled) return;
        settled = true;
        clearTimeout(bootTimer);
        window.removeEventListener('message', onReady);
        this.readyListener = null;
        this.iframe.contentWindow?.postMessage({ command: 'connect' }, '*', [channel.port2]);
        resolve();
      };

      this.readyListener = onReady;
      window.addEventListener('message', onReady);
      iframe.src = resolveAppAssetUrl('sandbox-py.html');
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
    if (this.readyListener) {
      window.removeEventListener('message', this.readyListener);
      this.readyListener = null;
    }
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
    const start = performance.now();
    this.activeRun = { runId, start, callbacks };
    callbacks.onStatus(
      this.pyLoaded ? 'running' : 'loading',
      this.pyLoaded ? 'Running Python...' : 'Loading Python (Pyodide)...',
    );

    try {
      await this.ensureSandbox();
    } catch (err) {
      if (this.activeRun?.runId !== runId) return;
      this.activeRun = null;
      callbacks.onLog('error', err instanceof Error ? err.message : String(err));
      callbacks.onDone({ ok: false, durationMs: Math.round(performance.now() - start) });
      return;
    }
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
