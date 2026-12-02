import type { ConsoleLevel } from '@/types';

const DARTPAD_BASE = 'https://stable.api.dartpad.dev';
const COMPILE_URL = `${DARTPAD_BASE}/api/v3/compileNewDDC`;
const LOADER_URL = `${DARTPAD_BASE}/artifacts/ddc_module_loader.js`;
const SDK_URL = `${DARTPAD_BASE}/artifacts/dart_sdk.js`;
const DART_EXEC_TIMEOUT_MS = 20_000;

const SANDBOX_SRCDOC = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' ${DARTPAD_BASE}; connect-src 'none'; img-src 'none'; frame-src 'none'; object-src 'none';"
  />
  <script>
    (function () {
      var activeRunId = 0;
      var hasRunOnce = false;
      var pendingCode = '';
      var failed = false;
      var rawConsoleLog = console.log.bind(console);

      function send(payload) {
        parent.postMessage(Object.assign({ sender: 'coding-pages-dart' }, payload), '*');
      }

      console.log = function () {
        var first = typeof arguments[0] === 'string' ? arguments[0] : '';
        if (
          first.indexOf('Launching application') === 0 ||
          first.indexOf('Hot restarting application') === 0
        ) {
          return;
        }
        rawConsoleLog.apply(console, arguments);
      };

      window.dartPrint = function (line) {
        send({ type: 'log', runId: activeRunId, level: 'log', text: String(line) });
      };

      window.addEventListener('error', function (ev) {
        failed = true;
        send({
          type: 'log',
          runId: activeRunId,
          level: 'error',
          text: (ev.error && ev.error.message) || ev.message || 'Dart runtime error',
        });
      });

      window.addEventListener('unhandledrejection', function (ev) {
        ev.preventDefault();
        failed = true;
        var reason = ev.reason;
        send({
          type: 'log',
          runId: activeRunId,
          level: 'error',
          text: (reason && reason.message) || String(reason),
        });
      });

      function evalScript(code) {
        var old = document.getElementById('dart-user-code');
        if (old) old.remove();
        var s = document.createElement('script');
        s.id = 'dart-user-code';
        s.textContent = code;
        document.head.appendChild(s);
      }

      window.$dartReloadModifiedModules = function (_entry, callback) {
        evalScript(pendingCode);
        callback();
        return Promise.resolve();
      };

      window.addEventListener('message', async function (event) {
        if (event.source !== parent) return;
        var msg = event.data;
        if (!msg || msg.command !== 'execute') return;
        activeRunId = msg.runId;
        failed = false;
        pendingCode = msg.js;

        try {
          window.$dartDevEmbedderConfig = {
            mainErrorCallback: function () {
              failed = true;
            },
          };

          if (!hasRunOnce) {
            evalScript(pendingCode);
            window.dartDevEmbedder.runMain('package:dartpad_sample/bootstrap.dart', {});
            hasRunOnce = true;
          } else {
            await window.dartDevEmbedder.hotRestart();
          }

          await new Promise(function (r) { setTimeout(r, 35); });
          send({ type: 'done', runId: activeRunId, ok: !failed });
        } catch (err) {
          send({
            type: 'log',
            runId: activeRunId,
            level: 'error',
            text: (err && err.message) || String(err),
          });
          send({ type: 'done', runId: activeRunId, ok: false });
        }
      });

      window.addEventListener('load', function () {
        if (window.dartDevEmbedder) {
          send({ type: 'ready' });
        } else {
          send({ type: 'init-error', text: 'Dart SDK failed to initialize in sandbox.' });
        }
      });
    })();
  </script>
  <script src="${LOADER_URL}"></script>
  <script src="${SDK_URL}"></script>
