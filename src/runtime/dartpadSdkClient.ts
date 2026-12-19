import type { ConsoleLevel } from '@/types';

export interface DartPadSdkVersionInfo {
  workerProtocolMajor: number;
  workerProtocolMinor: number;
  modes: string[];
  dartVersion?: string;
  properties?: Record<string, string>;
}

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: number;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
  method?: string;
  params?: Record<string, unknown>;
}

interface PendingRpc {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
}

export interface DartPadConsoleEvent {
  workspaceId: number;
  sandboxId: number;
  level: ConsoleLevel;
  message: string;
}

type ConsoleListener = (ev: DartPadConsoleEvent) => void;

const DEFAULT_FLUTTER_PUBSPEC = `name: coding_pages_flutter_app
description: Flutter Web app compiled in browser via DartPad SDK WebWorker
publish_to: none

environment:
  sdk: '>=3.0.0 <4.0.0'

dependencies:
  flutter:
    sdk: flutter
`;

/**
 * Generates the ES module loader script run inside a Blob WebWorker to bootstrap
 * a cross-origin DartPad SDK `worker.js` (DartPad SDK Protocol v1.0).
 */
export function buildDartPadWorkerLoaderScript(sdkBaseUrl: string): string {
  const normalizedBase = sdkBaseUrl.endsWith('/') ? sdkBaseUrl : `${sdkBaseUrl}/`;
  const workerJsUrl = `${normalizedBase}worker.js`;
  return `
try {
  const { Worker } = await import(${JSON.stringify(workerJsUrl)});
  const worker = await Worker.create({});
  self.worker = worker;
  const { port1, port2 } = new MessageChannel();
  worker.session(port1);
  self.postMessage({ action: 'session', port: port2 }, [port2]);
} catch (err) {
  console.error(err);
  self.postMessage({ action: 'error', message: err instanceof Error ? err.message : String(err) });
}
`.trim();
}

/**
 * Generates the isolated iframe `srcdoc` HTML that loads ONLY `sandbox.js`
 * (pure Flutter Webapp runtime with zero DartPad editor chrome).
 */
export function buildDartPadSandboxSrcdoc(sdkBaseUrl: string): string {
  const normalizedBase = sdkBaseUrl.endsWith('/') ? sdkBaseUrl : `${sdkBaseUrl}/`;
  const sandboxJsUrl = `${normalizedBase}sandbox.js`;
  const escapedUrl = sandboxJsUrl
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <script src="${escapedUrl}" defer></script>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }
  </style>
