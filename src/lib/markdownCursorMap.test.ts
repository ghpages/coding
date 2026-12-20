import { describe, expect, it } from 'vitest';
import {
  extractProseMirrorTextMap,
  mapDocPosToMarkdownOffset,
  mapMarkdownOffsetToDocPos,
  stripMarkdownWithIndexMap,
  type ProseMirrorNodeLike,
} from './markdownCursorMap';

/** Builds a lightweight ProseMirror-like document from an array of textblock strings. */
function makeMockPmDoc(blocks: string[]): ProseMirrorNodeLike {
  // Each textblock occupies: 1 (open) + text.length + 1 (close) = text.length + 2
  const entries: Array<{ text: string; pos: number; nodeSize: number }> = [];
  let cursor = 0;
  for (const text of blocks) {
    const nodeSize = text.length + 2;
    entries.push({ text, pos: cursor, nodeSize });
    cursor += nodeSize;
  }

  return {
    isText: false,
    isTextblock: false,
    nodeSize: cursor + 2,
    content: { size: Math.max(2, cursor) },
    descendants(cb) {
      for (const entry of entries) {
        const blockNode: ProseMirrorNodeLike = {
          isText: false,
          isTextblock: true,
          nodeSize: entry.nodeSize,
          content: { size: entry.text.length },
          descendants(childCb) {
            if (entry.text.length > 0) {
              childCb(
                {
                  isText: true,
                  isTextblock: false,
                  text: entry.text,
                  nodeSize: entry.text.length,
                  content: { size: entry.text.length },
                  descendants() {
                    // leaf
                  },
                },
                0,
              );
            }
          },
        };
        cb(blockNode, entry.pos);
      }
    },
  };
}

describe('markdownCursorMap bidirectional Source <-> Doc cursor projection', () => {
  it('strips headings, bold, links, task items, and code fences while preserving 1:1 text maps', () => {
    const md = [
      '# Title Here',
      '',
      'Hello **bold** and [docs](https://example.com/path)!',
      '',
      '- [x] Finish task',
      '',
      '```ts',
      'const n = 42;',
      '```',
    ].join('\n');

    const stripped = stripMarkdownWithIndexMap(md);
    expect(stripped.plain).toBe(
      ['Title Here', 'Hello bold and docs!', 'Finish task', 'const n = 42;'].join('\n'),
    );

    // Cursor on 'b' of **bold** maps to 'b' in stripped plain text
    const boldOffset = md.indexOf('bold');
    expect(stripped.plain[stripped.mdToPlain[boldOffset]]).toBe('b');

    // Cursor on 'd' of [docs](...) maps to 'd' in stripped plain text
    const docsOffset = md.indexOf('docs');
    expect(stripped.plain[stripped.mdToPlain[docsOffset]]).toBe('d');

    // Cursor inside URL clamps right after 'docs' instead of jumping into next line
    const urlOffset = md.indexOf('example.com');
    expect(stripped.plain[stripped.mdToPlain[urlOffset]]).toBe('!');

    // Cursor inside code fence maps verbatim to '4' in '42'
    const codeNumOffset = md.indexOf('42');
    expect(stripped.plain[stripped.mdToPlain[codeNumOffset]]).toBe('4');
  });

  it('maps raw Markdown Source offsets to exact ProseMirror Doc positions', () => {
    const md = '# Collaborative Notes\n\nEdit **live** with [team](https://example.com).\n\n- [ ] Ship it\n';
    const doc = makeMockPmDoc(['Collaborative Notes', 'Edit live with team.', 'Ship it']);

    const pmMap = extractProseMirrorTextMap(doc);
    // Block 0: pos 0..21 (text starts at pos 1)
    // Block 1: pos 21..43 (text starts at pos 22)
    // Block 2: pos 43..52 (text starts at pos 44)
    expect(pmMap.text).toBe('Collaborative Notes\nEdit live with team.\nShip it');

    // Cursor at 'C' in '# Collaborative Notes' -> ProseMirror pos 1
    expect(mapMarkdownOffsetToDocPos(md, md.indexOf('Collaborative'), doc)).toBe(1);

    // Cursor at 'l' in '**live**' -> Block 1 starts at 22 + 'Edit '.length (5) = 27
    expect(mapMarkdownOffsetToDocPos(md, md.indexOf('live'), doc)).toBe(27);

    // Cursor at 'S' in '- [ ] Ship it' -> Block 2 starts at 44
    expect(mapMarkdownOffsetToDocPos(md, md.indexOf('Ship'), doc)).toBe(44);
  });

  it('maps ProseMirror Doc positions back to exact raw Markdown Source offsets', () => {
    const md = '## Intro\n\nWelcome to **coding-pages**!\n';
    const doc = makeMockPmDoc(['Intro', 'Welcome to coding-pages!']);

    // Block 0: pos 0..7 ('Intro' at 1..6)
    // Block 1: pos 7..33 ('Welcome to coding-pages!' at 8..32)
    const codingPmPos = 8 + 'Welcome to '.length;
    expect(mapDocPosToMarkdownOffset(doc, codingPmPos, md)).toBe(md.indexOf('coding-pages'));

    // End of last paragraph maps before trailing newline (stays on the last line, not phantom blank line)
    const endOfLastLinePos = 32;
    expect(mapDocPosToMarkdownOffset(doc, endOfLastLinePos, md)).toBe(md.length - 1);

    // Start of 'Intro' maps back to 'I' in '## Intro'
    expect(mapDocPosToMarkdownOffset(doc, 1, md)).toBe(md.indexOf('Intro'));
  });

  it('clamps safely on empty documents without out-of-range positions', () => {
    const emptyDoc = makeMockPmDoc(['']);
    expect(mapMarkdownOffsetToDocPos('', 0, emptyDoc)).toBe(1);
    expect(mapMarkdownOffsetToDocPos('# Deleted soon', 99, emptyDoc)).toBe(1);
    expect(mapDocPosToMarkdownOffset(emptyDoc, 1, '')).toBe(0);
  });
});
