import { useEffect, useId, useState } from 'react';
import type { ThemeMode } from '@/types';

interface MermaidDiagramProps {
  chart: string;
  theme: ThemeMode;
  ariaLabel: string;
}

function buildPrimerThemeVariables(theme: ThemeMode) {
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
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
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
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
    fontSize: '13px',
  };
}

let renderCounter = 0;

export function MermaidDiagram({ chart, theme, ariaLabel }: MermaidDiagramProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);

    const renderDiagram = async () => {
      try {
        const mermaid = (await import('mermaid')).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'base',
          themeVariables: buildPrimerThemeVariables(theme),
          flowchart: {
            htmlLabels: false,
            useMaxWidth: true,
            curve: 'basis',
            padding: 14,
            nodeSpacing: 34,
            rankSpacing: 46,
          },
        });
        const renderId = `mermaid-${reactId}-${++renderCounter}`;
        const result = await mermaid.render(renderId, chart);
        if (!cancelled) {
          setSvg(result.svg);
        }
      } catch {
        if (!cancelled) {
          setFailed(true);
        }
      }
    };

    void renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [chart, reactId, theme]);

  if (failed) {
    return (
      <pre className="m-0 overflow-x-auto bg-[var(--bg-canvas-default)] p-3.5 font-mono text-[11.5px] leading-[1.55] text-[var(--fg-default)]">
        {chart}
      </pre>
    );
  }

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className="mermaid-diagram overflow-x-auto bg-[var(--bg-canvas-default)] p-4 flex justify-center [&>svg]:max-w-full [&>svg]:h-auto"
    >
      {svg ? (
        <div
          className="w-full flex justify-center [&>svg]:max-w-full [&>svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="py-10 text-[12.5px] text-[var(--fg-muted)]">Rendering diagram…</div>
      )}
    </div>
  );
}
