import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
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
  normalizeFlutterCompileUrl,
  saveFlutterCompileUrl,
} from '@/lib/flutterPreview';
import { resolveAppAssetUrl } from '@/lib/snapshot';
import type { ConsoleLevel, ThemeMode } from '@/types';

interface FlutterPreviewPaneProps {
  code: string;
  theme: ThemeMode;
  runVersion: number;
  onLog?: (level: ConsoleLevel, text: string) => void;
  onRunStatus?: (state: 'loading' | 'running' | 'ready' | 'error', detail?: string) => void;
  onClose?: () => void;
}

export function FlutterPreviewPane({
  code,
  theme,
  runVersion,
  onLog,
  onRunStatus,
  onClose,
}: FlutterPreviewPaneProps) {
  const [compileUrl, setCompileUrl] = useState<string>(() => getSavedFlutterCompileUrl());
  const [configOpen, setConfigOpen] = useState(false);
  const [draftUrl, setDraftUrl] = useState<string>(() => getSavedFlutterCompileUrl());
  const [configError, setConfigError] = useState<string | null>(null);
  const [iframeKey, setIframeKey] = useState(0);
  const [previewState, setPreviewState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [previewError, setPreviewError] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const dartPadReadyRef = useRef(false);
  const customSandboxReadyRef = useRef(false);
  const pendingDdcRef = useRef<{ compiledJs: string; modulesBaseUrl?: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const latestCodeRef = useRef(code);
  latestCodeRef.current = code;

  const isCustomMode = Boolean(compileUrl);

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

  // Listen for ready / log messages from either DartPad embed or custom sandbox iframe
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin === DARTPAD_EMBED_ORIGIN && !isCustomMode) {
        const data = ev.data as { type?: string } | null;
        if (data?.type === 'ready') {
          dartPadReadyRef.current = true;
          pushCodeToDartPad(latestCodeRef.current);
          setPreviewState('ready');
          onRunStatus?.('ready');
        }
        return;
      }

      const data = ev.data as {
        source?: string;
        type?: string;
        level?: ConsoleLevel;
        text?: string;
        ok?: boolean;
      } | null;
      if (data?.source === 'coding-pages-flutter-sandbox' && isCustomMode) {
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
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [isCustomMode, onLog, onRunStatus, pushBundleToCustomSandbox, pushCodeToDartPad]);

  const runFlutterPreview = useCallback(
    async (forceReloadIframe = false) => {
      abortRef.current?.abort();
      setPreviewError(null);

      if (!isCustomMode) {
        setPreviewState('loading');
        onRunStatus?.('running', 'Syncing with DartPad Flutter preview…');
        if (forceReloadIframe || !dartPadReadyRef.current) {
          dartPadReadyRef.current = false;
          setIframeKey((k) => k + 1);
        } else {
          pushCodeToDartPad(latestCodeRef.current);
          setPreviewState('ready');
          onRunStatus?.('ready');
        }
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setPreviewState('loading');
      onRunStatus?.('running', 'Compiling Flutter Web via custom dart_services…');

      const result = await compileViaCustomDartServices(
        compileUrl,
        latestCodeRef.current,
        controller.signal,
      );
      if (controller.signal.aborted) return;

      if (!result.ok || !result.compiledJs) {
        const errText = result.error ?? 'Flutter compilation failed.';
        setPreviewState('error');
        setPreviewError(errText);
        onLog?.('error', errText);
        onRunStatus?.('error', errText);
        return;
      }

      pendingDdcRef.current = {
        compiledJs: result.compiledJs,
        modulesBaseUrl: result.modulesBaseUrl,
      };
      customSandboxReadyRef.current = false;
      setIframeKey((k) => k + 1);
    },
    [compileUrl, isCustomMode, onLog, onRunStatus, pushCodeToDartPad],
  );

  // Trigger preview whenever user clicks Run (runVersion > 0)
  useEffect(() => {
    if (runVersion === 0) return;
    void runFlutterPreview(false);
  }, [runVersion, runFlutterPreview]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleSaveServerUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftUrl.trim();
    if (!trimmed) {
      saveFlutterCompileUrl('');
      setCompileUrl('');
      setConfigError(null);
      setConfigOpen(false);
      dartPadReadyRef.current = false;
      setIframeKey((k) => k + 1);
      return;
    }
    const normalized = normalizeFlutterCompileUrl(trimmed);
    if (!normalized) {
      setConfigError('Use https://… or http://localhost:… for dart_services');
      return;
    }
    saveFlutterCompileUrl(normalized);
    setCompileUrl(normalized);
    setDraftUrl(normalized);
    setConfigError(null);
    setConfigOpen(false);
    void runFlutterPreview(true);
  };

  const embedUrl = buildDartPadEmbedUrl(theme);
  const customSandboxUrl = resolveAppAssetUrl('sandbox-flutter.html');

  return (
    <div className="flex flex-1 min-h-0 flex-col bg-[var(--bg-canvas-default)]">
      {/* Compact Flutter Web Preview Control Bar */}
      <div className="flex flex-wrap shrink-0 items-center justify-between gap-1.5 border-b border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)] px-3 py-1.5 text-[11.5px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Badge variant={isCustomMode ? 'done' : 'default'} className="font-mono text-[10.5px]">
            {isCustomMode ? 'Custom dart_services' : 'DartPad Embed'}
          </Badge>
          {previewState === 'loading' && (
            <span className="inline-flex items-center gap-1 text-[var(--fg-muted)]">
              <Loader2 className="h-3 w-3 animate-spin text-[var(--accent-fg)]" aria-hidden="true" />
              <span>Compiling…</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="default"
                size="sm"
                onClick={() => void runFlutterPreview(true)}
                className="h-[24px] px-2 text-[11px] gap-1"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Sync</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Re-sync &amp; reload Flutter Web preview</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={configOpen || isCustomMode ? 'toggle' : 'ghost'}
                size="icon"
                aria-pressed={configOpen}
                onClick={() => {
                  setDraftUrl(compileUrl);
                  setConfigError(null);
                  setConfigOpen((v) => !v);
                }}
                aria-label="Configure custom Flutter compile server"
                className="h-[24px] w-[24px]"
              >
                <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Configure custom dart_services compile server</TooltipContent>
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

      {/* Optional Custom dart_services Server Config Drawer */}
      {configOpen && (
        <form
          onSubmit={handleSaveServerUrl}
          className="flex flex-col gap-1.5 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2 text-[12px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--fg-default)]">
              <Server className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
              <span>Custom dart_services URL (optional)</span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setConfigOpen(false)}
              aria-label="Close server settings"
              className="h-[20px] w-[20px]"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </Button>
          </div>
          <div className="flex items-center gap-1.5">
            <Input
              value={draftUrl}
              onChange={(e) => {
                setDraftUrl(e.target.value);
                setConfigError(null);
              }}
              placeholder="Leave blank for DartPad Embed, or https://your-dart-services.run.app"
              aria-label="Custom dart_services compile server URL"
              className="h-[28px] flex-1 font-mono text-[11.5px]"
            />
            <Button type="submit" variant="accent" size="sm" className="h-[28px] px-2.5 text-[11.5px]">
              Save
            </Button>
          </div>
          {configError ? (
            <p className="text-[11px] text-[var(--danger-fg)]">{configError}</p>
          ) : (
            <p className="text-[11px] text-[var(--fg-muted)]">
              Default uses official <code className="font-mono">dartpad.dev</code> embed. Set a
              self-hosted <code className="font-mono">dart_services</code> URL to compile &amp; run
              in an isolated local sandbox.
            </p>
          )}
        </form>
      )}

      {/* Compile error banner */}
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
            {isCustomMode ? 'your custom dart_services server' : 'DartPad Embed'}.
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
          <iframe
            key={`${isCustomMode ? 'custom' : 'dartpad'}-${theme}-${iframeKey}`}
            ref={iframeRef}
            title="Flutter Web Live Preview"
            src={isCustomMode ? customSandboxUrl : embedUrl}
            allow="clipboard-read; clipboard-write"
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
            onLoad={() => {
              if (!isCustomMode) {
                // Push source code on load (and again if DartPad emits 'ready')
                window.setTimeout(() => {
                  pushCodeToDartPad(latestCodeRef.current);
                  setPreviewState('ready');
                  onRunStatus?.('ready');
                }, 400);
              }
            }}
            className="h-full w-full border-0 bg-[var(--bg-canvas-default)]"
          />
        </div>
      )}
    </div>
  );
}
