import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  Server,
  Settings2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DARTPAD_EMBED_ORIGIN,
  buildDartPadEmbedUrl,
  buildDartPadSourceMessage,
  compileViaCustomDartServices,
  getSavedFlutterCompileUrl,
  getSavedFlutterSdkUrl,
  normalizeFlutterCompileUrl,
  normalizeFlutterSdkUrl,
  saveFlutterCompileUrl,
  saveFlutterSdkUrl,
} from '@/lib/flutterPreview';
import { resolveAppAssetUrl } from '@/lib/snapshot';
import {
  buildDartPadSandboxSrcdoc,
  getSharedDartPadSdkSession,
  type DartPadSdkSession,
} from '@/runtime/dartpadSdkClient';
import type { ConsoleLevel, ThemeMode } from '@/types';

type FlutterPreviewMode = 'sdk' | 'custom' | 'embed';

interface FlutterPreviewPaneProps {
  code: string;
  theme: ThemeMode;
  runVersion: number;
  onLog?: (level: ConsoleLevel, text: string) => void;
  onRunStatus?: (state: 'loading' | 'running' | 'ready' | 'error', detail?: string) => void;
  onClose?: () => void;
  onPurePreviewModeChange?: (isPurePreview: boolean) => void;
}

export function FlutterPreviewPane({
  code,
  theme,
  runVersion,
  onLog,
  onRunStatus,
  onClose,
  onPurePreviewModeChange,
}: FlutterPreviewPaneProps) {
  const [sdkUrl, setSdkUrl] = useState<string>(() => getSavedFlutterSdkUrl());
  const [compileUrl, setCompileUrl] = useState<string>(() => getSavedFlutterCompileUrl());
  const [configOpen, setConfigOpen] = useState(false);
  const [draftSdkUrl, setDraftSdkUrl] = useState<string>(() => getSavedFlutterSdkUrl());
  const [draftCompileUrl, setDraftCompileUrl] = useState<string>(() => getSavedFlutterCompileUrl());
  const [configError, setConfigError] = useState<string | null>(null);
  const [iframeKey, setIframeKey] = useState(0);
  const [previewState, setPreviewState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [previewDetail, setPreviewDetail] = useState<string>('');
  const [previewError, setPreviewError] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const dartPadReadyRef = useRef(false);
  const customSandboxReadyRef = useRef(false);
  const pendingDdcRef = useRef<{ compiledJs: string; modulesBaseUrl?: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // DartPad SDK Protocol v1.0 browser WebWorker state
  const sdkSessionRef = useRef<DartPadSdkSession | null>(null);
  const sdkWorkspaceIdRef = useRef<number | null>(null);
  const sdkSandboxIdRef = useRef<number | null>(null);
  const sdkConsoleUnsubRef = useRef<(() => void) | null>(null);
  const sdkRunningRef = useRef(false);

  const latestCodeRef = useRef(code);
  latestCodeRef.current = code;

  const mode: FlutterPreviewMode = sdkUrl ? 'sdk' : compileUrl ? 'custom' : 'embed';
  const isPurePreview = mode !== 'embed';

  useEffect(() => {
    onPurePreviewModeChange?.(isPurePreview);
  }, [isPurePreview, onPurePreviewModeChange]);

  const pushCodeToDartPad = useCallback((source: string) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(buildDartPadSourceMessage(source), DARTPAD_EMBED_ORIGIN);
  }, []);

  const pushBundleToCustomSandbox = useCallback(
    (payload: { compiledJs: string; modulesBaseUrl?: string }) => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(
        {
          type: 'executeFlutterDdc',
          compiledJs: payload.compiledJs,
          modulesBaseUrl: payload.modulesBaseUrl,
        },
        '*',
      );
    },
    [],
  );

  const teardownSdkWorkspace = useCallback(() => {
    sdkConsoleUnsubRef.current?.();
    sdkConsoleUnsubRef.current = null;
    const session = sdkSessionRef.current;
    const wsId = sdkWorkspaceIdRef.current;
    const sbId = sdkSandboxIdRef.current;
    sdkWorkspaceIdRef.current = null;
    sdkSandboxIdRef.current = null;
    sdkRunningRef.current = false;
    if (session && wsId !== null) {
      if (sbId !== null) {
        void session.closeSandbox(wsId, sbId);
      }
      void session.closeWorkspace(wsId);
    }
  }, []);

  const runSdkWithPort = useCallback(
    async (sandboxPort: MessagePort) => {
      if (!sdkUrl) return;
      setPreviewError(null);
      setPreviewState('loading');
      setPreviewDetail('Loading DartPad Wasm SDK…');
      onRunStatus?.('loading', 'Loading DartPad Wasm SDK…');

      try {
        const session = await getSharedDartPadSdkSession(sdkUrl);
        sdkSessionRef.current = session;

        // Tear down any previous workspace for this pane before creating a fresh one
        if (sdkWorkspaceIdRef.current !== null) {
          teardownSdkWorkspace();
        }

        const { workspaceId } = await session.createWorkspace();
        sdkWorkspaceIdRef.current = workspaceId;

        setPreviewDetail('Resolving Flutter packages…');
        onRunStatus?.('running', 'Resolving Flutter packages…');
        await session.writeFlutterProject(workspaceId, latestCodeRef.current);
        await session.pubGet(workspaceId);

        setPreviewDetail('Compiling Flutter in browser…');
        onRunStatus?.('running', 'Compiling Flutter in browser…');

        const { sandboxId } = await session.connectSandbox(workspaceId, sandboxPort);
        sdkSandboxIdRef.current = sandboxId;

        sdkConsoleUnsubRef.current = session.onConsole((ev) => {
          if (ev.workspaceId === workspaceId && ev.sandboxId === sandboxId) {
            onLog?.(ev.level, ev.message);
          }
        });

        const log = await session.runSandbox(workspaceId, sandboxId, 'flutter');
        if (log.trim()) {
          onLog?.('info', log.trim());
        }
        sdkRunningRef.current = true;
        setPreviewState('ready');
        setPreviewDetail('');
        onRunStatus?.('ready');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setPreviewError(msg);
        setPreviewState('error');
        setPreviewDetail('');
        onLog?.('error', msg);
        onRunStatus?.('error', msg);
      }
    },
    [onLog, onRunStatus, sdkUrl, teardownSdkWorkspace],
  );

  // Listen for ready / connect / log messages from the active preview iframe
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      // 1. DartPad SDK Protocol v1.0 pure webapp sandbox.js handshake
      if (mode === 'sdk') {
        if (ev.source !== iframeRef.current?.contentWindow) return;
        const data = ev.data as { action?: string; port?: MessagePort; message?: string } | null;
        if (data?.action === 'connect' && data.port instanceof MessagePort) {
          void runSdkWithPort(data.port);
        } else if (data?.action === 'error') {
          const msg = data.message || 'Failed to load Flutter sandbox.js';
          setPreviewError(msg);
          setPreviewState('error');
          setPreviewDetail('');
          onLog?.('error', msg);
          onRunStatus?.('error', msg);
        }
        return;
      }

      // 2. Official DartPad Embed iframe ready handshake
      if (mode === 'embed' && ev.origin === DARTPAD_EMBED_ORIGIN) {
        const data = ev.data as { type?: string } | null;
        if (data?.type === 'ready') {
          dartPadReadyRef.current = true;
          pushCodeToDartPad(latestCodeRef.current);
          setPreviewState('ready');
          onRunStatus?.('ready');
        }
        return;
      }

      // 3. Custom dart_services sandbox-flutter.html runner
      if (mode === 'custom') {
        const data = ev.data as {
          source?: string;
          type?: string;
          level?: ConsoleLevel;
          text?: string;
          ok?: boolean;
        } | null;
        if (data?.source === 'coding-pages-flutter-sandbox') {
          if (data.type === 'ready') {
            customSandboxReadyRef.current = true;
            if (pendingDdcRef.current) {
              pushBundleToCustomSandbox(pendingDdcRef.current);
              pendingDdcRef.current = null;
            }
          } else if (data.type === 'log' && typeof data.text === 'string') {
            onLog?.(data.level ?? 'log', data.text);
          } else if (data.type === 'executed') {
            setPreviewState(data.ok ? 'ready' : 'error');
            onRunStatus?.(data.ok ? 'ready' : 'error');
          }
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [mode, onLog, onRunStatus, pushBundleToCustomSandbox, pushCodeToDartPad, runSdkWithPort]);

  const runFlutterPreview = useCallback(
    async (forceReload = false) => {
      setPreviewError(null);

      // Mode 1: Browser-side DartPad SDK WebWorker (Pure Webapp Preview)
      if (mode === 'sdk') {
        const session = sdkSessionRef.current;
        const wsId = sdkWorkspaceIdRef.current;
        const sbId = sdkSandboxIdRef.current;
        if (!forceReload && session && wsId !== null && sbId !== null && sdkRunningRef.current) {
          setPreviewState('loading');
          setPreviewDetail('Hot restarting…');
          onRunStatus?.('running', 'Hot restarting…');
          try {
            await session.writeMainDart(wsId, latestCodeRef.current);
            const log = await session.hotRestartSandbox(wsId, sbId);
            if (log.trim()) {
              onLog?.('info', log.trim());
            }
            setPreviewState('ready');
            setPreviewDetail('');
            onRunStatus?.('ready');
            return;
          } catch {
            // Fall through to full sandbox reload if hot restart fails
          }
        }
        teardownSdkWorkspace();
        setPreviewState('loading');
        setPreviewDetail('Booting Flutter sandbox…');
        onRunStatus?.('loading', 'Booting Flutter sandbox…');
        setIframeKey((k) => k + 1);
        return;
      }

      // Mode 2: Official DartPad Embed fallback
      if (mode === 'embed') {
        if (forceReload || !dartPadReadyRef.current) {
          dartPadReadyRef.current = false;
          setPreviewState('loading');
          setPreviewDetail('Loading DartPad…');
          onRunStatus?.('loading', 'Loading DartPad…');
          setIframeKey((k) => k + 1);
          return;
        }
        pushCodeToDartPad(latestCodeRef.current);
        setPreviewState('ready');
        setPreviewDetail('');
        onRunStatus?.('ready');
        return;
      }

      // Mode 3: Custom dart_services compile server (Pure Webapp Preview)
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setPreviewState('loading');
      setPreviewDetail('Compiling via dart_services…');
      onRunStatus?.('loading', 'Compiling via dart_services…');
      onLog?.('info', `Compiling Flutter Web via ${compileUrl}…`);

      const res = await compileViaCustomDartServices(compileUrl, latestCodeRef.current, ac.signal);
      if (ac.signal.aborted) return;

      if (!res.ok || !res.compiledJs) {
        const errText = res.error ?? 'Flutter compilation failed.';
        setPreviewError(errText);
        setPreviewState('error');
        setPreviewDetail('');
        onLog?.('error', errText);
        onRunStatus?.('error', errText);
        return;
      }

      const payload = { compiledJs: res.compiledJs, modulesBaseUrl: res.modulesBaseUrl };
      if (customSandboxReadyRef.current && !forceReload) {
        pushBundleToCustomSandbox(payload);
      } else {
        customSandboxReadyRef.current = false;
        pendingDdcRef.current = payload;
        setIframeKey((k) => k + 1);
      }
    },
    [
      compileUrl,
      mode,
      onLog,
      onRunStatus,
      pushBundleToCustomSandbox,
      pushCodeToDartPad,
      teardownSdkWorkspace,
    ],
  );

  // Trigger run whenever parent increments runVersion
  const lastRunVersionRef = useRef(0);
  useEffect(() => {
    if (runVersion > 0 && runVersion !== lastRunVersionRef.current) {
      lastRunVersionRef.current = runVersion;
      void runFlutterPreview(false);
    }
  }, [runVersion, runFlutterPreview]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      teardownSdkWorkspace();
    };
  }, [teardownSdkWorkspace]);

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedSdk = draftSdkUrl.trim();
    const trimmedCompile = draftCompileUrl.trim();

    let nextSdk = '';
    if (trimmedSdk) {
      const normalized = normalizeFlutterSdkUrl(trimmedSdk);
      if (!normalized) {
        setConfigError('SDK URL must be a relative path (e.g. dartpad/flutter), https://…, or http://localhost:…');
        return;
      }
      nextSdk = normalized;
    }

    let nextCompile = '';
    if (trimmedCompile) {
      const normalized = normalizeFlutterCompileUrl(trimmedCompile);
      if (!normalized) {
        setConfigError('dart_services URL must use https://… or http://localhost:…');
        return;
      }
      nextCompile = normalized;
    }

    saveFlutterSdkUrl(nextSdk);
    saveFlutterCompileUrl(nextCompile);
    setSdkUrl(nextSdk);
    setCompileUrl(nextCompile);
    setDraftSdkUrl(nextSdk);
    setDraftCompileUrl(nextCompile);
    setConfigError(null);
    setConfigOpen(false);
    teardownSdkWorkspace();
    dartPadReadyRef.current = false;
    customSandboxReadyRef.current = false;
    setPreviewError(null);
    setIframeKey((k) => k + 1);
  };

  const embedUrl = buildDartPadEmbedUrl(theme);
  const customSandboxUrl = resolveAppAssetUrl('sandbox-flutter.html');
  const sdkSandboxSrcdoc = sdkUrl ? buildDartPadSandboxSrcdoc(sdkUrl) : '';

  const modeBadgeLabel =
    mode === 'sdk'
      ? 'Browser Wasm SDK'
      : mode === 'custom'
        ? 'Custom dart_services'
        : 'DartPad Embed';

  return (
    <div className="flex flex-1 min-h-0 flex-col bg-[var(--bg-canvas-default)]">
      {/* Compact Flutter Web Preview Control Bar */}
      <div className="flex flex-wrap shrink-0 items-center justify-between gap-1 sm:gap-1.5 border-b border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)] px-2 sm:px-3 py-1.5 text-[11px] sm:text-[11.5px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Badge variant={isPurePreview ? 'done' : 'default'} className="font-mono text-[10px] sm:text-[10.5px] shrink-0">
            {modeBadgeLabel}
          </Badge>
          {previewState === 'loading' && (
            <span className="inline-flex items-center gap-1 text-[var(--fg-muted)] truncate">
              <Loader2 className="h-3 w-3 animate-spin text-[var(--accent-fg)] shrink-0" aria-hidden="true" />
              <span className="truncate">{previewDetail || 'Compiling…'}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="default"
                size="sm"
                onClick={() => void runFlutterPreview(mode !== 'sdk')}
                aria-label={mode === 'sdk' ? 'Hot Restart Flutter preview' : 'Sync Flutter preview'}
                className="h-[24px] px-1.5 sm:px-2 text-[11px] gap-1"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span className="hidden sm:inline">{mode === 'sdk' ? 'Hot Restart' : 'Sync'}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {mode === 'sdk'
                ? 'Hot-restart Flutter app in browser sandbox'
                : 'Re-sync & reload Flutter Web preview'}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={configOpen || isPurePreview ? 'toggle' : 'ghost'}
                size="icon"
                aria-pressed={configOpen}
                onClick={() => {
                  setDraftSdkUrl(sdkUrl);
                  setDraftCompileUrl(compileUrl);
                  setConfigError(null);
                  setConfigOpen((v) => !v);
                }}
                aria-label="Configure Flutter Web runtime"
                className="h-[24px] w-[24px]"
              >
                <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Configure Browser Wasm SDK / dart_services URL</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" asChild className="h-[24px] w-[24px]">
                <a
                  href="https://dartpad.dev"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open DartPad in new tab"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Open DartPad in new tab</TooltipContent>
          </Tooltip>

          {onClose && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  data-testid="flutter-preview-close"
                  onClick={onClose}
                  aria-label="Close Flutter preview"
                  className="h-[24px] w-[24px]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Close preview</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Flutter Runtime Settings Drawer */}
      {configOpen && (
        <form
          onSubmit={handleSaveConfig}
          className="flex flex-col gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2.5 text-[12px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--fg-default)]">
              <Cpu className="h-3.5 w-3.5 text-[var(--accent-fg)]" aria-hidden="true" />
              <span>Flutter Web Runtime (Pure Preview, no duplicate editor)</span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setConfigOpen(false)}
              aria-label="Close Flutter runtime settings"
              className="h-[20px] w-[20px]"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </Button>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-[var(--fg-muted)]">
              1. Browser Wasm SDK URL (zero-backend, pure Webapp preview)
            </label>
            <Input
              value={draftSdkUrl}
              onChange={(e) => {
                setDraftSdkUrl(e.target.value);
                setConfigError(null);
              }}
              placeholder="https://your-bucket.r2.dev/dartpad/flutter (contains worker.js & sdk.tar)"
              aria-label="DartPad SDK static bundle URL"
              className="h-[28px] font-mono text-[11.5px]"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--fg-muted)]">
              <Server className="h-3 w-3" aria-hidden="true" />
              <span>2. Or Custom dart_services API URL (optional)</span>
            </label>
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
              <Input
                value={draftCompileUrl}
                onChange={(e) => {
                  setDraftCompileUrl(e.target.value);
                  setConfigError(null);
                }}
                placeholder="https://your-dart-services.run.app"
                aria-label="Custom dart_services compile server URL"
                className="h-[28px] flex-1 font-mono text-[11.5px]"
              />
              <Button type="submit" variant="accent" size="sm" className="h-[28px] px-2.5 text-[11.5px] shrink-0">
                Save
              </Button>
            </div>
          </div>

          {configError ? (
            <p className="text-[11px] text-[var(--danger-fg)]">{configError}</p>
          ) : (
            <p className="text-[11px] text-[var(--fg-muted)]">
              Leave both blank to use the default <code className="font-mono">dartpad.dev</code>{' '}
              embed. Host static DartPad SDK assets via{' '}
              <code className="font-mono">scripts/build-flutter-sdk.sh</code> for pure Webapp
              preview.
            </p>
          )}
        </form>
      )}

      {/* Compile / runtime error banner */}
      {previewError && (
        <div
          role="alert"
          className="flex items-start gap-2 border-b border-[var(--danger-muted)] bg-[var(--danger-subtle)] px-3 py-2 text-[12px] text-[var(--danger-fg)]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <pre className="m-0 flex-1 whitespace-pre-wrap break-words font-mono text-[11.5px]">
            {previewError}
          </pre>
        </div>
      )}

      {/* Preview Canvas */}
      {runVersion === 0 && previewState === 'idle' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-[13.5px] font-medium text-[var(--fg-default)]">
            Flutter Web Live Preview
          </p>
          <p className="max-w-[40ch] text-[12.5px] text-[var(--fg-muted)]">
            Click <strong>Run</strong> (or press <kbd className="primer-kbd">Ctrl/⌘+Enter</kbd>) to
            render your Flutter Material app via{' '}
            {mode === 'sdk'
              ? 'the browser-side DartPad Wasm SDK'
              : mode === 'custom'
                ? 'your custom dart_services server'
                : 'DartPad Embed'}
            .
          </p>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void runFlutterPreview(true)}
            className="gap-1.5"
          >
            <Play className="h-3 w-3 fill-current" aria-hidden="true" />
            <span>Launch Flutter Preview</span>
          </Button>
        </div>
      ) : (
        <div className="relative flex-1 min-h-0">
          {mode === 'sdk' ? (
            <iframe
              key={`sdk-${sdkUrl}-${iframeKey}`}
              ref={iframeRef}
              title="Flutter Web Live Preview"
              srcDoc={sdkSandboxSrcdoc}
              sandbox="allow-scripts allow-same-origin"
              className="h-full w-full border-0 bg-[var(--bg-canvas-default)]"
            />
          ) : (
            <iframe
              key={`${mode}-${theme}-${iframeKey}`}
              ref={iframeRef}
              title="Flutter Web Live Preview"
              src={mode === 'custom' ? customSandboxUrl : embedUrl}
              allow="clipboard-read; clipboard-write"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
              onLoad={() => {
                if (mode === 'embed') {
                  // Push source code on load (and again if DartPad emits 'ready')
                  window.setTimeout(() => {
                    pushCodeToDartPad(latestCodeRef.current);
                    setPreviewState('ready');
                    setPreviewDetail('');
                    onRunStatus?.('ready');
                  }, 400);
                }
              }}
              className="h-full w-full border-0 bg-[var(--bg-canvas-default)]"
            />
          )}
        </div>
      )}
    </div>
  );
}
