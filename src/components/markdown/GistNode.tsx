import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { Check, Code2, Copy, ExternalLink, FileCode2, Loader2, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/clipboard';
import { fetchGitHubGist, parseGistUrl, type GitHubGistData } from '@/lib/githubGist';
import { highlightCodeTokens, type HastChildNode } from '@/lib/syntaxHighlight';

const GIST_LINE_RE = /^(https?:\/\/gist\.github\.com\/[^\s]+)[ \t]*(?:\n|$)/;

function renderHastNodes(nodes: HastChildNode[], keyPrefix = 'h'): ReactNode[] {
  return nodes.map((node, i) => {
    const key = `${keyPrefix}-${i}`;
    if (node.type === 'text') {
      return <Fragment key={key}>{node.value}</Fragment>;
    }
    const cls = node.properties?.className?.join(' ');
    return (
      <span key={key} className={cls}>
        {renderHastNodes(node.children, key)}
      </span>
    );
  });
}

function GistNodeView({ node, editor, deleteNode, selected }: NodeViewProps) {
  const url = String(node.attrs.url || '');
  const gistId = String(node.attrs.gistId || '');
  const [data, setData] = useState<GitHubGistData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!gistId) {
      setError('Invalid GitHub Gist URL.');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void fetchGitHubGist(gistId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setData(res);
          setActiveFileIdx(0);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Unable to load GitHub Gist.');
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [gistId]);

  const activeFile = data?.files[activeFileIdx] ?? data?.files[0] ?? null;

  const highlightedGist = useMemo(() => {
    if (!activeFile) return null;
    return highlightCodeTokens(activeFile.content, activeFile.language, activeFile.filename);
  }, [activeFile]);

  const handleCopy = async () => {
    if (!activeFile) return;
    const ok = await copyText(activeFile.content);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <NodeViewWrapper
      className="my-4 not-prose select-none"
      data-gist-id={gistId}
      contentEditable={false}
    >
      <div
        className={`rounded-[8px] border overflow-hidden transition-colors bg-[var(--bg-canvas-default)] ${
          selected
            ? 'border-[var(--accent-emphasis)] ring-2 ring-[var(--accent-muted)]'
            : 'border-[var(--border-default)]'
        }`}
      >
        {/* Primer Gist Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2 text-[12px]">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode2 className="h-4 w-4 shrink-0 text-[var(--accent-fg)]" aria-hidden="true" />
            <span className="font-mono font-semibold text-[var(--fg-default)] truncate">
              {data ? `${data.ownerLogin} / ${activeFile?.filename ?? data.id}` : `gist / ${gistId}`}
            </span>
            {activeFile?.language && (
              <Badge variant="default" className="font-mono text-[10.5px] shrink-0">
                {activeFile.language}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeFile && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void handleCopy()}
                className="h-[24px] px-2 text-[11.5px]"
              >
                {copied ? (
                  <Check className="h-3 w-3 text-[var(--success-fg)]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </Button>
            )}
            <a
              href={data?.htmlUrl || url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-[24px] items-center gap-1 rounded-[6px] px-2 text-[11.5px] font-medium text-[var(--accent-fg)] hover:bg-[var(--control-bg-hover)] no-underline"
            >
              <span>GitHub</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            {editor.isEditable && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => deleteNode()}
                aria-label="Remove embedded Gist"
                className="h-[24px] w-[24px] text-[var(--fg-muted)] hover:text-[var(--danger-fg)]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>

        {/* Multi-file Gist tabs */}
        {data && data.files.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)] px-2 py-1">
            {data.files.map((file, idx) => (
              <button
                key={file.filename}
                type="button"
                onClick={() => setActiveFileIdx(idx)}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 font-mono text-[11px] whitespace-nowrap cursor-pointer transition-colors ${
                  idx === activeFileIdx
                    ? 'bg-[var(--bg-canvas-default)] text-[var(--fg-default)] font-semibold border border-[var(--border-default)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                }`}
              >
                <Code2 className="h-3 w-3" aria-hidden="true" />
                <span>{file.filename}</span>
              </button>
            ))}
          </div>
        )}

        {/* Body */}
        {loading ? (
          <div className="flex items-center gap-2 px-3 py-4 text-[12px] text-[var(--fg-muted)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-fg)]" aria-hidden="true" />
            <span>Loading GitHub Gist…</span>
          </div>
        ) : error ? (
          <div className="px-3 py-3 text-[12px] text-[var(--fg-muted)] space-y-1">
            <div className="text-[var(--attention-fg)] font-medium">{error}</div>
            <div className="font-mono text-[11.5px] truncate">{url}</div>
          </div>
        ) : activeFile ? (
          <>
            {data?.description && (
              <div className="border-b border-[var(--border-muted)] bg-[var(--bg-canvas-default)] px-3 py-1.5 text-[12px] text-[var(--fg-muted)]">
                {data.description}
              </div>
            )}
            <pre className="m-0 max-h-[340px] overflow-auto bg-[var(--bg-canvas-default)] px-3 py-2.5 font-mono text-[12px] leading-[1.6] text-[var(--fg-default)] select-text">
              <code
                className={
                  highlightedGist?.language
                    ? `hljs language-${highlightedGist.language}`
                    : 'hljs'
                }
              >
                {highlightedGist ? renderHastNodes(highlightedGist.children) : activeFile.content}
              </code>
            </pre>
          </>
        ) : (
          <div className="px-3 py-3 text-[12px] text-[var(--fg-muted)]">Empty Gist.</div>
        )}
      </div>
    </NodeViewWrapper>
  );
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    githubGist: {
      insertGitHubGist: (rawUrl: string) => ReturnType;
    };
  }
}

