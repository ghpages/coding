import { describe, expect, it } from 'vitest';
import {
  cleanHeadingText,
  extractMarkdownOutline,
  shouldShowOutlineSidebar,
} from './markdownOutline';

describe('markdownOutline', () => {
  it('cleans inline markdown syntax from heading titles', () => {
    expect(cleanHeadingText('**Bold** and `code` [link](https://example.com) ###')).toBe(
      'Bold and code link',
    );
    expect(cleanHeadingText('~~Old~~ _italic_ title')).toBe('Old italic title');
  });

  it('extracts ATX headings with line numbers while ignoring fenced code blocks', () => {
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
    ].join('\n');

    expect(extractMarkdownOutline(md)).toEqual([
      { id: 'md-h-0', level: 1, text: 'Main Title', headingIndex: 0, line: 1 },
      { id: 'md-h-1', level: 2, text: 'Section One', headingIndex: 1, line: 9 },
      { id: 'md-h-2', level: 3, text: 'Subsection API', headingIndex: 2, line: 13 },
      { id: 'md-h-3', level: 4, text: 'Deep Note', headingIndex: 3, line: 14 },
    ]);
  });

  it('returns empty array when document has no headings', () => {
    expect(extractMarkdownOutline('Just plain text\n\n- a bullet\n- another')).toEqual([]);
    expect(extractMarkdownOutline('')).toEqual([]);
  });

  it('auto-shows outline on desktop only when items exist, and respects manual open/close', () => {
    // Auto mode: hidden when empty, visible when headings exist on desktop
    expect(shouldShowOutlineSidebar('auto', 0, false)).toBe(false);
    expect(shouldShowOutlineSidebar('auto', 2, false)).toBe(true);

    // Compact viewport: auto stays hidden so it does not crowd small screens
    expect(shouldShowOutlineSidebar('auto', 3, true)).toBe(false);

    // Manual override always wins
    expect(shouldShowOutlineSidebar('closed', 5, false)).toBe(false);
    expect(shouldShowOutlineSidebar('open', 0, false)).toBe(true);
    expect(shouldShowOutlineSidebar('open', 2, true)).toBe(true);
  });
});
