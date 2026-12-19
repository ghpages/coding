import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import type { ThemeMode } from '@/types';

interface MermaidBlockPreviewProps {
  chart: string;
  emptyLabel?: string;
  errorLabel?: string;
  renderingLabel?: string;
}

export function isMermaidLanguageTag(raw?: string | null): boolean {
  if (!raw) return false;
  const norm = raw.trim().toLowerCase();
  return norm === 'mermaid' || norm === 'mmd';
}

function getDocumentTheme(): ThemeMode {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function buildPrimerMermaidVariables(theme: ThemeMode) {
  if (theme === 'dark') {
    return {
      darkMode: true,
      background: '#0d1117',
      mainBkg: '#161b22',
      secondBkg: '#161b22',
      primaryColor: '#161b22',
      primaryBorderColor: '#30363d',
      primaryTextColor: '#e6edf3',
      secondaryColor: '#0d1117',
      secondaryBorderColor: '#4493f8',
      secondaryTextColor: '#e6edf3',
      tertiaryColor: '#161b22',
      tertiaryBorderColor: '#30363d',
      tertiaryTextColor: '#8b949e',
      clusterBkg: '#161b22',
      clusterBorder: '#30363d',
      lineColor: '#4493f8',
      edgeLabelBackground: '#0d1117',
      textColor: '#e6edf3',
      fontFamily:
        '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
      fontSize: '13px',
    };
  }

  return {
    darkMode: false,
    background: '#ffffff',
    mainBkg: '#f6f8fa',
    secondBkg: '#f6f8fa',
    primaryColor: '#f6f8fa',
    primaryBorderColor: '#d1d9e0',
    primaryTextColor: '#1f2328',
    secondaryColor: '#ffffff',
    secondaryBorderColor: '#0969da',
    secondaryTextColor: '#1f2328',
    tertiaryColor: '#f6f8fa',
    tertiaryBorderColor: '#d1d9e0',
    tertiaryTextColor: '#59636e',
    clusterBkg: '#f6f8fa',
    clusterBorder: '#d1d9e0',
    lineColor: '#0969da',
    edgeLabelBackground: '#ffffff',
    textColor: '#1f2328',
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
    fontSize: '13px',
  };
}

let mermaidRenderSeq = 0;

export function MermaidBlockPreview({
  chart,
  emptyLabel = 'Empty Mermaid diagram',
  errorLabel = 'Mermaid syntax error',
  renderingLabel = 'Rendering diagram…',
}: MermaidBlockPreviewProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [theme, setTheme] = useState<ThemeMode>(getDocumentTheme);
  const [svg, setSvg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(chart.trim()));
  const hasRenderedOnceRef = useRef(false);

  // Stay in sync when user toggles Primer Light / Dark theme
  useEffect(() => {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
    const obs = new MutationObserver(() => {
      setTheme(getDocumentTheme());
    });
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const trimmed = chart.trim();
    if (!trimmed) {
      setSvg(null);
      setErrorMsg(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const delayMs = hasRenderedOnceRef.current ? 180 : 0;

    const timer = window.setTimeout(() => {
      if (!svg) setLoading(true);
      void (async () => {
        const renderId = `md-mermaid-${reactId}-${++mermaidRenderSeq}`;
        try {
          const mermaid = (await import('mermaid')).default;
          if (cancelled) return;
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            suppressErrorRendering: true,
            theme: 'base',
            themeVariables: buildPrimerMermaidVariables(theme),
            flowchart: {
              htmlLabels: false,
              useMaxWidth: true,
              curve: 'basis',
              padding: 14,
              nodeSpacing: 34,
              rankSpacing: 46,
            },
          });
          const result = await mermaid.render(renderId, trimmed);
          if (!cancelled) {
            hasRenderedOnceRef.current = true;
            setSvg(result.svg);
            setErrorMsg(null);
            setLoading(false);
          }
        } catch (err) {
          // Clean up any orphan error container Mermaid may inject on parse failure
          document.getElementById(`d${renderId}`)?.remove();
          document.getElementById(renderId)?.remove();
          if (!cancelled) {
            const rawMsg = err instanceof Error ? err.message : String(err);
            setErrorMsg(rawMsg.split('\n')[0]?.slice(0, 180) || errorLabel);
            setLoading(false);
          }
        }
      })();
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, reactId, theme]);

  if (!chart.trim()) {
    return (
      <div
        data-testid="mermaid-preview-empty"
        className="flex items-center justify-center bg-[var(--bg-canvas-default)] px-4 py-8 text-[12.5px] text-[var(--fg-subtle)]"
      >
        {emptyLabel}
      </div>
    );
  }

  return (
    <div
      data-testid="mermaid-diagram-preview"
      className="relative bg-[var(--bg-canvas-default)]"
    >
      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-1.5 border-b border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-3 py-1.5 text-[11.5px] text-[var(--attention-fg)]"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate font-mono">{errorMsg}</span>
        </div>
      )}

      {svg ? (
        <div
          role="img"
          aria-label="Mermaid diagram preview"
          className="mermaid-diagram flex justify-center overflow-x-auto p-4 [&>svg]:max-w-full [&>svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-[12.5px] text-[var(--fg-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-fg)]" aria-hidden="true" />
          <span>{renderingLabel}</span>
        </div>
      ) : (
        <pre className="m-0 overflow-x-auto bg-transparent p-3.5 font-mono text-[12px] leading-[1.55] text-[var(--fg-muted)]">
          {chart}
        </pre>
      )}
    </div>
  );
}