export const GitHubGistNode = Node.create({
  name: 'githubGist',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      url: { default: '' },
      gistId: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-github-gist]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-github-gist': 'true' }, HTMLAttributes)];
  },

  markdownTokenName: 'githubGist',

  markdownTokenizer: {
    name: 'githubGist',
    level: 'block',
    start(src: string) {
      return src.indexOf('https://gist.github.com/');
    },
    tokenize(src: string) {
      const match = GIST_LINE_RE.exec(src);
      if (!match) return undefined;
      const parsed = parseGistUrl(match[1]);
      if (!parsed) return undefined;
      return {
        type: 'githubGist',
        raw: match[0],
        url: parsed.canonicalUrl,
        gistId: parsed.gistId,
      };
    },
  },

  parseMarkdown(token) {
    const rawUrl = String((token as { url?: string }).url || '');
    const parsed = parseGistUrl(rawUrl);
    if (!parsed) return [];
    return {
      type: 'githubGist',
      attrs: {
        url: parsed.canonicalUrl,
        gistId: parsed.gistId,
      },
    };
  },

  renderMarkdown(node) {
    const url = String(node.attrs?.url || '').trim();
    return url ? `${url}\n` : '';
  },

  addCommands() {
    return {
      insertGitHubGist:
        (rawUrl: string) =>
        ({ commands }) => {
          const parsed = parseGistUrl(rawUrl);
          if (!parsed) return false;
          return commands.insertContent([
            {
              type: this.name,
              attrs: {
                url: parsed.canonicalUrl,
                gistId: parsed.gistId,
              },
            },
            { type: 'paragraph' },
          ]);
        },
    };
  },

  addProseMirrorPlugins() {
    const nodeTypeName = this.name;
    return [
      new Plugin({
        key: new PluginKey('githubGistPaste'),
        props: {
          handlePaste(view, event) {
            const text = event.clipboardData?.getData('text/plain')?.trim();
            if (!text || text.includes('\n')) return false;
            const parsed = parseGistUrl(text);
            if (!parsed) return false;
            const nodeType = view.state.schema.nodes[nodeTypeName];
            if (!nodeType) return false;
            const gistNode = nodeType.create({
              url: parsed.canonicalUrl,
              gistId: parsed.gistId,
            });
            const tr = view.state.tr.replaceSelectionWith(gistNode);
            view.dispatch(tr.scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(GistNodeView);
  },
});
