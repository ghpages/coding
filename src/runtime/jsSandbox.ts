import type { ConsoleLevel } from '@/types';
import { transpileTypeScript } from './jsFormat';

const JS_TIMEOUT_MS = 15_000;

export interface JsSandboxCallbacks {
  onLog: (level: ConsoleLevel, text: string) => void;
  onClear: () => void;
  onDone: (result: { ok: boolean; durationMs: number }) => void;
}

const JS_SANDBOX_SRCDOC = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; connect-src 'none'; img-src 'none'; frame-src 'none'; object-src 'none';"
  />
  <script>
    (function () {
      var initialized = false;
      var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

      function formatValue(value, seen, depth) {
        seen = seen || new WeakSet();
        depth = depth || 0;
        if (value === null) return 'null';
        if (value === undefined) return 'undefined';
        if (typeof value === 'string') return depth === 0 ? value : JSON.stringify(value);
        if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'symbol') {
          return String(value);
        }
        if (typeof value === 'bigint') return value.toString() + 'n';
        if (typeof value === 'function') {
          return '[Function' + (value.name ? ': ' + value.name : ' (anonymous)') + ']';
        }
        if (value instanceof Error) return value.stack || (value.name + ': ' + value.message);
        if (value instanceof Date) return value.toISOString();
        if (value instanceof RegExp) return value.toString();
        if (typeof value === 'object') {
          if (seen.has(value)) return '[Circular]';
          if (depth > 4) return Array.isArray(value) ? '[Array]' : '[Object]';
          seen.add(value);
          if (value instanceof Map) {
            var mEntries = [];
            value.forEach(function (v, k) {
              mEntries.push(formatValue(k, seen, depth + 1) + ' => ' + formatValue(v, seen, depth + 1));
            });
            return 'Map(' + value.size + ') { ' + mEntries.join(', ') + ' }';
          }
          if (value instanceof Set) {
            var sItems = [];
            value.forEach(function (v) { sItems.push(formatValue(v, seen, depth + 1)); });
            return 'Set(' + value.size + ') { ' + sItems.join(', ') + ' }';
          }
          if (Array.isArray(value)) {
            var items = value.map(function (item) { return formatValue(item, seen, depth + 1); });
            var inline = '[ ' + items.join(', ') + ' ]';
            if (inline.length <= 80) return inline;
            var indent = '  '.repeat(depth + 1);
            var closing = '  '.repeat(depth);
            return '[\\n' + items.map(function (it) { return indent + it; }).join(',\\n') + '\\n' + closing + ']';
          }
          var keys = Object.keys(value);
          if (keys.length === 0) return '{}';
          var pairs = keys.map(function (k) { return k + ': ' + formatValue(value[k], seen, depth + 1); });
          var objInline = '{ ' + pairs.join(', ') + ' }';
          if (objInline.length <= 80) return objInline;
          var oIndent = '  '.repeat(depth + 1);
          var oClosing = '  '.repeat(depth);
          return '{\\n' + pairs.map(function (p) { return oIndent + p; }).join(',\\n') + '\\n' + oClosing + '}';
        }
        return String(value);
      }

      function formatArgs(args) {
        return Array.prototype.map.call(args, function (a) { return formatValue(a); }).join(' ');
      }

      function formatTable(data) {
        if (!Array.isArray(data) || data.length === 0) return formatValue(data);
        var rows = data.map(function (row, idx) {
          if (row && typeof row === 'object' && !Array.isArray(row)) {
            var out = { '(idx)': String(idx) };
            Object.keys(row).forEach(function (k) { out[k] = formatValue(row[k], new WeakSet(), 1); });
            return out;
          }
          return { '(idx)': String(idx), value: formatValue(row, new WeakSet(), 1) };
        });
        var colSet = {};
        var cols = [];
        rows.forEach(function (r) {
          Object.keys(r).forEach(function (k) {
            if (!colSet[k]) { colSet[k] = true; cols.push(k); }
          });
        });
        var widths = cols.map(function (c) {
          return rows.reduce(function (m, r) { return Math.max(m, (r[c] || '').length); }, c.length);
        });
        function line(l, mid, r) {
          return l + widths.map(function (w) { return '─'.repeat(w + 2); }).join(mid) + r;
        }
        function fmtRow(vals) {
          return '│ ' + vals.map(function (v, i) { return v.padEnd(widths[i]); }).join(' │ ') + ' │';
        }
        return [line('┌', '┬', '┐'), fmtRow(cols), line('├', '┼', '┤')]
          .concat(rows.map(function (r) { return fmtRow(cols.map(function (c) { return r[c] || ''; })); }))
          .concat([line('└', '┴', '┘')])
          .join('\\n');
      }

      window.addEventListener('message', async function (event) {
        if (event.source !== parent || initialized) return;
        var data = event.data;
        if (!data || data.command !== 'execute' || !event.ports || !event.ports[0]) return;
        initialized = true;
        var port = event.ports[0];
        var runId = data.runId;
        var start = performance.now();
        var timers = new Map();

        function emit(level, text) {
          port.postMessage({ type: 'log', runId: runId, level: level, text: String(text) });
        }

        var sandboxConsole = {
          log: function () { emit('log', formatArgs(arguments)); },
          info: function () { emit('info', formatArgs(arguments)); },
          warn: function () { emit('warn', formatArgs(arguments)); },
          error: function () { emit('error', formatArgs(arguments)); },
          debug: function () { emit('log', formatArgs(arguments)); },
          dir: function (obj) { emit('log', formatValue(obj)); },
          table: function (tbl) { emit('log', formatTable(tbl)); },
          clear: function () { port.postMessage({ type: 'clear', runId: runId }); },
          assert: function (cond) {
            if (!cond) {
              var rest = Array.prototype.slice.call(arguments, 1);
              emit('error', 'Assertion failed' + (rest.length ? ': ' + formatArgs(rest) : ''));
            }
          },
          time: function (label) { timers.set(label || 'default', performance.now()); },
          timeEnd: function (label) {
            var key = label || 'default';
            var started = timers.get(key);
            if (started !== undefined) {
              timers.delete(key);
              emit('info', key + ': ' + (performance.now() - started).toFixed(2) + ' ms');
            } else {
              emit('warn', "Timer '" + key + "' does not exist");
            }
          },
        };

        try {
          var fn = new AsyncFunction('console', '"use strict";\\n' + data.code);
          var returnVal = await fn(sandboxConsole);
          if (returnVal !== undefined) {
            emit('result', '← ' + formatValue(returnVal));
          }
          port.postMessage({
            type: 'done',
            runId: runId,
            ok: true,
            durationMs: Math.round(performance.now() - start),
          });
        } catch (err) {
          var formatted = err instanceof Error ? err.name + ': ' + err.message : String(err);
          emit('error', formatted);
          port.postMessage({
            type: 'done',
            runId: runId,
            ok: false,
            durationMs: Math.round(performance.now() - start),
          });
        }
      });

      parent.postMessage({ sender: 'coding-pages-js', type: 'ready' }, '*');
    })();
  </script>
</head>
<body></body>
</html>`;

/**
 * Executes JavaScript and TypeScript inside a fresh, opaque-origin `<iframe sandbox="allow-scripts">`
 * with network disabled via CSP and communication isolated to a private MessageChannel.
 *
 * Unlike a same-origin Web Worker, untrusted user code has zero access to the host origin's
 * IndexedDB rooms, localStorage keys, or BroadcastChannel buses.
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
      executableCode = language === 'typescript' ? transpileTypeScript(code) : code;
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

    iframe.srcdoc = JS_SANDBOX_SRCDOC;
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
