import { describe, expect, it } from 'vitest';
import { collapseDiffContext, computeLineDiff, computeShortHash } from './lineDiff';

describe('lineDiff & short hash utilities', () => {
  it('returns zero changes for identical strings', () => {
    const res = computeLineDiff('a\nb\nc', 'a\nb\nc');
    expect(res.hasChanges).toBe(false);
    expect(res.additions).toBe(0);
    expect(res.deletions).toBe(0);
    expect(res.lines).toHaveLength(3);
    expect(collapseDiffContext(res.lines)).toEqual([]);
  });

  it('computes accurate LCS additions, deletions, and line numbers', () => {
    const oldText = ['line 1', 'line 2', 'line 3', 'line 4'].join('\n');
    const newText = ['line 1', 'line 2 modified', 'line 3', 'line 4', 'line 5'].join('\n');

    const res = computeLineDiff(oldText, newText);
    expect(res.hasChanges).toBe(true);
    expect(res.additions).toBe(2);
    expect(res.deletions).toBe(1);

    const addedTexts = res.lines.filter((l) => l.type === 'add').map((l) => l.text);
    const delTexts = res.lines.filter((l) => l.type === 'del').map((l) => l.text);
    expect(addedTexts).toEqual(['line 2 modified', 'line 5']);
    expect(delTexts).toEqual(['line 2']);
  });

  it('collapses long stretches of unchanged context into compact hunks', () => {
    const oldLines = Array.from({ length: 20 }, (_, i) => `row ${i + 1}`);
    const newLines = [...oldLines];
    newLines[10] = 'row 11 UPDATED';

    const res = computeLineDiff(oldLines.join('\n'), newLines.join('\n'));
    const collapsed = collapseDiffContext(res.lines, 2);

    const hunks = collapsed.filter((item) => item.type === 'hunk');
    expect(hunks).toHaveLength(2);
    expect(collapsed.some((item) => item.type === 'add' && item.text === 'row 11 UPDATED')).toBe(
      true,
    );
  });

  it('produces deterministic 7-character git-style short hashes', () => {
    const h1 = computeShortHash('javascript', 'console.log(1);', 1000);
    const h2 = computeShortHash('javascript', 'console.log(1);', 1000);
    const h3 = computeShortHash('javascript', 'console.log(2);', 1000);

    expect(h1).toMatch(/^[0-9a-f]{7}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });
});
