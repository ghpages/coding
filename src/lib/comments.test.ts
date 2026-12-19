import { describe, expect, it } from 'vitest';
import {
  appendCommentReply,
  clampCommentRange,
  createCommentThread,
  findNormalizedQuoteSpans,
  formatRelativeCommentTime,
  layoutMarginCommentCards,
  sanitizeCommentThread,
  shouldShowCommentsSidebar,
  sortCommentThreads,
  toggleResolveThread,
} from './comments';

describe('inline comments model & helpers', () => {
  it('creates, sanitizes, replies to, and resolves/reopens comment threads', () => {
    const thread = createCommentThread({
      id: 'c-1',
      quote: '  end-to-end   encryption  ',
      author: 'Alice',
      color: '#1f6feb',
      text: '  Should we mention AES-256-GCM here?  ',
      createdAt: 1_000,
    });
    expect(thread).not.toBeNull();
    expect(thread?.quote).toBe('end-to-end encryption');
    expect(thread?.text).toBe('Should we mention AES-256-GCM here?');
    expect(thread?.resolved).toBe(false);

    const withReply = appendCommentReply(thread!, {
      id: 'r-1',
      author: 'Bob',
      color: '#2da44e',
      text: 'Yes, good call!',
      createdAt: 2_000,
    });
    expect(withReply?.replies).toHaveLength(1);
    expect(withReply?.replies[0].text).toBe('Yes, good call!');

    const resolved = toggleResolveThread(withReply!, 'Alice', 3_000);
    expect(resolved.resolved).toBe(true);
    expect(resolved.resolvedBy).toBe('Alice');
    expect(resolved.resolvedAt).toBe(3_000);

    const reopened = toggleResolveThread(resolved, 'Bob', 4_000);
    expect(reopened.resolved).toBe(false);
    expect(reopened.resolvedBy).toBeUndefined();
  });

  it('rejects empty comment text or invalid payloads', () => {
    expect(
      createCommentThread({
        id: 'c-empty',
        quote: 'hello',
        author: 'Alice',
        color: '#1f6feb',
        text: '   ',
      }),
    ).toBeNull();
    expect(sanitizeCommentThread(null)).toBeNull();
    expect(sanitizeCommentThread({ id: '', text: 'hi' })).toBeNull();
  });

  it('sorts open threads before resolved threads chronologically', () => {
    const t1 = createCommentThread({
      id: 'c-1',
      quote: 'a',
      author: 'A',
      color: '#1f6feb',
      text: 'first',
      createdAt: 100,
    })!;
    const t2 = toggleResolveThread(
      createCommentThread({
        id: 'c-2',
        quote: 'b',
        author: 'B',
        color: '#2da44e',
        text: 'second',
        createdAt: 50,
      })!,
      'B',
      60,
    );
    const t3 = createCommentThread({
      id: 'c-3',
      quote: 'c',
      author: 'C',
      color: '#8250df',
      text: 'third',
      createdAt: 200,
    })!;

    const sorted = sortCommentThreads([t3, t2, t1]);
    expect(sorted.map((t) => t.id)).toEqual(['c-1', 'c-3', 'c-2']);
  });

  it('auto-shows comments sidebar on desktop only when open comments exist, respecting manual toggles', () => {
    expect(shouldShowCommentsSidebar('auto', 0, false)).toBe(false);
    expect(shouldShowCommentsSidebar('auto', 1, false)).toBe(true);
    expect(shouldShowCommentsSidebar('auto', 2, true)).toBe(false);
    expect(shouldShowCommentsSidebar('closed', 3, false)).toBe(false);
    expect(shouldShowCommentsSidebar('open', 0, true)).toBe(true);
  });

  it('formats relative timestamps cleanly across locales', () => {
    const now = 10_000_000;
    expect(formatRelativeCommentTime(now - 10_000, now)).toBe('just now');
    expect(formatRelativeCommentTime(now - 5 * 60_000, now)).toBe('5m ago');
    expect(formatRelativeCommentTime(now - 3 * 3600_000, now)).toBe('3h ago');
    expect(formatRelativeCommentTime(now - 2 * 86400_000, now)).toBe('2d ago');

    expect(formatRelativeCommentTime(now - 10_000, now, 'zh-TW')).toBe('剛剛');
    expect(formatRelativeCommentTime(now - 5 * 60_000, now, 'zh-TW')).toBe('5 分鐘前');
    expect(formatRelativeCommentTime(now - 3 * 3600_000, now, 'ja')).toBe('3時間前');
    expect(formatRelativeCommentTime(now - 10_000, now, 'ko')).toBe('방금 전');
    expect(formatRelativeCommentTime(now - 3 * 3600_000, now, 'ko')).toBe('3시간 전');
    expect(formatRelativeCommentTime(now - 10_000, now, 'es')).toBe('ahora mismo');
    expect(formatRelativeCommentTime(now - 5 * 60_000, now, 'es')).toBe('hace 5 min');
  });

  it('clamps pending comment ranges safely against document bounds', () => {
    expect(clampCommentRange(4, 18, 100)).toEqual({ from: 4, to: 18 });
    expect(clampCommentRange(18, 4, 100)).toEqual({ from: 4, to: 18 });
    expect(clampCommentRange(-5, 200, 40)).toEqual({ from: 0, to: 40 });
    expect(clampCommentRange(10, 10, 40)).toBeNull();
    expect(clampCommentRange(50, 60, 40)).toBeNull();
  });

  it('lays out floating margin comment cards aligned to anchors without overlapping', () => {
    const layout = layoutMarginCommentCards(
      [
        { id: 'c-2', desiredTop: 50, estimatedHeight: 110 },
        { id: 'c-1', desiredTop: 20, estimatedHeight: 100 },
        { id: 'c-3', desiredTop: 400, estimatedHeight: 90 },
      ],
      10,
    );
    expect(layout.get('c-1')).toBe(20);
    // c-2 wanted 50, pushed down to 20 + 100 + 10 = 130 so it never overlaps c-1
    expect(layout.get('c-2')).toBe(130);
    // c-3 stays aligned at its exact anchor 400
    expect(layout.get('c-3')).toBe(400);
  });

  it('preserves valid anchorFrom/anchorTo offsets and drops invalid ones during sanitization', () => {
    const valid = createCommentThread({
      id: 'c-code',
      quote: 'const x = 1;',
      anchorFrom: 42.9,
      anchorTo: 54.2,
      author: 'Alice',
      color: '#1f6feb',
      text: 'Nice snippet',
      createdAt: 100,
    });
    expect(valid?.anchorFrom).toBe(42);
    expect(valid?.anchorTo).toBe(54);

    const invalid = createCommentThread({
      id: 'c-bad',
      quote: 'const x = 1;',
      anchorFrom: 50,
      anchorTo: 50,
      author: 'Alice',
      color: '#1f6feb',
      text: 'Invalid range',
      createdAt: 100,
    });
    expect(invalid?.anchorFrom).toBeUndefined();
    expect(invalid?.anchorTo).toBeUndefined();
  });

  it('matches normalized quotes back to raw multiline code block character spans', () => {
    const code = 'function greet(name: string) {\n  return `Hi ${name}`;\n}\nconsole.log(greet("world"));';
    const spans = findNormalizedQuoteSpans(code, 'function greet(name: string) { return `Hi ${name}`; }');
    expect(spans).toHaveLength(1);
    expect(code.slice(spans[0].start, spans[0].end)).toBe(
      'function greet(name: string) {\n  return `Hi ${name}`; \n}'.replace(' \n', '\n'),
    );

    const repeated = 'foo bar\n  foo   bar';
    const multi = findNormalizedQuoteSpans(repeated, 'foo bar');
    expect(multi).toHaveLength(2);
    expect(repeated.slice(multi[0].start, multi[0].end)).toBe('foo bar');
    expect(repeated.slice(multi[1].start, multi[1].end)).toBe('foo   bar');
  });
});
