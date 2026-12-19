import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import {
  MermaidBlockPreview,
  isMermaidLanguageTag,
} from '@/components/markdown/MermaidBlockPreview';
import type { CollabSession } from '@/lib/collab';
import { deriveMarkdownFilenameFromSource } from '@/lib/markdownOutline';
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  type MarkdownBlock,
  type MarkdownInline,
} from '@/lib/markdownParser';

interface ProgressiveMarkdownPreviewProps {
  session: CollabSession;
  displayFilename?: string | null;
  bootstrapCode?: string | null;
  bootstrapTruncated?: boolean;
  statusLabel?: string;
}

export type PreviewSegment =
  | { kind: 'code'; language: string; code: string }
  | { kind: 'block'; block: MarkdownBlock };

export const INITIAL_BLOCK_BATCH = 24;
export const INCREMENTAL_BLOCK_STEP = 40;

/**
 * Splits raw Markdown into lightweight top-level segments (preserving fenced code blocks
 * alongside standard Markdown blocks) for zero-delay progressive preview before Tiptap mounts.
 */
export function parsePreviewSegments(markdown: string): PreviewSegment[] {
  const segments: PreviewSegment[] = [];
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let proseBuf: string[] = [];
  let inFence = false;
  let fenceMarker = '';
  let fenceLang = '';
  let fenceLines: string[] = [];

  const flushProse = () => {
    if (proseBuf.length === 0) return;
    const chunk = proseBuf.join('\n').trim();
    proseBuf = [];
    if (!chunk) return;
    for (const block of parseMarkdownBlocks(chunk)) {
      segments.push({ kind: 'block', block });
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!inFence) {
      const openMatch = trimmed.match(/^(`{3,}|~{3,})\s*([^\s`~]*)/);
      if (openMatch) {
        flushProse();
        inFence = true;
        fenceMarker = openMatch[1][0].repeat(openMatch[1].length);
        fenceLang = openMatch[2] || '';
        fenceLines = [];
        continue;
      }
      proseBuf.push(line);
    } else {
      const closeRe = new RegExp(`^${fenceMarker[0]}{${fenceMarker.length},}\\s*$`);
      if (closeRe.test(trimmed)) {
        segments.push({
          kind: 'code',
          language: fenceLang,
          code: fenceLines.join('\n'),
        });
        inFence = false;
        fenceMarker = '';
        fenceLang = '';
        fenceLines = [];
      } else {
        fenceLines.push(line);
      }
    }
  }

  if (inFence) {
    segments.push({
      kind: 'code',
      language: fenceLang,
      code: fenceLines.join('\n'),
    });
  } else {
    flushProse();
  }

  return segments;
}

function renderInline(nodes: MarkdownInline[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.value}</Fragment>;
      case 'code':
        return <code key={key}>{node.value}</code>;
      case 'strong':
        return <strong key={key}>{renderInline(node.children, `${key}-b`)}</strong>;
      case 'em':
        return <em key={key}>{renderInline(node.children, `${key}-i`)}</em>;
      case 'del':
        return <del key={key}>{renderInline(node.children, `${key}-d`)}</del>;
      case 'link':
        return (
          <a key={key} href={node.href} target="_blank" rel="noopener noreferrer">
            {renderInline(node.children, `${key}-a`)}
          </a>
        );
    }
  });
}

