import { describe, expect, it } from 'vitest';
import {
  buildSectionLinkUrl,
  cleanHeadingText,
  computeHeadingSections,
  computeHiddenBlockIndices,
  deriveMarkdownFilenameFromSource,
  deriveMarkdownFilenameFromTitle,
  extractMarkdownOutline,
  findAncestorSectionsToExpand,
  parseSectionSlugFromHash,
  shouldShowOutlineSidebar,
  slugifyHeadingText,
} from './markdownOutline';

describe('markdownOutline', () => {
  it('cleans inline markdown syntax from heading titles', () => {
    expect(cleanHeadingText('**Bold** and `code` [link](https://example.com) ###')).toBe(
      'Bold and code link',
    );
    expect(cleanHeadingText('~~Old~~ _italic_ title')).toBe('Old italic title');
  });

  it('extracts ATX headings with line numbers and unique slugs while ignoring fenced code blocks', () => {
    const md = [
      '# Main Title',
      '',
      'Some paragraph text.',
      '```python',
      '# Python comment should not be a heading',
      '## Neither should this',
      '```',
      '',
      '## Section **One**',
      '~~~bash',
      '# Tilde fenced comment',
      '~~~',
      '### Subsection `API`',
      '#### Deep Note ###',
      '## Section One',
    ].join('\n');

    expect(extractMarkdownOutline(md)).toEqual([
      { id: 'md-h-0', level: 1, text: 'Main Title', slug: 'main-title', headingIndex: 0, line: 1 },
      { id: 'md-h-1', level: 2, text: 'Section One', slug: 'section-one', headingIndex: 1, line: 9 },
      {
        id: 'md-h-2',
        level: 3,
        text: 'Subsection API',
        slug: 'subsection-api',
        headingIndex: 2,
        line: 13,
      },
      { id: 'md-h-3', level: 4, text: 'Deep Note', slug: 'deep-note', headingIndex: 3, line: 14 },
      {
        id: 'md-h-4',
        level: 2,
        text: 'Section One',
        slug: 'section-one-2',
        headingIndex: 4,
        line: 15,
      },
    ]);
    expect(slugifyHeadingText('系統架構 Overview')).toBe('系統架構-overview');
  });

  it('returns empty array when document has no headings', () => {
    expect(extractMarkdownOutline('Just plain text\n\n- a bullet\n- another')).toEqual([]);
    expect(extractMarkdownOutline('')).toEqual([]);
  });

  it('computes collapsible heading sections, hidden blocks, and ancestor auto-expansion', () => {
    const headings = [
      { id: 'md-h-0', slug: 'intro', level: 1, headingIndex: 0, blockIndex: 0 },
      { id: 'md-h-1', slug: 'setup', level: 2, headingIndex: 1, blockIndex: 2 },
      { id: 'md-h-2', slug: 'details', level: 3, headingIndex: 2, blockIndex: 4 },
      { id: 'md-h-3', slug: 'usage', level: 2, headingIndex: 3, blockIndex: 6 },
    ];
    const sections = computeHeadingSections(headings, 8);
    expect(sections.map((s) => [s.slug, s.blockIndex, s.endBlockIndex, s.childCount])).toEqual([
      ['intro', 0, 7, 7],
      ['setup', 2, 5, 3],
      ['details', 4, 5, 1],
      ['usage', 6, 7, 1],
    ]);

    const collapsed = new Set(['setup']);
    const { hiddenBlocks, collapsedCountsByBlock } = computeHiddenBlockIndices(sections, collapsed);
    expect(Array.from(hiddenBlocks).sort((a, b) => a - b)).toEqual([3, 4, 5]);
    expect(collapsedCountsByBlock.get(2)).toBe(3);

    // Jumping to nested `details` (block 4) detects `setup` must be expanded
    expect(findAncestorSectionsToExpand(sections, 4, collapsed)).toEqual(['setup']);
    expect(findAncestorSectionsToExpand(sections, 6, collapsed)).toEqual([]);
  });

  it('uses clean #<slug> heading anchors while preserving E2EE #k= and #h= hash parameters', () => {
    const bare = buildSectionLinkUrl(
      'https://ghpages.github.io/coding/abc-defg-hij',
      'quick-tips',
    );
    expect(bare).toBe('https://ghpages.github.io/coding/abc-defg-hij#quick-tips');
    expect(parseSectionSlugFromHash(new URL(bare).hash)).toBe('quick-tips');

    const withKeys = buildSectionLinkUrl(
      'https://ghpages.github.io/coding/abc-defg-hij#k=SECRET_KEY&h=HOST_FP',
      'system-design',
    );
    expect(withKeys).toBe(
      'https://ghpages.github.io/coding/abc-defg-hij#system-design&k=SECRET_KEY&h=HOST_FP',
    );
    expect(parseSectionSlugFromHash(new URL(withKeys).hash)).toBe('system-design');

    const unicode = buildSectionLinkUrl(
      'https://ghpages.github.io/coding/abc-defg-hij',
      '系統架構',
    );
    expect(parseSectionSlugFromHash(new URL(unicode).hash)).toBe('系統架構');
    expect(parseSectionSlugFromHash('#s=compressedSnapshot')).toBeNull();
  });

  it('auto-shows outline on desktop only when items exist, and respects manual open/close', () => {
    expect(shouldShowOutlineSidebar('auto', 0, false)).toBe(false);
    expect(shouldShowOutlineSidebar('auto', 2, false)).toBe(true);
    expect(shouldShowOutlineSidebar('auto', 3, true)).toBe(false);
    expect(shouldShowOutlineSidebar('closed', 5, false)).toBe(false);
    expect(shouldShowOutlineSidebar('open', 0, false)).toBe(true);
    expect(shouldShowOutlineSidebar('open', 2, true)).toBe(true);
  });

  it('derives live <title>.md filenames from document headings with safe sanitization', () => {
    expect(deriveMarkdownFilenameFromSource('# System Architecture\n\nBody text')).toBe(
      'System Architecture.md',
    );
    expect(deriveMarkdownFilenameFromSource('## 會議紀錄 / 2026: Q4?\n\nDetails')).toBe(
      '會議紀錄 2026 Q4.md',
    );
    expect(deriveMarkdownFilenameFromSource('## Intro\n\n# Main Title')).toBe('Main Title.md');
    expect(deriveMarkdownFilenameFromSource('No heading here')).toBe('untitled.md');
    expect(deriveMarkdownFilenameFromTitle('notes.md')).toBe('notes.md');
  });
});
