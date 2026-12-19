import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import {
  Check,
  CheckCircle2,
  Code2,
  Columns2,
  Copy,
  Eye,
  Loader2,
  Play,
  ShieldAlert,
  Square,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import {
  MermaidBlockPreview,
  isMermaidLanguageTag,
} from '@/components/markdown/MermaidBlockPreview';
import { useI18n } from '@/hooks/useI18n';
import {
  isExternalLangConfirmed,
  markExternalLangConfirmed,
} from '@/hooks/useRuntimeExecution';
import { copyText } from '@/lib/clipboard';
import { LANGUAGE_META } from '@/lib/defaults';
import { isPureFlutterPreviewMode } from '@/lib/flutterPreview';
import { parseRoomFromLocation } from '@/lib/snapshot';
import {
  CODE_BLOCK_LANGUAGES,
  ensureHighlightLanguage,
  markdownLowlight,
  resolveHighlightLanguage,
  resolveRunnableCodeBlockLanguage,
  type RunnableCodeLanguage,
} from '@/lib/syntaxHighlight';
import {
  runMarkdownCodeBlock,
  type CodeBlockRunHandle,
} from '@/runtime/codeBlockRunner';
import type { ConsoleLevel, ThemeMode } from '@/types';

const LazyFlutterPreviewPane = lazy(() =>
  import('@/components/FlutterPreviewPane').then((m) => ({
    default: m.FlutterPreviewPane,
  })),
);

function getDocumentTheme(): ThemeMode {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

type MermaidViewMode = 'preview' | 'split' | 'code';
type FlutterViewMode = 'code' | 'preview';
type BlockRunStatus = 'idle' | 'running' | 'ok' | 'error' | 'aborted';

interface BlockOutputEntry {
  id: number;
  level: ConsoleLevel;
  text: string;
}

const MAX_BLOCK_OUTPUT_ENTRIES = 200;

function resolveCurrentRoomScope(): string {
  if (typeof window === 'undefined') return 'local';
  return parseRoomFromLocation(window.location.pathname, window.location.search) ?? 'local';
}

function CodeBlockNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [copiedOutput, setCopiedOutput] = useState(false);
  const rawLang = typeof node.attrs.language === 'string' ? node.attrs.language : '';
  const isMermaid = isMermaidLanguageTag(rawLang);
  const isFlutter = rawLang.trim().toLowerCase() === 'flutter';
  const canonical = isMermaid
    ? 'mermaid'
    : (resolveHighlightLanguage(rawLang) ?? (rawLang.trim().toLowerCase() || 'plaintext'));
  const selectValue = isFlutter ? 'flutter' : canonical;
  const runnableLang: RunnableCodeLanguage | null = isMermaid
    ? null
    : resolveRunnableCodeBlockLanguage(rawLang || canonical);
  const readOnly = !editor.isEditable;
  const [mermaidView, setMermaidView] = useState<MermaidViewMode>(() =>
    node.textContent.trim().length > 0 ? 'preview' : 'split',
  );

  // Per-block inline execution state
  const [runStatus, setRunStatus] = useState<BlockRunStatus>('idle');
  const [runDetail, setRunDetail] = useState('');
  const [runDurationMs, setRunDurationMs] = useState<number | null>(null);
  const [outputEntries, setOutputEntries] = useState<BlockOutputEntry[]>([]);
  const [pendingExternalConfirm, setPendingExternalConfirm] =
    useState<RunnableCodeLanguage | null>(null);
  const [flutterPreviewOpen, setFlutterPreviewOpen] = useState(false);
  const [flutterView, setFlutterView] = useState<FlutterViewMode>('code');
  const [flutterPurePreview, setFlutterPurePreview] = useState<boolean>(() =>
    isPureFlutterPreviewMode(),
  );
  const [flutterRunVersion, setFlutterRunVersion] = useState(0);
  const [docTheme, setDocTheme] = useState<ThemeMode>(getDocumentTheme);
  const runHandleRef = useRef<CodeBlockRunHandle | null>(null);
  const entrySeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    if (!flutterPreviewOpen || typeof document === 'undefined') return;
    setDocTheme(getDocumentTheme());
    const observer = new MutationObserver(() => {
      setDocTheme(getDocumentTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, [flutterPreviewOpen]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runHandleRef.current?.stop();
      runHandleRef.current = null;
    };
  }, []);

  // Cancel active run & clear confirmation if language changes
  useEffect(() => {
    setPendingExternalConfirm(null);
    if (runnableLang !== 'flutter') {
      setFlutterPreviewOpen(false);
      setFlutterView('code');
    }
    if (runHandleRef.current) {
      runHandleRef.current.stop();
      runHandleRef.current = null;
    }
  }, [runnableLang]);

  useEffect(() => {
    if (!isMermaid || readOnly) return;
    // When a user inserts a fresh empty mermaid block, default to split so they can type immediately
    if (node.textContent.trim().length === 0 && mermaidView === 'preview') {
      setMermaidView('split');
    }
  }, [isMermaid, mermaidView, node.textContent, readOnly]);

  useEffect(() => {
    if (
      !canonical ||
      canonical === 'plaintext' ||
      canonical === 'mermaid' ||
      markdownLowlight.registered(canonical)
    ) {
      return;
    }
    let cancelled = false;
    void ensureHighlightLanguage(canonical).then((loaded) => {
      if (!cancelled && loaded && !editor.isDestroyed) {
        try {
          editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false));
        } catch {
          // ignore transient teardown
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [canonical, editor]);

  const hasOption = CODE_BLOCK_LANGUAGES.some((opt) => opt.value === selectValue);

  const handleCopy = async () => {
    const ok = await copyText(node.textContent);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  const executeBlockNow = (lang: RunnableCodeLanguage) => {
    const code = node.textContent;
    if (!code.trim()) return;
    setPendingExternalConfirm(null);

    if (lang === 'flutter') {
      setFlutterPreviewOpen(true);
      setFlutterView('preview');
      setFlutterRunVersion((v) => v + 1);
      return;
    }

    setOutputEntries([]);
    setRunDurationMs(null);
    setRunStatus('running');
    setRunDetail(LANGUAGE_META[lang].runtimeLabel);

    runHandleRef.current?.stop();
    runHandleRef.current = runMarkdownCodeBlock(lang, code, {
      onLog: (level, text) => {
        if (!mountedRef.current) return;
        setOutputEntries((prev) => {
          if (prev.length >= MAX_BLOCK_OUTPUT_ENTRIES) return prev;
          return [...prev, { id: ++entrySeqRef.current, level, text }];
        });
      },
      onClear: () => {
        if (!mountedRef.current) return;
        setOutputEntries([]);
      },
      onRuntimeState: (_state, detail) => {
        if (!mountedRef.current) return;
        if (detail) setRunDetail(detail);
      },
      onComplete: ({ ok, durationMs, aborted }) => {
        if (!mountedRef.current) return;
        runHandleRef.current = null;
        setRunDurationMs(durationMs);
        setRunStatus(aborted ? 'aborted' : ok ? 'ok' : 'error');
      },
    });
  };

  const handleRunClick = () => {
    if (!runnableLang || !node.textContent.trim()) return;
    const scope = resolveCurrentRoomScope();
    if (
      LANGUAGE_META[runnableLang].locality === 'external' &&
      !isExternalLangConfirmed(scope, runnableLang)
    ) {
      setPendingExternalConfirm(runnableLang);
      return;
    }
    executeBlockNow(runnableLang);
  };

  const handleConfirmExternal = () => {
    if (!pendingExternalConfirm) return;
    const lang = pendingExternalConfirm;
    markExternalLangConfirmed(resolveCurrentRoomScope(), lang);
    executeBlockNow(lang);
  };

  const handleStopClick = () => {
    runHandleRef.current?.stop();
    runHandleRef.current = null;
  };

  const handleClearOutput = () => {
    runHandleRef.current?.stop();
    runHandleRef.current = null;
    setOutputEntries([]);
    setRunStatus('idle');
    setRunDurationMs(null);
    setRunDetail('');
  };

  const handleCopyOutput = async () => {
    if (outputEntries.length === 0) return;
    const ok = await copyText(outputEntries.map((e) => e.text).join('\n'));
    if (ok) {
      setCopiedOutput(true);
      window.setTimeout(() => setCopiedOutput(false), 1600);
    }
  };

  const activeMermaidView: MermaidViewMode = readOnly ? 'preview' : mermaidView;
  const showFlutterPreview =
    flutterPreviewOpen && runnableLang === 'flutter' && flutterView === 'preview';
  const isFlutterSideBySide = showFlutterPreview && flutterPurePreview;
  const showCodeEditor =
    (!isMermaid || activeMermaidView !== 'preview') &&
    (!showFlutterPreview || flutterPurePreview);
  const showMermaidPreview = isMermaid && activeMermaidView !== 'code';
  const showOutputDrawer = runStatus !== 'idle' || outputEntries.length > 0;
  const hasCodeContent = node.textContent.trim().length > 0;
  const lineCount = Math.max(1, node.textContent.split('\n').length);

  return (
    <NodeViewWrapper
      data-mermaid-block={isMermaid ? 'true' : undefined}
      data-runnable-lang={runnableLang ?? undefined}
      className="markdown-code-block group relative my-4 overflow-hidden rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)]"
    >
      <div
        contentEditable={false}
        onMouseDown={(e) => e.stopPropagation()}
        className="flex min-h-[34px] sm:min-h-[32px] flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 sm:gap-2 border-b border-[var(--border-muted)] bg-[var(--bg-canvas-inset)] px-2 sm:px-2.5 py-1 sm:py-0 select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          {readOnly ? (
            <span className="font-mono text-[11px] font-medium text-[var(--fg-muted)]">
              {isMermaid ? 'Mermaid' : isFlutter ? 'Flutter' : rawLang || 'plaintext'}
            </span>
          ) : (
            <select
              aria-label="Code block language"
              value={selectValue}
              onChange={(e) => {
                const next = e.target.value;
                updateAttributes({ language: next === 'plaintext' ? null : next });
              }}
              className="h-[22px] max-w-[112px] sm:max-w-[140px] rounded-[4px] border border-transparent bg-transparent px-1 font-mono text-[11px] font-medium text-[var(--fg-muted)] hover:border-[var(--border-default)] hover:bg-[var(--control-bg)] hover:text-[var(--fg-default)] focus:border-[var(--accent-fg)] focus:outline-none cursor-pointer"
            >
              {!hasOption && rawLang && <option value={selectValue}>{rawLang}</option>}
              {CODE_BLOCK_LANGUAGES.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isMermaid && !readOnly && (
            <div
              role="group"
              aria-label="Mermaid view mode"
              className="inline-flex h-[22px] items-center rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] p-0.5 text-[10.5px]"
            >
              <button
                type="button"
                aria-pressed={activeMermaidView === 'preview'}
                onClick={() => setMermaidView('preview')}
                className={`inline-flex h-[18px] items-center gap-1 rounded-[3px] px-1.5 font-sans font-medium cursor-pointer transition-colors ${
                  activeMermaidView === 'preview'
                    ? 'bg-[var(--accent-subtle)] text-[var(--accent-fg)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                }`}
              >
                <Eye className="h-3 w-3" aria-hidden="true" />
                <span>{t('mermaid.preview')}</span>
              </button>
              <button
                type="button"
                aria-pressed={activeMermaidView === 'split'}
                onClick={() => setMermaidView('split')}
                className={`inline-flex h-[18px] items-center gap-1 rounded-[3px] px-1.5 font-sans font-medium cursor-pointer transition-colors ${
                  activeMermaidView === 'split'
                    ? 'bg-[var(--accent-subtle)] text-[var(--accent-fg)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                }`}
              >
                <Columns2 className="h-3 w-3" aria-hidden="true" />
                <span>{t('mermaid.split')}</span>
              </button>
              <button
                type="button"
                aria-pressed={activeMermaidView === 'code'}
                onClick={() => setMermaidView('code')}
                className={`inline-flex h-[18px] items-center gap-1 rounded-[3px] px-1.5 font-sans font-medium cursor-pointer transition-colors ${
                  activeMermaidView === 'code'
                    ? 'bg-[var(--accent-subtle)] text-[var(--accent-fg)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                }`}
              >
                <Code2 className="h-3 w-3" aria-hidden="true" />
                <span>{t('mermaid.code')}</span>
              </button>
            </div>
          )}

          {flutterPreviewOpen && runnableLang === 'flutter' && !flutterPurePreview && (
            <div
              role="group"
              aria-label="Flutter view mode"
              className="inline-flex h-[22px] items-center rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] p-0.5 text-[10.5px]"
            >
              <button
                type="button"
                aria-pressed={flutterView === 'preview'}
                onClick={() => setFlutterView('preview')}
                className={`inline-flex h-[18px] items-center gap-1 rounded-[3px] px-1.5 font-sans font-medium cursor-pointer transition-colors ${
                  flutterView === 'preview'
                    ? 'bg-[var(--accent-subtle)] text-[var(--accent-fg)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                }`}
              >
                <Eye className="h-3 w-3" aria-hidden="true" />
                <span>{t('mermaid.preview')}</span>
              </button>
              <button
                type="button"
                aria-pressed={flutterView === 'code'}
                onClick={() => setFlutterView('code')}
                className={`inline-flex h-[18px] items-center gap-1 rounded-[3px] px-1.5 font-sans font-medium cursor-pointer transition-colors ${
                  flutterView === 'code'
                    ? 'bg-[var(--accent-subtle)] text-[var(--accent-fg)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                }`}
              >
                <Code2 className="h-3 w-3" aria-hidden="true" />
                <span>{t('mermaid.code')}</span>
              </button>
            </div>
          )}

          {runnableLang &&
            (runStatus === 'running' ? (
              <button
                type="button"
                data-testid="code-block-stop"
                onClick={handleStopClick}
                aria-label={`${t('codeBlock.stop')} ${LANGUAGE_META[runnableLang].label}`}
                className="inline-flex h-[22px] items-center gap-1 rounded-[4px] border border-[var(--danger-muted)] bg-[var(--danger-subtle)] px-1.5 font-sans text-[11px] font-medium text-[var(--danger-fg)] hover:brightness-110 cursor-pointer transition-colors"
              >
                <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                <span>{t('codeBlock.stop')}</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="code-block-run"
                onClick={handleRunClick}
                disabled={!hasCodeContent}
                aria-label={`${t('codeBlock.run')} ${LANGUAGE_META[runnableLang].label}`}
                title={`${t('codeBlock.run')} (${LANGUAGE_META[runnableLang].runtimeLabel})`}
                className="inline-flex h-[22px] items-center gap-1 rounded-[4px] border border-[var(--success-muted)] bg-[var(--success-subtle)] px-1.5 font-sans text-[11px] font-medium text-[var(--success-fg)] hover:bg-[var(--success-emphasis)] hover:text-white disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
              >
                <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                <span>{t('codeBlock.run')}</span>
              </button>
            ))}

          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copy code block"
            className="inline-flex h-[22px] items-center gap-1 rounded-[4px] px-1.5 font-sans text-[11px] text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-[var(--success-fg)]" />
                <span className="hidden sm:inline text-[var(--success-fg)]">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span className="hidden sm:inline">Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {pendingExternalConfirm && (
        <div
          contentEditable={false}
          onMouseDown={(e) => e.stopPropagation()}
          role="alertdialog"
          aria-label="Confirm external code execution"
          data-testid="code-block-external-confirm"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-3 py-2 text-[11.5px] text-[var(--fg-default)] select-none"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <ShieldAlert
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--attention-fg)]"
              aria-hidden="true"
            />
            <span className="leading-[1.45]">
              {LANGUAGE_META[pendingExternalConfirm].privacySummary}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setPendingExternalConfirm(null)}
              className="inline-flex h-[24px] items-center rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-2 text-[11px] font-medium text-[var(--fg-muted)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
            >
              {t('comments.cancel')}
            </button>
            <button
              type="button"
              data-testid="code-block-external-confirm-run"
              onClick={handleConfirmExternal}
              className="inline-flex h-[24px] items-center gap-1 rounded-[5px] bg-[var(--accent-emphasis)] px-2.5 text-[11px] font-semibold text-white hover:brightness-110 cursor-pointer transition-colors"
            >
              <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
              <span>{t('codeBlock.runExternal')}</span>
            </button>
          </div>
        </div>
      )}

      {showMermaidPreview && (
        <div
          contentEditable={false}
          onDoubleClick={() => {
            if (!readOnly && activeMermaidView === 'preview') {
              setMermaidView('split');
            }
          }}
          className={showCodeEditor ? 'border-b border-[var(--border-muted)]' : undefined}
        >
          <MermaidBlockPreview
            chart={node.textContent}
            emptyLabel={t('mermaid.empty')}
            errorLabel={t('mermaid.syntaxError')}
            renderingLabel={t('mermaid.rendering')}
          />
        </div>
      )}

      <div
        className={
          isFlutterSideBySide
            ? 'grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(340px,46%)]'
            : undefined
        }
      >
        <div
          className={`code-block-editor-pane flex min-w-0 ${
            isFlutterSideBySide
              ? 'max-h-[260px] overflow-y-auto md:max-h-[520px] md:border-r md:border-[var(--border-default)]'
              : ''
          } ${showCodeEditor ? '' : 'hidden'}`}
        >
          <div
            contentEditable={false}
            aria-hidden="true"
            data-testid="code-block-line-numbers"
            className="code-block-line-numbers hidden shrink-0 select-none border-r border-[var(--border-muted)] bg-[var(--bg-canvas-inset)]/50 px-1.5 sm:px-2.5 pt-3.5 sm:pt-5 pb-3 sm:pb-3.5 text-right font-mono text-[12px] sm:text-[13px] leading-[1.6] tabular-nums text-[var(--fg-subtle)]"
          >
            {Array.from({ length: lineCount }, (_, idx) => (
              <div key={idx}>{idx + 1}</div>
            ))}
          </div>
          <pre className="m-0 min-w-0 flex-1 overflow-x-auto bg-transparent px-2.5 sm:px-3.5 pt-3.5 sm:pt-5 pb-3 sm:pb-3.5 font-mono text-[12px] sm:text-[13px] leading-[1.6] text-[var(--fg-default)]">
            <NodeViewContent<'code'>
              as="code"
              className={canonical && canonical !== 'mermaid' ? `hljs language-${canonical}` : 'hljs'}
            />
          </pre>
        </div>

        {flutterPreviewOpen && runnableLang === 'flutter' && (
          <div
            contentEditable={false}
            onMouseDown={(e) => e.stopPropagation()}
            data-testid="code-block-flutter-preview"
            data-layout={isFlutterSideBySide ? 'side-by-side' : 'stacked'}
            className={`flex flex-col bg-[var(--bg-canvas-default)] ${
              isFlutterSideBySide
                ? 'h-[360px] sm:h-[440px] md:h-[520px] border-t border-[var(--border-default)] md:border-t-0'
                : 'h-[380px] sm:h-[460px]'
            } ${showFlutterPreview ? '' : 'hidden'}`}
          >
            <Suspense
              fallback={
                <div className="flex flex-1 items-center justify-center gap-2 text-[12px] text-[var(--fg-muted)]">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-fg)]" aria-hidden="true" />
                  <span>Loading Flutter preview…</span>
                </div>
              }
            >
              <LazyFlutterPreviewPane
                code={node.textContent}
                theme={docTheme}
                runVersion={flutterRunVersion}
                onPurePreviewModeChange={setFlutterPurePreview}
                onClose={() => {
                  setFlutterPreviewOpen(false);
                  setFlutterView('code');
                }}
              />
            </Suspense>
          </div>
        )}
      </div>

      {showOutputDrawer && (
        <div
          contentEditable={false}
          onMouseDown={(e) => e.stopPropagation()}
          data-testid="code-block-output"
          className="border-t border-[var(--border-default)] bg-[var(--bg-canvas-default)]"
        >
          <div className="flex h-[28px] items-center justify-between gap-2 border-b border-[var(--border-muted)] bg-[var(--bg-canvas-inset)] px-2.5 text-[11px] select-none">
            <div className="flex items-center gap-1.5 min-w-0">
              <Terminal className="h-3 w-3 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
              <span className="font-sans font-medium text-[var(--fg-muted)]">
                {t('codeBlock.output')}
              </span>
              {runStatus === 'running' && (
                <span className="inline-flex items-center gap-1 text-[var(--accent-fg)] truncate">
                  <Loader2 className="h-3 w-3 animate-spin shrink-0" aria-hidden="true" />
                  <span className="truncate">{runDetail}</span>
                </span>
              )}
              {runStatus === 'ok' && (
                <span className="inline-flex items-center gap-1 text-[var(--success-fg)] font-mono tabular-nums">
                  <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{runDurationMs !== null ? `${runDurationMs}ms` : 'OK'}</span>
                </span>
              )}
              {runStatus === 'error' && (
                <span className="inline-flex items-center gap-1 text-[var(--danger-fg)] font-mono tabular-nums">
                  <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{runDurationMs !== null ? `${runDurationMs}ms` : 'Error'}</span>
                </span>
              )}
              {runStatus === 'aborted' && (
                <span className="text-[var(--fg-subtle)]">{t('codeBlock.stopped')}</span>
              )}
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              {outputEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleCopyOutput()}
                  aria-label={t('codeBlock.copyOutput')}
                  title={t('codeBlock.copyOutput')}
                  className="inline-flex h-[20px] items-center gap-1 rounded-[4px] px-1.5 text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
                >
                  {copiedOutput ? (
                    <Check className="h-3 w-3 text-[var(--success-fg)]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                </button>
              )}
              <button
                type="button"
                data-testid="code-block-output-clear"
                onClick={handleClearOutput}
                aria-label={t('codeBlock.clearOutput')}
                title={t('codeBlock.clearOutput')}
                className="inline-flex h-[20px] w-[20px] items-center justify-center rounded-[4px] text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="max-h-[260px] overflow-auto px-3.5 py-2 font-mono text-[12px] leading-[1.55] select-text">
            {outputEntries.length > 0 ? (
              outputEntries.map((entry) => (
                <div
                  key={entry.id}
                  className={`whitespace-pre-wrap break-words py-0.5 ${
                    entry.level === 'error'
                      ? 'rounded-[3px] bg-[var(--danger-subtle)]/40 px-1.5 text-[var(--danger-fg)]'
                      : entry.level === 'warn'
                        ? 'rounded-[3px] bg-[var(--attention-subtle)]/40 px-1.5 text-[var(--attention-fg)]'
                        : entry.level === 'result'
                          ? 'text-[var(--accent-fg)]'
                          : entry.level === 'info' || entry.level === 'system'
                            ? 'text-[var(--fg-muted)]'
                            : 'text-[var(--fg-default)]'
                  }`}
                >
                  {entry.level === 'result' ? `← ${entry.text}` : entry.text}
                </div>
              ))
            ) : runStatus === 'running' ? (
              <div className="text-[var(--fg-subtle)]">{runDetail || '…'}</div>
            ) : (
              <div className="text-[var(--fg-subtle)]">{t('codeBlock.noOutput')}</div>
            )}
          </div>
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const HighlightedCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView);
  },
}).configure({
  lowlight: markdownLowlight,
  defaultLanguage: 'plaintext',
});