function renderBlock(block: MarkdownBlock, key: string): ReactNode {
  switch (block.type) {
    case 'heading': {
      const content = renderInline(parseInlineMarkdown(block.text), `${key}-h`);
      if (block.level === 1) return <h1 key={key}>{content}</h1>;
      if (block.level === 2) return <h2 key={key}>{content}</h2>;
      if (block.level === 3) return <h3 key={key}>{content}</h3>;
      return <h4 key={key}>{content}</h4>;
    }
    case 'paragraph':
      return (
        <p key={key}>
          {block.text.split('\n').map((line, i) => (
            <Fragment key={`${key}-p-${i}`}>
              {i > 0 && <br />}
              {renderInline(parseInlineMarkdown(line), `${key}-p-${i}`)}
            </Fragment>
          ))}
        </p>
      );
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul';
      return (
        <Tag key={key} start={block.ordered && block.start !== 1 ? block.start : undefined}>
          {block.items.map((item, idx) => (
            <li key={`${key}-li-${idx}`}>
              <p>{renderInline(parseInlineMarkdown(item.text), `${key}-li-${idx}`)}</p>
              {item.children.map((child, cIdx) =>
                renderBlock(child, `${key}-li-${idx}-c-${cIdx}`),
              )}
            </li>
          ))}
        </Tag>
      );
    }
    case 'blockquote':
      return (
        <blockquote key={key}>
          {block.blocks.map((b, i) => renderBlock(b, `${key}-bq-${i}`))}
        </blockquote>
      );
    case 'table':
      return (
        <div
          key={key}
          className="my-3 overflow-x-auto rounded-[6px] border border-[var(--border-default)]"
        >
          <table className="w-full border-collapse text-[13px]">
            <thead className="bg-[var(--bg-canvas-subtle)]">
              <tr>
                {block.headers.map((h, i) => (
                  <th
                    key={`${key}-th-${i}`}
                    style={{ textAlign: block.alignments[i] ?? 'left' }}
                    className="border-b border-[var(--border-default)] px-3 py-1.5 font-semibold"
                  >
                    {renderInline(parseInlineMarkdown(h), `${key}-th-${i}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-muted)]">
              {block.rows.map((row, rIdx) => (
                <tr key={`${key}-tr-${rIdx}`}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={`${key}-td-${rIdx}-${cIdx}`}
                      style={{ textAlign: block.alignments[cIdx] ?? 'left' }}
                      className="px-3 py-1.5"
                    >
                      {renderInline(parseInlineMarkdown(cell), `${key}-td-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'hr':
      return <hr key={key} />;
  }
}

export function ProgressiveMarkdownPreview({
  session,
  displayFilename,
  bootstrapCode = null,
  bootstrapTruncated = false,
  statusLabel = 'Hydrating editor…',
}: ProgressiveMarkdownPreviewProps) {
  const [source, setSource] = useState(() => session.getCode());

  useEffect(() => {
    let rafId: number | null = null;
    const syncSource = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        setSource(session.getCode());
      });
    };
    setSource(session.getCode());
    session.yText.observe(syncSource);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      session.yText.unobserve(syncSource);
    };
  }, [session]);

  const effectiveSource = source.trim().length > 0 ? source : (bootstrapCode ?? '');
  const segments = useMemo(
    () => (effectiveSource.trim() ? parsePreviewSegments(effectiveSource) : []),
    [effectiveSource],
  );
  const [visibleCount, setVisibleCount] = useState(INITIAL_BLOCK_BATCH);

  // Incrementally reveal large documents in animation-frame batches so above-the-fold paints in <16ms
  useEffect(() => {
    if (segments.length <= visibleCount) return;
    const rafId = window.requestAnimationFrame(() => {
      setVisibleCount((prev) => Math.min(segments.length, prev + INCREMENTAL_BLOCK_STEP));
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [segments.length, visibleCount]);

  const filename =
    displayFilename || deriveMarkdownFilenameFromSource(effectiveSource) || 'Document.md';
  const renderedSegments = segments.slice(0, visibleCount);

  return (
    <div
      data-testid="progressive-markdown-preview"
      className="flex flex-1 min-h-0 flex-col bg-[var(--bg-canvas-default)]"
    >
      {/* Matching 40px Markdown header bar for zero layout shift on editor hydration */}
      <div className="flex h-[40px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3">
        <div className="flex items-center gap-2 min-w-0 text-[12.5px]">
          <FileText className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
          <span className="font-mono font-semibold text-[var(--fg-default)] truncate">
            {filename}
          </span>
        </div>
        <div className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--fg-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-fg)]" aria-hidden="true" />
          <span>{statusLabel}</span>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 sm:py-9">
        <div className="mx-auto w-full max-w-[760px]">
          {renderedSegments.length > 0 ? (
            <>
              <article className="markdown-prose" aria-busy="true">
                {renderedSegments.map((seg, idx) =>
                  seg.kind === 'code' ? (
                    isMermaidLanguageTag(seg.language) ? (
                      <div
                        key={`seg-mermaid-${idx}`}
                        className="my-4 overflow-hidden rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)]"
                      >
                        <MermaidBlockPreview chart={seg.code} />
                      </div>
                    ) : (
                      <pre key={`seg-code-${idx}`}>
                        <code>{seg.code}</code>
                      </pre>
                    )
                  ) : (
                    renderBlock(seg.block, `seg-blk-${idx}`)
                  ),
                )}
              </article>
              {bootstrapTruncated && source.trim().length === 0 && (
                <div className="mt-6 space-y-3 animate-pulse" aria-hidden="true">
                  <div className="h-3.5 w-3/4 rounded-[4px] bg-[var(--bg-canvas-subtle)]" />
                  <div className="h-3.5 w-5/6 rounded-[4px] bg-[var(--bg-canvas-subtle)]" />
                  <div className="h-3.5 w-2/3 rounded-[4px] bg-[var(--bg-canvas-subtle)]" />
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading document">
              <div className="h-8 w-2/5 rounded-[6px] bg-[var(--bg-canvas-subtle)]" />
              <div className="h-4 w-5/6 rounded-[4px] bg-[var(--bg-canvas-subtle)]" />
              <div className="h-4 w-4/6 rounded-[4px] bg-[var(--bg-canvas-subtle)]" />
              <div className="h-4 w-3/4 rounded-[4px] bg-[var(--bg-canvas-subtle)]" />
              <div className="mt-6 h-24 w-full rounded-[8px] border border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)]/70" />
              <div className="h-4 w-2/3 rounded-[4px] bg-[var(--bg-canvas-subtle)]" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
