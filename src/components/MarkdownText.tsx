import { Fragment, useMemo, type ReactNode } from 'react';
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  type MarkdownBlock,
  type MarkdownInline,
} from '@/lib/markdownParser';

function renderInlineNodes(nodes: MarkdownInline[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.value}</Fragment>;
      case 'code':
        return (
          <code
            key={key}
            className="rounded-[4px] border border-[var(--border-muted)] bg-[var(--bg-canvas-inset)] px-1 py-[0.5px] font-mono text-[11.5px] text-[var(--fg-default)] break-words"
          >
            {node.value}
          </code>
        );
      case 'strong':
        return (
          <strong key={key} className="font-semibold text-[var(--fg-default)]">
            {renderInlineNodes(node.children, `${key}-b`)}
          </strong>
        );
      case 'em':
        return (
          <em key={key} className="italic">
            {renderInlineNodes(node.children, `${key}-i`)}
          </em>
        );
      case 'del':
        return (
          <del key={key} className="line-through text-[var(--fg-muted)]">
            {renderInlineNodes(node.children, `${key}-d`)}
          </del>
        );
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--accent-fg)] underline underline-offset-2 hover:opacity-85 break-all"
          >
            {renderInlineNodes(node.children, `${key}-a`)}
          </a>
        );
    }
  });
}

function renderMultilineInline(text: string, keyPrefix: string): ReactNode[] {
  const lines = text.split('\n');
  return lines.map((line, idx) => (
    <Fragment key={`${keyPrefix}-l-${idx}`}>
      {idx > 0 && <br />}
      {renderInlineNodes(parseInlineMarkdown(line), `${keyPrefix}-l-${idx}`)}
    </Fragment>
  ));
}

function renderBlocks(blocks: MarkdownBlock[], keyPrefix: string): ReactNode[] {
  return blocks.map((block, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (block.type) {
      case 'heading': {
        const content = renderInlineNodes(parseInlineMarkdown(block.text), `${key}-h`);
        if (block.level === 1) {
          return (
            <h1
              key={key}
              className="text-[15px] font-semibold leading-snug text-[var(--fg-default)] border-b border-[var(--border-muted)] pb-1 mt-1 first:mt-0"
            >
              {content}
            </h1>
          );
        }
        if (block.level === 2) {
          return (
            <h2
              key={key}
              className="text-[14px] font-semibold leading-snug text-[var(--fg-default)] border-b border-[var(--border-muted)] pb-1 mt-1 first:mt-0"
            >
              {content}
            </h2>
          );
        }
        if (block.level === 3) {
          return (
            <h3
              key={key}
              className="text-[13.5px] font-semibold leading-snug text-[var(--fg-default)] mt-1 first:mt-0"
            >
              {content}
            </h3>
          );
        }
        return (
          <h4
            key={key}
            className="text-[12.5px] font-semibold leading-snug text-[var(--fg-default)] mt-1 first:mt-0"
          >
            {content}
          </h4>
        );
      }

      case 'paragraph':
        return (
          <p key={key} className="m-0 leading-relaxed text-[var(--fg-default)] break-words">
            {renderMultilineInline(block.text, `${key}-p`)}
          </p>
        );

      case 'list': {
        const ListTag = block.ordered ? 'ol' : 'ul';
        return (
          <ListTag
            key={key}
            start={block.ordered && block.start !== 1 ? block.start : undefined}
            className={`m-0 pl-5 space-y-1.5 ${
              block.ordered ? 'list-decimal' : 'list-disc'
            } marker:text-[var(--fg-muted)]`}
          >
            {block.items.map((item, itemIdx) => (
              <li key={`${key}-li-${itemIdx}`} className="space-y-1 break-words">
                <div>{renderMultilineInline(item.text, `${key}-li-${itemIdx}-t`)}</div>
                {item.children.length > 0 && (
                  <div className="space-y-1.5">
                    {renderBlocks(item.children, `${key}-li-${itemIdx}-c`)}
                  </div>
                )}
              </li>
            ))}
          </ListTag>
        );
      }

      case 'blockquote':
        return (
          <blockquote
            key={key}
            className="m-0 border-l-[3px] border-[var(--border-default)] pl-3 text-[var(--fg-muted)] space-y-1.5"
          >
            {renderBlocks(block.blocks, `${key}-bq`)}
          </blockquote>
        );

      case 'table':
        return (
          <div
            key={key}
            className="overflow-x-auto rounded-[6px] border border-[var(--border-default)]"
          >
            <table className="w-full border-collapse text-[12px]">
              <thead className="bg-[var(--bg-canvas-default)]">
                <tr>
                  {block.headers.map((head, hIdx) => (
                    <th
                      key={`${key}-th-${hIdx}`}
                      style={{ textAlign: block.alignments[hIdx] ?? 'left' }}
                      className="border-b border-[var(--border-default)] px-2.5 py-1.5 font-semibold text-[var(--fg-default)]"
                    >
                      {renderInlineNodes(parseInlineMarkdown(head), `${key}-th-${hIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-muted)]">
                {block.rows.map((row, rIdx) => (
                  <tr key={`${key}-tr-${rIdx}`} className="bg-[var(--bg-canvas-subtle)]">
                    {row.map((cell, cIdx) => (
                      <td
                        key={`${key}-td-${rIdx}-${cIdx}`}
                        style={{ textAlign: block.alignments[cIdx] ?? 'left' }}
                        className="px-2.5 py-1.5 text-[var(--fg-default)]"
                      >
                        {renderInlineNodes(parseInlineMarkdown(cell), `${key}-td-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case 'hr':
        return <hr key={key} className="my-2 border-0 border-t border-[var(--border-muted)]" />;
    }
  });
}

export function MarkdownText({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdownBlocks(text), [text]);
  return <div className="space-y-2">{renderBlocks(blocks, 'md')}</div>;
}