</head>
<body></body>
</html>`;
}

function mapDartPadConsoleLevel(level: unknown): ConsoleLevel {
  switch (level) {
    case 'error':
      return 'error';
    case 'warn':
      return 'warn';
    case 'info':
      return 'info';
    default:
      return 'log';
  }
}

/**
 * TypeScript JSON-RPC 2.0 over MessagePort client for DartPad SDK Protocol v1.0
 * (`dart-lang/sdk/pkg/dartpad/doc/worker-protocol.md`).
 */
export class DartPadSdkSession {
  readonly sdkBaseUrl: string;
  private readonly worker: Worker;
  private readonly blobUrl: string;
  private readonly port: MessagePort;
  private readonly pending = new Map<number, PendingRpc>();
  private readonly consoleListeners = new Set<ConsoleListener>();
  private nextId = 1;
  private pingTimer: number | null = null;
  private closed = false;

  private constructor(sdkBaseUrl: string, worker: Worker, blobUrl: string, port: MessagePort) {
    this.sdkBaseUrl = sdkBaseUrl;
    this.worker = worker;
    this.blobUrl = blobUrl;
    this.port = port;

    this.port.onmessage = (ev: MessageEvent) => {
      this.handlePortMessage(ev.data);
    };
    this.port.start();

    // Keep idle worker session alive (worker times out after 5 minutes of inactivity)
    this.pingTimer = window.setInterval(() => {
      if (this.closed) return;
      void this.call('ping', {}).catch(() => {
        // ignore transient ping errors; next call will surface session failure
      });
    }, 60_000);
  }

  static async connect(sdkBaseUrl: string, timeoutMs = 45_000): Promise<DartPadSdkSession> {
    const normalizedBase = sdkBaseUrl.endsWith('/') ? sdkBaseUrl : `${sdkBaseUrl}/`;
    const loaderScript = buildDartPadWorkerLoaderScript(normalizedBase);
    const blobUrl = URL.createObjectURL(
      new Blob([loaderScript], { type: 'application/javascript' }),
    );
    const worker = new Worker(blobUrl, { name: 'dartpad-sdk-worker', type: 'module' });

    return await new Promise<DartPadSdkSession>((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        worker.terminate();
        URL.revokeObjectURL(blobUrl);
        reject(new Error(`Timed out loading DartPad SDK worker from ${normalizedBase}worker.js`));
      }, timeoutMs);

      const cleanupListeners = () => {
        window.clearTimeout(timer);
        worker.onmessage = null;
        worker.onerror = null;
      };

      worker.onerror = (ev) => {
        if (settled) return;
        settled = true;
        cleanupListeners();
        worker.terminate();
        URL.revokeObjectURL(blobUrl);
        reject(new Error(ev.message || `Failed to load DartPad SDK worker from ${normalizedBase}`));
      };

      worker.onmessage = (ev: MessageEvent) => {
        if (settled) return;
        const data = ev.data as { action?: string; port?: MessagePort; message?: string } | null;
        if (data?.action === 'session' && data.port instanceof MessagePort) {
          settled = true;
          cleanupListeners();
          resolve(new DartPadSdkSession(normalizedBase, worker, blobUrl, data.port));
        } else if (data?.action === 'error') {
          settled = true;
          cleanupListeners();
          worker.terminate();
          URL.revokeObjectURL(blobUrl);
          reject(new Error(data.message || 'DartPad SDK worker initialization failed'));
        }
      };
    });
  }

  private handlePortMessage(raw: unknown): void {
    if (raw === null) {
      this.dispose();
      return;
    }
    const envelope = raw as { payload?: string; port?: MessagePort; bytes?: Uint8Array } | null;
    if (!envelope || typeof envelope.payload !== 'string') return;

    let msg: JsonRpcResponse;
    try {
      msg = JSON.parse(envelope.payload) as JsonRpcResponse;
    } catch {
      return;
    }

    if (typeof msg.id === 'number') {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.error) {
        entry.reject(new Error(msg.error.message || `RPC error ${msg.error.code}`));
      } else {
        const result = { ...(msg.result ?? {}) };
        if (envelope.port) result.port = envelope.port;
        if (envelope.bytes) result.bytes = envelope.bytes;
        entry.resolve(result);
      }
      return;
    }

    if (msg.method === 'workspace/sandbox/console' && msg.params) {
      const workspaceId = Number(msg.params.workspaceId);
      const sandboxId = Number(msg.params.sandboxId);
      const message = typeof msg.params.message === 'string' ? msg.params.message : '';
      const level = mapDartPadConsoleLevel(msg.params.level);
      for (const listener of this.consoleListeners) {
        listener({ workspaceId, sandboxId, level, message });
      }
    }
  }

  onConsole(listener: ConsoleListener): () => void {
    this.consoleListeners.add(listener);
    return () => {
      this.consoleListeners.delete(listener);
    };
  }

  call(
    method: string,
    params: Record<string, unknown> = {},
    transferPort?: MessagePort,
  ): Promise<Record<string, unknown>> {
    if (this.closed) {
      return Promise.reject(new Error('DartPad SDK session is closed'));
    }
    const id = this.nextId++;
    const req: JsonRpcRequest = {
      jsonrpc: '2.0',
      id,
      method,
      params,
    };

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const envelope: { payload: string; port?: MessagePort } = {
        payload: JSON.stringify(req),
      };
      if (transferPort) {
        envelope.port = transferPort;
        this.port.postMessage(envelope, [transferPort]);
      } else {
        this.port.postMessage(envelope);
      }
    });
  }

  async version(): Promise<DartPadSdkVersionInfo> {
    return (await this.call('version', {})) as unknown as DartPadSdkVersionInfo;
  }

  async createWorkspace(): Promise<{ workspaceId: number; workspaceFolder: string }> {
    const res = await this.call('createWorkspace', {});
    return {
      workspaceId: Number(res.workspaceId),
      workspaceFolder: String(res.workspaceFolder ?? ''),
    };
  }

  async writeFlutterProject(workspaceId: number, mainDartCode: string): Promise<void> {
    await this.call('workspace/writeFileFromText', {
      workspaceId,
      path: 'pubspec.yaml',
      text: DEFAULT_FLUTTER_PUBSPEC,
    });
    await this.call('workspace/writeFileFromText', {
      workspaceId,
      path: 'lib/main.dart',
      text: mainDartCode,
    });
  }

  async pubGet(workspaceId: number): Promise<string> {
    try {
      const res = await this.call('workspace/pub', {
        workspaceId,
        path: '.',
        command: 'get',
        args: ['--offline'],
      });
      return typeof res.log === 'string' ? res.log : '';
    } catch {
      const res = await this.call('workspace/pub', {
        workspaceId,
        path: '.',
        command: 'get',
      });
      return typeof res.log === 'string' ? res.log : '';
    }
  }

  async writeMainDart(workspaceId: number, mainDartCode: string): Promise<void> {
    await this.call('workspace/writeFileFromText', {
      workspaceId,
      path: 'lib/main.dart',
      text: mainDartCode,
    });
  }

  async connectSandbox(
    workspaceId: number,
    sandboxPort: MessagePort,
  ): Promise<{ sandboxId: number; modes: string[] }> {
    const res = await this.call('workspace/connectSandbox', { workspaceId }, sandboxPort);
    return {
      sandboxId: Number(res.sandboxId),
      modes: Array.isArray(res.modes) ? res.modes.map(String) : [],
    };
  }

  async runSandbox(workspaceId: number, sandboxId: number, mode = 'flutter'): Promise<string> {
    const res = await this.call('workspace/sandbox/run', {
      workspaceId,
      sandboxId,
      path: 'lib/main.dart',
      mode,
    });
    return typeof res.log === 'string' ? res.log : '';
  }

  async hotRestartSandbox(workspaceId: number, sandboxId: number): Promise<string> {
    const res = await this.call('workspace/sandbox/hotRestart', {
      workspaceId,
      sandboxId,
    });
    return typeof res.log === 'string' ? res.log : '';
  }

  async closeSandbox(workspaceId: number, sandboxId: number): Promise<void> {
    await this.call('workspace/sandbox/close', { workspaceId, sandboxId }).catch(() => {});
  }

  async closeWorkspace(workspaceId: number): Promise<void> {
    await this.call('workspace/close', { workspaceId }).catch(() => {});
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    for (const entry of this.pending.values()) {
      entry.reject(new Error('DartPad SDK session disposed'));
    }
    this.pending.clear();
    this.consoleListeners.clear();
    try {
      this.port.postMessage(null);
      this.port.close();
    } catch {
      // ignore teardown errors
    }
    this.worker.terminate();
    URL.revokeObjectURL(this.blobUrl);
  }
}

// Reuse a single WebWorker across multiple Flutter code blocks / runs for the same SDK URL
const sharedSessions = new Map<string, Promise<DartPadSdkSession>>();

export function getSharedDartPadSdkSession(sdkBaseUrl: string): Promise<DartPadSdkSession> {
  const normalizedBase = sdkBaseUrl.endsWith('/') ? sdkBaseUrl : `${sdkBaseUrl}/`;
  const existing = sharedSessions.get(normalizedBase);
  if (existing) return existing;
  const promise = DartPadSdkSession.connect(normalizedBase).catch((err) => {
    sharedSessions.delete(normalizedBase);
    throw err;
  });
  sharedSessions.set(normalizedBase, promise);
  return promise;
}

export function resetSharedDartPadSdkSession(sdkBaseUrl?: string): void {
  if (!sdkBaseUrl) {
    for (const p of sharedSessions.values()) {
      void p.then((s) => s.dispose()).catch(() => {});
    }
    sharedSessions.clear();
    return;
  }
  const normalizedBase = sdkBaseUrl.endsWith('/') ? sdkBaseUrl : `${sdkBaseUrl}/`;
  const existing = sharedSessions.get(normalizedBase);
  if (existing) {
    sharedSessions.delete(normalizedBase);
    void existing.then((s) => s.dispose()).catch(() => {});
  }
}