</head>
<body></body>
</html>`;

export interface DartSandboxCallbacks {
  onStatus: (status: 'loading' | 'running', message: string) => void;
  onLog: (level: ConsoleLevel, text: string) => void;
  onDone: (result: { ok: boolean; durationMs: number }) => void;
}

interface SandboxMessage {
  sender?: string;
  type?: 'ready' | 'init-error' | 'log' | 'done';
  runId?: number;
  level?: ConsoleLevel;
  text?: string;
  ok?: boolean;
}

export class DartSandbox {
  private iframe: HTMLIFrameElement | null = null;
  private readyPromise: Promise<void> | null = null;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((err: Error) => void) | null = null;
  private abortController: AbortController | null = null;
  private execTimeout: ReturnType<typeof setTimeout> | null = null;
  private activeRun: { runId: number; start: number; callbacks: DartSandboxCallbacks } | null = null;
  private readonly boundOnMessage: (event: MessageEvent<SandboxMessage>) => void;

  constructor() {
    this.boundOnMessage = this.handleMessage.bind(this);
    if (typeof window !== 'undefined') {
      window.addEventListener('message', this.boundOnMessage);
    }
  }

  private handleMessage(event: MessageEvent<SandboxMessage>): void {
    const data = event.data;
    if (!data || data.sender !== 'coding-pages-dart') return;
    // Security [M-5]: strictly require our live iframe as event.source
    if (!this.iframe || event.source !== this.iframe.contentWindow) return;

    if (data.type === 'ready') {
      this.readyResolve?.();
      this.readyResolve = null;
      this.readyReject = null;
      return;
    }

    if (data.type === 'init-error') {
      this.readyReject?.(new Error(data.text || 'Dart SDK failed to initialize.'));
      this.readyResolve = null;
      this.readyReject = null;
      return;
    }

    const active = this.activeRun;
    if (!active || data.runId !== active.runId) return;

    if (data.type === 'log' && data.level && typeof data.text === 'string') {
      active.callbacks.onLog(data.level, data.text);
      return;
    }

    if (data.type === 'done') {
      this.clearExecTimeout();
      this.activeRun = null;
      active.callbacks.onDone({
        ok: Boolean(data.ok),
        durationMs: Math.round(performance.now() - active.start),
      });
    }
  }

  private clearExecTimeout(): void {
    if (this.execTimeout) {
      clearTimeout(this.execTimeout);
      this.execTimeout = null;
    }
  }

  private ensureIframe(callbacks: DartSandboxCallbacks): Promise<void> {
    if (this.readyPromise && this.iframe) {
      return this.readyPromise;
    }

    callbacks.onStatus('loading', 'Loading Dart SDK runtime...');
    callbacks.onLog('system', 'Loading Dart SDK runtime (cached in browser)...');

    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;

      const iframe = document.createElement('iframe');
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.tabIndex = -1;
      iframe.style.cssText =
        'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;';
      iframe.srcdoc = SANDBOX_SRCDOC;
      document.body.appendChild(iframe);
      this.iframe = iframe;
    });

    this.readyPromise.catch(() => {
      this.teardownIframe();
    });

    return this.readyPromise;
  }

  private teardownIframe(): void {
    this.clearExecTimeout();
    if (this.iframe) {
      this.iframe.remove();
      this.iframe = null;
    }
    this.readyPromise = null;
    this.readyResolve = null;
    this.readyReject = null;
  }

  async run(runId: number, code: string, callbacks: DartSandboxCallbacks): Promise<void> {
    this.abortController?.abort();
    this.clearExecTimeout();
    const controller = new AbortController();
    this.abortController = controller;

    const start = performance.now();
    this.activeRun = { runId, start, callbacks };

    try {
      callbacks.onStatus('loading', 'Compiling Dart (DDC)...');
      callbacks.onLog('system', 'Compiling Dart via DartPad DDC...');

      const compileRes = await fetch(COMPILE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: code }),
        signal: controller.signal,
      });

      if (controller.signal.aborted || this.activeRun?.runId !== runId) return;

      if (!compileRes.ok) {
        const errText = await compileRes.text().catch(() => `HTTP ${compileRes.status}`);
        callbacks.onLog(
          'error',
          errText.trim() || `Dart compilation failed (HTTP ${compileRes.status})`,
        );
        this.activeRun = null;
        callbacks.onDone({ ok: false, durationMs: Math.round(performance.now() - start) });
        return;
      }

      const compiled = (await compileRes.json()) as {
        result?: string;
        error?: { message?: string };
      };
      if (!compiled.result) {
        callbacks.onLog('error', compiled.error?.message || 'Dart compiler returned no output.');
        this.activeRun = null;
        callbacks.onDone({ ok: false, durationMs: Math.round(performance.now() - start) });
        return;
      }

      await this.ensureIframe(callbacks);
      if (controller.signal.aborted || this.activeRun?.runId !== runId) return;

      callbacks.onStatus('running', 'Running Dart...');
      this.execTimeout = setTimeout(() => {
        if (this.activeRun?.runId !== runId) return;
        this.activeRun = null;
        this.teardownIframe();
        callbacks.onLog('error', `Dart execution timed out after ${DART_EXEC_TIMEOUT_MS / 1000}s.`);
        callbacks.onDone({ ok: false, durationMs: Math.round(performance.now() - start) });
      }, DART_EXEC_TIMEOUT_MS);

      this.iframe?.contentWindow?.postMessage(
        { command: 'execute', runId, js: compiled.result },
        '*',
      );
    } catch (err) {
      if (controller.signal.aborted || this.activeRun?.runId !== runId) return;
      const msg = err instanceof Error ? err.message : String(err);
      callbacks.onLog('error', msg);
      this.activeRun = null;
      callbacks.onDone({ ok: false, durationMs: Math.round(performance.now() - start) });
    }
  }

  stop(): void {
    this.abortController?.abort();
    this.abortController = null;
    this.activeRun = null;
    this.teardownIframe();
  }

  destroy(): void {
    this.stop();
    if (typeof window !== 'undefined') {
      window.removeEventListener('message', this.boundOnMessage);
    }
  }
}
