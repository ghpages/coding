import { resolveAppAssetUrl } from '@/lib/snapshot';
import type { ConsoleLevel } from '@/types';
import { transpileJavaScript, transpileTypeScript } from './jsFormat';

const JS_TIMEOUT_MS = 15_000;

export interface JsSandboxCallbacks {
  onLog: (level: ConsoleLevel, text: string) => void;
  onClear: () => void;
  onDone: (result: { ok: boolean; durationMs: number }) => void;
}

/**
 * Executes JavaScript and TypeScript inside a fresh, opaque-origin `<iframe sandbox="allow-scripts">`
 * loaded from a dedicated same-origin static document (`sandbox-js.html`).
 *
 * Loading via HTTP (`iframe.src`) instead of `iframe.srcdoc` ensures the sandbox does NOT inherit
 * the parent app's strict CSP (which forbids `'unsafe-inline'`/`'unsafe-eval'`), while omitting
 * `allow-same-origin` keeps the iframe in a unique opaque origin (`null`) with zero access to
 * the host origin's IndexedDB rooms, localStorage keys, or BroadcastChannel buses.
 */
export class JsSandbox {
  private iframe: HTMLIFrameElement | null = null;
  private port: MessagePort | null = null;
  private timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private readyListener: ((event: MessageEvent) => void) | null = null;

  run(
    runId: number,
    language: 'javascript' | 'typescript',
    code: string,
    callbacks: JsSandboxCallbacks,
  ): void {
    this.stop();

    const start = performance.now();
    let executableCode: string;
    try {
      executableCode =
        language === 'typescript' ? transpileTypeScript(code) : transpileJavaScript(code);
    } catch (err) {
      const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      callbacks.onLog('error', msg);
      callbacks.onDone({ ok: false, durationMs: Math.round(performance.now() - start) });
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;';

    const channel = new MessageChannel();
    this.port = channel.port1;
    this.iframe = iframe;

    this.timeoutTimer = setTimeout(() => {
      this.stop();
      callbacks.onLog('error', `Execution timed out after ${JS_TIMEOUT_MS / 1000}s.`);
      callbacks.onDone({ ok: false, durationMs: Math.round(performance.now() - start) });
    }, JS_TIMEOUT_MS);

    channel.port1.onmessage = (event: MessageEvent) => {
      const msg = event.data as {
        type?: 'log' | 'clear' | 'done';
        runId?: number;
        level?: ConsoleLevel;
        text?: string;
        ok?: boolean;
        durationMs?: number;
      };
      if (!msg || msg.runId !== runId) return;

      if (msg.type === 'clear') {
        callbacks.onClear();
      } else if (msg.type === 'log' && msg.level && typeof msg.text === 'string') {
        callbacks.onLog(msg.level, msg.text);
      } else if (msg.type === 'done') {
        const duration =
          typeof msg.durationMs === 'number'
            ? msg.durationMs
            : Math.round(performance.now() - start);
        const ok = Boolean(msg.ok);
        this.stop();
        callbacks.onDone({ ok, durationMs: duration });
      }
    };

    const onReady = (event: MessageEvent) => {
      if (!this.iframe || event.source !== this.iframe.contentWindow) return;
      const data = event.data as { sender?: string; type?: string } | null;
      if (!data || data.sender !== 'coding-pages-js' || data.type !== 'ready') return;
      window.removeEventListener('message', onReady);
      this.readyListener = null;
      this.iframe.contentWindow?.postMessage(
        { command: 'execute', runId, code: executableCode },
        '*',
        [channel.port2],
      );
    };

    this.readyListener = onReady;
    window.addEventListener('message', onReady);

    iframe.src = resolveAppAssetUrl('sandbox-js.html');
    document.body.appendChild(iframe);
  }

  stop(): void {
    if (this.timeoutTimer) {
      clearTimeout(this.timeoutTimer);
      this.timeoutTimer = null;
    }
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

  destroy(): void {
    this.stop();
  }
}
