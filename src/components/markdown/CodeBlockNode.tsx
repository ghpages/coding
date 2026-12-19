import { useEffect, useState } from 'react';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { Check, Code2, Columns2, Copy, Eye } from 'lucide-react';
import {
  MermaidBlockPreview,
  isMermaidLanguageTag,
} from '@/components/markdown/MermaidBlockPreview';
import { useI18n } from '@/hooks/useI18n';
import { copyText } from '@/lib/clipboard';
import {
  CODE_BLOCK_LANGUAGES,
  ensureHighlightLanguage,
  markdownLowlight,
  resolveHighlightLanguage,
} from '@/lib/syntaxHighlight';

type MermaidViewMode = 'preview' | 'split' | 'code';

function CodeBlockNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const rawLang = typeof node.attrs.language === 'string' ? node.attrs.language : '';
  const isMermaid = isMermaidLanguageTag(rawLang);
  const canonical = isMermaid
    ? 'mermaid'
    : (resolveHighlightLanguage(rawLang) ?? (rawLang.trim().toLowerCase() || 'plaintext'));
  const readOnly = !editor.isEditable;
  const [mermaidView, setMermaidView] = useState<MermaidViewMode>(() =>
    node.textContent.trim().length > 0 ? 'preview' : 'split',
  );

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

  const hasOption = CODE_BLOCK_LANGUAGES.some((opt) => opt.value === canonical);

  const handleCopy = async () => {
    const ok = await copyText(node.textContent);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  const activeMermaidView: MermaidViewMode = readOnly ? 'preview' : mermaidView;
  const showCodeEditor = !isMermaid || activeMermaidView !== 'preview';
  const showMermaidPreview = isMermaid && activeMermaidView !== 'code';

  return (
    <NodeViewWrapper
      data-mermaid-block={isMermaid ? 'true' : undefined}
      className="markdown-code-block group relative my-4 overflow-hidden rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)]"
    >
      <div
        contentEditable={false}
        className="flex h-[32px] items-center justify-between gap-2 border-b border-[var(--border-muted)] bg-[var(--bg-canvas-inset)] px-2.5 select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          {readOnly ? (
            <span className="font-mono text-[11px] font-medium text-[var(--fg-muted)]">
              {isMermaid ? 'Mermaid' : rawLang || 'plaintext'}
            </span>
          ) : (
            <select
              aria-label="Code block language"
              value={canonical}
              onChange={(e) => {
                const next = e.target.value;
                updateAttributes({ language: next === 'plaintext' ? null : next });
              }}
              className="h-[22px] max-w-[140px] rounded-[4px] border border-transparent bg-transparent px-1 font-mono text-[11px] font-medium text-[var(--fg-muted)] hover:border-[var(--border-default)] hover:bg-[var(--control-bg)] hover:text-[var(--fg-default)] focus:border-[var(--accent-fg)] focus:outline-none cursor-pointer"
            >
              {!hasOption && rawLang && <option value={canonical}>{rawLang}</option>}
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

          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copy code block"
            className="inline-flex h-[22px] items-center gap-1 rounded-[4px] px-1.5 font-sans text-[11px] text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-[var(--success-fg)]" />
                <span className="text-[var(--success-fg)]">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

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

      <pre
        className={`m-0 overflow-x-auto bg-transparent px-3.5 pt-5 pb-3.5 font-mono text-[13px] leading-[1.6] text-[var(--fg-default)] ${
          showCodeEditor ? '' : 'hidden'
        }`}
      >
        <NodeViewContent<'code'>
          as="code"
          className={canonical && canonical !== 'mermaid' ? `hljs language-${canonical}` : 'hljs'}
        />
      </pre>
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
