import { useEffect, useState } from 'react';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { Check, Copy } from 'lucide-react';
import { copyText } from '@/lib/clipboard';
import {
  CODE_BLOCK_LANGUAGES,
  ensureHighlightLanguage,
  markdownLowlight,
  resolveHighlightLanguage,
} from '@/lib/syntaxHighlight';

function CodeBlockNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const [copied, setCopied] = useState(false);
  const rawLang = typeof node.attrs.language === 'string' ? node.attrs.language : '';
  const canonical = resolveHighlightLanguage(rawLang) ?? (rawLang.trim().toLowerCase() || 'plaintext');
  const readOnly = !editor.isEditable;

  useEffect(() => {
    if (!canonical || canonical === 'plaintext' || markdownLowlight.registered(canonical)) return;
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

  return (
    <NodeViewWrapper className="markdown-code-block group relative my-4 overflow-hidden rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)]">
      <div
        contentEditable={false}
        className="flex h-[32px] items-center justify-between gap-2 border-b border-[var(--border-muted)] bg-[var(--bg-canvas-inset)] px-2.5 select-none"
      >
        {readOnly ? (
          <span className="font-mono text-[11px] font-medium text-[var(--fg-muted)]">
            {rawLang || 'plaintext'}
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

      <pre className="m-0 overflow-x-auto bg-transparent p-3.5 font-mono text-[13px] leading-[1.6] text-[var(--fg-default)]">
        <NodeViewContent<'code'> as="code" className={canonical ? `hljs language-${canonical}` : 'hljs'} />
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
