import { resolveAppAssetUrl } from '@/lib/snapshot';
import type { ConsoleLevel } from '@/types';

const GO_BOOT_TIMEOUT_MS = 20_000;
const GO_EXEC_TIMEOUT_MS = 30_000;

export interface GoSandboxCallbacks {
  onStatus: (status: 'loading' | 'running', message: string) => void;
  onLog: (level: ConsoleLevel, text: string) => void;
  onDone: (result: { ok: boolean; durationMs: number }) => void;
}

/**
 * Executes Go (Yaegi WebAssembly) inside an opaque-origin `<iframe sandbox="allow-scripts">`
 * loaded from a dedicated static HTML document (`sandbox-go.html`).
 * Source code runs 100% locally in the browser and never leaves the user's device.
 */
export class GoSandbox {
  private iframe: HTMLIFrameElement | null = null;
  private port: MessagePort | null = null;
  private readyPromise: Promise<void> | null = null;
  private readyListener: ((event: MessageEvent) => void) | null = null;
  private goLoaded = false;
  private timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private activeRun: { runId: number; start: number; callbacks: GoSandboxCallbacks } | null = null;

  get isReady(): boolean {
    return this.goLoaded;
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
        reject(new Error('Go Wasm sandbox failed to initialize in time.'));
      }, GO_BOOT_TIMEOUT_MS);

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
            this.goLoaded = true;
            this.armExecutionTimer();
          }
          if (this.activeRun) {
            if (msg.status === 'loading') {
              this.activeRun.callbacks.onStatus('loading', msg.message || 'Loading Go Wasm...');
              this.activeRun.callbacks.onLog('system', msg.message || 'Loading Go Wasm...');
            } else if (msg.status === 'running') {
              this.activeRun.callbacks.onStatus('running', msg.message || 'Running Go...');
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
        if (!data || data.sender !== 'coding-pages-go' || data.type !== 'ready') return;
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
      iframe.src = resolveAppAssetUrl('sandbox-go.html');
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
      active.callbacks.onLog('error', `Go execution timed out after ${GO_EXEC_TIMEOUT_MS / 1000}s.`);
      active.callbacks.onDone({
        ok: false,
        durationMs: Math.round(performance.now() - active.start),
      });
    }, GO_EXEC_TIMEOUT_MS);
  }

  private clearTimeout(): void {
    if (this.timeoutTimer) {
      clearTimeout(this.timeoutTimer);
      this.timeoutTimer = null;
    }
  }

  private teardown(): void {
    this.clearTimeout();
    this.goLoaded = false;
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

  async run(runId: number, code: string, callbacks: GoSandboxCallbacks): Promise<void> {
    if (this.activeRun) {
      this.teardown();
    }
    const start = performance.now();
    this.activeRun = { runId, start, callbacks };
    if (!this.goLoaded) {
      callbacks.onStatus('loading', 'Loading Go runtime (Yaegi Wasm)...');
    } else {
      callbacks.onStatus('running', 'Running Go...');
    }

    try {
      await this.ensureSandbox();
    } catch (err) {
      if (this.activeRun?.runId !== runId) return;
      this.activeRun = null;
      const message = err instanceof Error ? err.message : String(err);
      callbacks.onLog('error', message);
      callbacks.onDone({ ok: false, durationMs: Math.round(performance.now() - start) });
      return;
    }

    if (this.activeRun?.runId !== runId || !this.port) return;

    if (this.goLoaded) {
      this.armExecutionTimer();
    }
    this.port.postMessage({ type: 'run', runId, code });
  }

  stop(): void {
    if (!this.activeRun) return;
    this.activeRun = null;
    this.teardown();
  }

  destroy(): void {
    this.activeRun = null;
    this.teardown();
  }
}
