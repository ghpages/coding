import { describe, expect, it } from 'vitest';
import { parseAiMarkdownSegments } from '@/lib/aiProxyClient';
import { parseInlineMarkdown, parseMarkdownBlocks } from '@/lib/markdownParser';

describe('markdownParser', () => {
  it('parses headings, numbered lists with nested bullets, and preserves start index', () => {
    const sample = [
      '### Step-by-Step Explanation',
      '',
      '1. **Declare `Task` model**',
      '   `data class Task(val id: Int)` defines an immutable data class.',
      '',
      '3. **Count completed tasks & print summary**',
      '   - `tasks.count { it.done }` counts items.',
      '   - `println(...)` prints:',
      '   ```text',
      '   Kotlin ready - completed 4/5 tasks',
      '   ```',
      '',
      '4. **Compute & print squares**',
      '   - `(1..5)` creates an inclusive `IntRange`.',
      '',
      '*(Note: Your latest console output shows `[system] Execution terminated by user.`)*',
    ].join('\n');

    const segments = parseAiMarkdownSegments(sample);
    expect(segments).toHaveLength(3);
    expect(segments[1]).toEqual({
      type: 'code',
      lang: 'text',
      code: 'Kotlin ready - completed 4/5 tasks',
    });

    const firstBlocks = parseMarkdownBlocks(segments[0].type === 'text' ? segments[0].text : '');
    expect(firstBlocks[0]).toEqual({
      type: 'heading',
      level: 3,
      text: 'Step-by-Step Explanation',
    });
    expect(firstBlocks[1].type).toBe('list');
    if (firstBlocks[1].type === 'list') {
      expect(firstBlocks[1].ordered).toBe(true);
      expect(firstBlocks[1].start).toBe(1);
      expect(firstBlocks[1].items).toHaveLength(2);
      expect(firstBlocks[1].items[1].children[0].type).toBe('list');
    }

    const tailBlocks = parseMarkdownBlocks(segments[2].type === 'text' ? segments[2].text : '');
    expect(tailBlocks[0].type).toBe('list');
    if (tailBlocks[0].type === 'list') {
      expect(tailBlocks[0].ordered).toBe(true);
      expect(tailBlocks[0].start).toBe(4);
    }
    expect(tailBlocks[1].type).toBe('paragraph');
  });

  it('parses bold wrapping inline code, italic wrapping inline code, strikethrough, and safe links', () => {
    const boldWithCode = parseInlineMarkdown('**Declare `Task` model**');
    expect(boldWithCode).toEqual([
      {
        type: 'strong',
        children: [
          { type: 'text', value: 'Declare ' },
          { type: 'code', value: 'Task' },
          { type: 'text', value: ' model' },
        ],
      },
    ]);

    const italicNote = parseInlineMarkdown('*(Note: output `[system] done`)*');
    expect(italicNote).toEqual([
      {
        type: 'em',
        children: [
          { type: 'text', value: '(Note: output ' },
          { type: 'code', value: '[system] done' },
          { type: 'text', value: ')' },
        ],
      },
    ]);

    // Does not italicize snake_case identifiers
    const snake = parseInlineMarkdown('foo_bar_baz');
    expect(snake).toEqual([{ type: 'text', value: 'foo_bar_baz' }]);

    // Blocks javascript: XSS URLs while allowing https:// links
    const links = parseInlineMarkdown('[safe](https://example.com) and [xss](javascript:alert(1))');
    expect(links.some((n) => n.type === 'link' && n.href === 'https://example.com/')).toBe(true);
    expect(links.some((n) => n.type === 'link' && n.href.startsWith('javascript:'))).toBe(false);
  });

  it('parses blockquotes, horizontal rules, and GFM tables', () => {
    const md = [
      '> Important note',
      '',
      '---',
      '',
      '| Lang | Locality |',
      '| :--- | ---: |',
      '| Kotlin | External |',
      '| Python | Local |',
    ].join('\n');

    const blocks = parseMarkdownBlocks(md);
    expect(blocks.map((b) => b.type)).toEqual(['blockquote', 'hr', 'table']);
    const table = blocks[2];
    if (table.type === 'table') {
      expect(table.headers).toEqual(['Lang', 'Locality']);
      expect(table.alignments).toEqual(['left', 'right']);
      expect(table.rows).toHaveLength(2);
    }
  });
});
