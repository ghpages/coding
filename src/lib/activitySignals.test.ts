import { describe, expect, it } from 'vitest';
import {
  buildPastePreview,
  countSnippetLines,
  formatActivityDuration,
  isLargePaste,
  sanitizeActivityEvent,
  summarizeActivitySignals,
  type ActivitySignalEvent,
} from './activitySignals';

describe('activitySignals', () => {
  it('sanitizes untrusted peer activity payloads safely', () => {
    expect(sanitizeActivityEvent(null, 0)).toBeNull();
    expect(sanitizeActivityEvent({ kind: 'unknown' }, 0)).toBeNull();

    const cleaned = sanitizeActivityEvent(
      {
        id: 'ev-1',
        kind: 'paste',
        timestamp: 1700000000000,
        actorName: '  Alice  ',
        actorColor: 'javascript:alert(1)',
        chars: 120,
        lines: 5,
        afterBlurDurationMs: 14_200,
        preview: 'function solve(arr) {\n\treturn arr.sort();\n}',
      },
      0,
    );

    expect(cleaned).toEqual({
      id: 'ev-1',
      kind: 'paste',
      timestamp: 1700000000000,
      actorName: 'Alice',
      actorColor: '#2f81f7',
      chars: 120,
      lines: 5,
      afterBlurDurationMs: 14_200,
      preview: 'function solve(arr) { return arr.sort(); }',
    });
  });

  it('computes typed/pasted/ai provenance percentages, large pastes, and blur->paste correlations', () => {
    const events: ActivitySignalEvent[] = [
      {
        id: '1',
        kind: 'typed',
        timestamp: 1000,
        actorName: 'Candidate',
        actorColor: '#3fb950',
        chars: 100,
      },
      {
        id: '2',
        kind: 'blur',
        timestamp: 5000,
        actorName: 'Candidate',
        actorColor: '#3fb950',
        durationMs: 14_000,
      },
      {
        id: '3',
        kind: 'paste',
        timestamp: 7000,
        actorName: 'Candidate',
        actorColor: '#3fb950',
        chars: 250,
        lines: 12,
        afterBlurDurationMs: 14_000,
        sinceReturnMs: 1800,
        preview: 'function dp(n) { ... }',
      },
      {
        id: '4',
        kind: 'ai-apply',
        timestamp: 9000,
        actorName: 'Candidate',
        actorColor: '#3fb950',
        chars: 150,
        lines: 6,
      },
      {
        id: '5',
        kind: 'paste',
        timestamp: 11000,
        actorName: 'Candidate',
        actorColor: '#3fb950',
        chars: 10,
        lines: 1,
      },
    ];

    const summary = summarizeActivitySignals(events);
    expect(summary.totalChars).toBe(510);
    expect(summary.typedChars).toBe(100);
    expect(summary.pastedChars).toBe(260);
    expect(summary.aiChars).toBe(150);
    expect(summary.typedPct + summary.pastedPct + summary.aiPct).toBe(100);
    expect(summary.pasteCount).toBe(2);
    expect(summary.largePasteCount).toBe(1);
    expect(summary.blurCount).toBe(1);
    expect(summary.totalBlurMs).toBe(14_000);
    expect(summary.blurThenPasteCount).toBe(1);
    expect(summary.aiApplyCount).toBe(1);
    // Notable events exclude low-level 'typed' batches and are sorted newest-first
    expect(summary.notableEvents.map((e) => e.id)).toEqual(['5', '4', '3', '2']);
    expect(summary.byActor).toHaveLength(1);
    expect(summary.byActor[0].actorName).toBe('Candidate');
  });

  it('formats durations, line counts, large paste thresholds, and truncated previews cleanly', () => {
    expect(countSnippetLines('')).toBe(0);
    expect(countSnippetLines('a\nb\nc')).toBe(3);
    expect(isLargePaste(45, 1)).toBe(true);
    expect(isLargePaste(12, 3)).toBe(true);
    expect(isLargePaste(12, 1)).toBe(false);
    expect(formatActivityDuration(14_200)).toBe('14s');
    expect(formatActivityDuration(125_000)).toBe('2m 5s');
    expect(formatActivityDuration(120_000)).toBe('2m');
    expect(buildPastePreview('a'.repeat(150), 20)).toBe(`${'a'.repeat(19)}…`);
  });
});
