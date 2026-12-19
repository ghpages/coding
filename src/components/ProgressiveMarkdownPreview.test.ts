import { describe, expect, it } from 'vitest';
import {
  INCREMENTAL_BLOCK_STEP,
  INITIAL_BLOCK_BATCH,
  parsePreviewSegments,
} from './ProgressiveMarkdownPreview';

describe('ProgressiveMarkdownPreview segment parser & incremental batching', () => {
  it('splits mixed Markdown prose and fenced code blocks cleanly', () => {
    const md = [
      '# Title Heading',
      '',
      'Intro paragraph with **bold** and `inline`.',
      '',
      '```ts',
      'const x = 42;',
      'console.log(x);',
      '```',
      '',
      '## Next Section',
      '',
      '~~~python',
      'print("tilde fence")',
      '~~~',
    ].join('\n');

    const segments = parsePreviewSegments(md);
    expect(segments).toHaveLength(5);
    expect(segments[0]).toMatchObject({ kind: 'block', block: { type: 'heading', level: 1, text: 'Title Heading' } });
    expect(segments[1]).toMatchObject({ kind: 'block', block: { type: 'paragraph' } });
    expect(segments[2]).toEqual({
      kind: 'code',
      language: 'ts',
      code: 'const x = 42;\nconsole.log(x);',
    });
    expect(segments[3]).toMatchObject({ kind: 'block', block: { type: 'heading', level: 2, text: 'Next Section' } });
    expect(segments[4]).toEqual({
      kind: 'code',
      language: 'python',
      code: 'print("tilde fence")',
    });
  });

  it('handles unclosed trailing code fences gracefully without losing content', () => {
    const md = '# Live Stream\n\n```kotlin\nfun main() {\n  println("streaming")';
    const segments = parsePreviewSegments(md);
    expect(segments).toHaveLength(2);
    expect(segments[1]).toEqual({
      kind: 'code',
      language: 'kotlin',
      code: 'fun main() {\n  println("streaming")',
    });
  });

  it('parses very large documents quickly into incremental first-frame batches', () => {
    const sections = Array.from({ length: 120 }, (_, i) => [
      `## Section ${i + 1}`,
      '',
      `Paragraph body ${i + 1} with enough content to represent a real long Gist.`,
      '',
    ]).flat();
    const bigMd = sections.join('\n');

    const t0 = performance.now();
    const segments = parsePreviewSegments(bigMd);
    const elapsedMs = performance.now() - t0;

    expect(segments.length).toBe(240);
    expect(INITIAL_BLOCK_BATCH).toBeGreaterThan(0);
    expect(INCREMENTAL_BLOCK_STEP).toBeGreaterThan(0);
    expect(segments.length).toBeGreaterThan(INITIAL_BLOCK_BATCH);
    expect(elapsedMs).toBeLessThan(200);
  });
});
