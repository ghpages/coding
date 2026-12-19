import { useEffect, useRef } from 'react';
import {
  BLUR_TO_PASTE_WINDOW_MS,
  MIN_BLUR_LOG_MS,
  buildPastePreview,
  countSnippetLines,
  isLargePaste,
} from '@/lib/activitySignals';
import type { CollabSession } from '@/lib/collab';

const TYPED_BATCH_FLUSH_MS = 5_000;

interface UseActivitySignalsTrackerParams {
  session: CollabSession | null;
  enabled: boolean;
  isLockedOut: boolean;
  readOnly: boolean;
  actorName: string;
  actorColor: string;
  onLargePaste?: () => void;
}

function isInsideEditorTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('.cm-editor, .markdown-prose'));
}

/**
 * Captures factual, transparent editing provenance signals ONLY while the room's
 * opt-in Activity Signals mode is enabled:
 * - Editor paste events (char/line counts, snippet preview, blur->paste correlation)
 * - Tab/window away durations (>= 2s)
 * - Debounced typed character batches (every 5s) for Typed vs Pasted vs AI provenance ratio
 */
export function useActivitySignalsTracker({
  session,
  enabled,
  isLockedOut,
  readOnly,
  actorName,
  actorColor,
  onLargePaste,
}: UseActivitySignalsTrackerParams): void {
  const actorRef = useRef({ name: actorName, color: actorColor });
  actorRef.current = { name: actorName, color: actorColor };

  const onLargePasteRef = useRef(onLargePaste);
  onLargePasteRef.current = onLargePaste;

  useEffect(() => {
    if (!session || !enabled || isLockedOut || readOnly) return;

    let blurStartedAt: number | null = null;
    let lastReturn: { returnedAt: number; awayDurationMs: number } | null = null;
    let pendingTypedChars = 0;
    let typedFlushTimer: ReturnType<typeof setTimeout> | null = null;

    const flushTypedChars = () => {
      if (typedFlushTimer) {
        clearTimeout(typedFlushTimer);
        typedFlushTimer = null;
      }
      if (pendingTypedChars <= 0) return;
      const chars = pendingTypedChars;
      pendingTypedChars = 0;
      session.recordActivityEvent({
        kind: 'typed',
        chars,
        actorName: actorRef.current.name,
        actorColor: actorRef.current.color,
      });
    };

    const scheduleTypedFlush = () => {
      if (typedFlushTimer) return;
      typedFlushTimer = setTimeout(flushTypedChars, TYPED_BATCH_FLUSH_MS);
    };

    const markAway = () => {
      if (blurStartedAt === null) {
        blurStartedAt = Date.now();
      }
      flushTypedChars();
    };

    const markReturned = () => {
      if (blurStartedAt === null) return;
      const now = Date.now();
      const awayDurationMs = now - blurStartedAt;
      blurStartedAt = null;
      if (awayDurationMs >= MIN_BLUR_LOG_MS) {
        lastReturn = { returnedAt: now, awayDurationMs };
        session.recordActivityEvent({
          kind: 'blur',
          durationMs: awayDurationMs,
          actorName: actorRef.current.name,
          actorColor: actorRef.current.color,
        });
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        markAway();
      } else {
        markReturned();
      }
    };

    const handleWindowBlur = () => {
      markAway();
    };

    const handleWindowFocus = () => {
      if (!document.hidden) {
        markReturned();
      }
    };

    const handlePaste = (e: ClipboardEvent) => {
      if (!isInsideEditorTarget(e.target)) return;
      const pasted = e.clipboardData?.getData('text/plain') ?? '';
      if (!pasted) return;
      flushTypedChars();

      const now = Date.now();
      const chars = pasted.length;
      const lines = countSnippetLines(pasted);
      const preview = buildPastePreview(pasted);

      let afterBlurDurationMs: number | undefined;
      let sinceReturnMs: number | undefined;
      if (lastReturn && now - lastReturn.returnedAt <= BLUR_TO_PASTE_WINDOW_MS) {
        afterBlurDurationMs = lastReturn.awayDurationMs;
        sinceReturnMs = Math.max(0, now - lastReturn.returnedAt);
        lastReturn = null;
      }

      session.recordActivityEvent({
        kind: 'paste',
        chars,
        lines,
        preview,
        ...(afterBlurDurationMs !== undefined ? { afterBlurDurationMs, sinceReturnMs } : {}),
        actorName: actorRef.current.name,
        actorColor: actorRef.current.color,
      });

      if (isLargePaste(chars, lines)) {
        // Record a snapshot shortly after the paste commits so Playback shows the exact jump
        window.setTimeout(() => {
          onLargePasteRef.current?.();
        }, 120);
      }
    };

    const handleInput = (e: Event) => {
      if (!isInsideEditorTarget(e.target)) return;
      const ie = e as InputEvent;
      const inputType = typeof ie.inputType === 'string' ? ie.inputType : '';
      if (
        inputType === 'insertFromPaste' ||
        inputType === 'insertFromDrop' ||
        inputType === 'historyUndo' ||
        inputType === 'historyRedo'
      ) {
        return;
      }
      if (inputType.startsWith('insert')) {
        const added = typeof ie.data === 'string' && ie.data.length > 0 ? ie.data.length : 1;
        // Guard against synthetic bulk inserts pretending to be single-keystroke input
        if (added <= 16) {
          pendingTypedChars += added;
          scheduleTypedFlush();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('paste', handlePaste, true);
    document.addEventListener('input', handleInput, true);

    return () => {
      flushTypedChars();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('paste', handlePaste, true);
      document.removeEventListener('input', handleInput, true);
    };
  }, [enabled, isLockedOut, readOnly, session]);
}
