import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditHistoryTracker } from './editHistory';
import { resetMemorySessionStoreForTests } from './sessionStore';
import type { EditRevision } from '@/types';

describe('EditHistoryTracker (idle-debounced Git-like history)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetMemorySessionStoreForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('records an automatic revision after idle period and deduplicates unchanged buffers', async () => {
    const snapshots: EditRevision[][] = [];
    const tracker = new EditHistoryTracker({
      roomId: 'hist-room-1',
      idleMs: 3000,
      onChange: (revs) => snapshots.push(revs),
    });

    await tracker.recordNow('initial', {
      code: 'const x = 1;',
      language: 'javascript',
      authorName: 'Alice',
      authorColor: '#2f81f7',
    });
    expect(tracker.getRevisions()).toHaveLength(1);
    expect(tracker.getLatest()?.summary).toBe('Initial buffer');

    // Rapid typing resets idle timer
    tracker.scheduleIdleRecord({
      code: 'const x = 10;',
      language: 'javascript',
      authorName: 'Alice',
      authorColor: '#2f81f7',
    });
    await vi.advanceTimersByTimeAsync(2000);
    expect(tracker.getRevisions()).toHaveLength(1);

    tracker.scheduleIdleRecord({
      code: 'const x = 10;\nconsole.log(x);',
      language: 'javascript',
      authorName: 'Alice',
      authorColor: '#2f81f7',
    });
    await vi.advanceTimersByTimeAsync(3100);

    expect(tracker.getRevisions()).toHaveLength(2);
    expect(tracker.getLatest()?.trigger).toBe('idle');
    expect(tracker.getLatest()?.additions).toBe(2);
    expect(tracker.getLatest()?.deletions).toBe(1);

    // Unchanged 'run' record should be deduplicated
    const dup = await tracker.recordNow('run', {
      code: 'const x = 10;\nconsole.log(x);',
      language: 'javascript',
      authorName: 'Alice',
      authorColor: '#2f81f7',
    });
    expect(dup).toBeNull();
    expect(tracker.getRevisions()).toHaveLength(2);

    // Manual checkpoint always records even if code didn't change
    const cp = await tracker.recordNow(
      'checkpoint',
      {
        code: 'const x = 10;\nconsole.log(x);',
        language: 'javascript',
        authorName: 'Alice',
        authorColor: '#2f81f7',
      },
      'Working solution v1',
    );
    expect(cp?.summary).toBe('Working solution v1');
    expect(tracker.getRevisions()).toHaveLength(3);
    expect(snapshots.length).toBeGreaterThanOrEqual(3);

    tracker.destroy();
  });
});
