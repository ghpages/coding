export type ActivitySignalKind = 'paste' | 'blur' | 'ai-apply' | 'typed';

export interface ActivitySignalEvent {
  id: string;
  kind: ActivitySignalKind;
  timestamp: number;
  actorName: string;
  actorColor: string;
  /** Inserted characters count (paste / ai-apply / typed). */
  chars?: number;
  /** Inserted line count (paste / ai-apply). */
  lines?: number;
  /** Away duration in milliseconds (blur). */
  durationMs?: number;
  /** When a paste happens right after returning from blur, the away duration in ms. */
  afterBlurDurationMs?: number;
  /** Gap in ms between returning from blur and pasting. */
  sinceReturnMs?: number;
  /** Single-line truncated snippet preview (max 120 chars). */
  preview?: string;
}

export const MAX_ACTIVITY_EVENTS = 300;
export const LARGE_PASTE_CHARS = 40;
export const LARGE_PASTE_LINES = 3;
export const MIN_BLUR_LOG_MS = 2_000;
export const BLUR_TO_PASTE_WINDOW_MS = 8_000;

const VALID_KINDS: ReadonlySet<string> = new Set(['paste', 'blur', 'ai-apply', 'typed']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function countSnippetLines(text: string): number {
  if (!text) return 0;
  return text.replace(/\r\n?/g, '\n').split('\n').length;
}

export function buildPastePreview(text: string, maxLen = 120): string {
  const collapsed = text
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, maxLen - 1)}…`;
}

export function isLargePaste(chars: number, lines: number): boolean {
  return chars >= LARGE_PASTE_CHARS || lines >= LARGE_PASTE_LINES;
}

export function formatActivityDuration(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const totalSec = Math.max(1, Math.round(safeMs / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

function clampNonNegativeInt(value: unknown, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.min(max, Math.round(value));
}

export function sanitizeActivityEvent(raw: unknown, idx: number): ActivitySignalEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Partial<ActivitySignalEvent>;
  if (typeof e.kind !== 'string' || !VALID_KINDS.has(e.kind)) return null;

  const actorName =
    typeof e.actorName === 'string' && e.actorName.trim().length > 0
      ? e.actorName.trim().slice(0, 32)
      : 'Peer';
  const actorColor =
    typeof e.actorColor === 'string' && HEX_COLOR_RE.test(e.actorColor)
      ? e.actorColor
      : '#2f81f7';
  const timestamp =
    typeof e.timestamp === 'number' && Number.isFinite(e.timestamp) && e.timestamp > 0
      ? Math.round(e.timestamp)
      : 0;
  const id =
    typeof e.id === 'string' && e.id.trim().length > 0 ? e.id.slice(0, 64) : `act-${idx}`;

  const chars = clampNonNegativeInt(e.chars, 500_000);
  const lines = clampNonNegativeInt(e.lines, 50_000);
  const durationMs = clampNonNegativeInt(e.durationMs, 24 * 60 * 60 * 1000);
  const afterBlurDurationMs = clampNonNegativeInt(e.afterBlurDurationMs, 24 * 60 * 60 * 1000);
  const sinceReturnMs = clampNonNegativeInt(e.sinceReturnMs, 60_000);
  const preview =
    typeof e.preview === 'string' && e.preview.trim().length > 0
      ? buildPastePreview(e.preview, 120)
      : undefined;

  return {
    id,
    kind: e.kind as ActivitySignalKind,
    timestamp,
    actorName,
    actorColor,
    ...(chars !== undefined ? { chars } : {}),
    ...(lines !== undefined ? { lines } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(afterBlurDurationMs !== undefined ? { afterBlurDurationMs } : {}),
    ...(sinceReturnMs !== undefined ? { sinceReturnMs } : {}),
    ...(preview !== undefined ? { preview } : {}),
  };
}

export interface ActorActivityStats {
  actorName: string;
  actorColor: string;
  typedChars: number;
  pastedChars: number;
  aiChars: number;
  pasteCount: number;
  largePasteCount: number;
  blurCount: number;
  totalBlurMs: number;
  blurThenPasteCount: number;
  aiApplyCount: number;
}

export interface ActivitySignalsSummary {
  typedChars: number;
  pastedChars: number;
  aiChars: number;
  totalChars: number;
  typedPct: number;
  pastedPct: number;
  aiPct: number;
  pasteCount: number;
  largePasteCount: number;
  blurCount: number;
  totalBlurMs: number;
  blurThenPasteCount: number;
  aiApplyCount: number;
  notableEvents: ActivitySignalEvent[];
  byActor: ActorActivityStats[];
}

export function summarizeActivitySignals(
  events: readonly ActivitySignalEvent[],
): ActivitySignalsSummary {
  let typedChars = 0;
  let pastedChars = 0;
  let aiChars = 0;
  let pasteCount = 0;
  let largePasteCount = 0;
  let blurCount = 0;
  let totalBlurMs = 0;
  let blurThenPasteCount = 0;
  let aiApplyCount = 0;

  const notableEvents: ActivitySignalEvent[] = [];
  const actorMap = new Map<string, ActorActivityStats>();

  const getActor = (name: string, color: string): ActorActivityStats => {
    let entry = actorMap.get(name);
    if (!entry) {
      entry = {
        actorName: name,
        actorColor: color,
        typedChars: 0,
        pastedChars: 0,
        aiChars: 0,
        pasteCount: 0,
        largePasteCount: 0,
        blurCount: 0,
        totalBlurMs: 0,
        blurThenPasteCount: 0,
        aiApplyCount: 0,
      };
      actorMap.set(name, entry);
    } else {
      entry.actorColor = color;
    }
    return entry;
  };

  for (const ev of events) {
    const actor = getActor(ev.actorName, ev.actorColor);
    if (ev.kind === 'typed') {
      const c = ev.chars ?? 0;
      typedChars += c;
      actor.typedChars += c;
    } else if (ev.kind === 'paste') {
      const c = ev.chars ?? 0;
      const l = ev.lines ?? 1;
      pastedChars += c;
      pasteCount += 1;
      actor.pastedChars += c;
      actor.pasteCount += 1;
      if (isLargePaste(c, l)) {
        largePasteCount += 1;
        actor.largePasteCount += 1;
      }
      if (ev.afterBlurDurationMs !== undefined && ev.afterBlurDurationMs > 0) {
        blurThenPasteCount += 1;
        actor.blurThenPasteCount += 1;
      }
      notableEvents.push(ev);
    } else if (ev.kind === 'blur') {
      const d = ev.durationMs ?? 0;
      blurCount += 1;
      totalBlurMs += d;
      actor.blurCount += 1;
      actor.totalBlurMs += d;
      notableEvents.push(ev);
    } else if (ev.kind === 'ai-apply') {
      const c = ev.chars ?? 0;
      aiChars += c;
      aiApplyCount += 1;
      actor.aiChars += c;
      actor.aiApplyCount += 1;
      notableEvents.push(ev);
    }
  }

  const totalChars = typedChars + pastedChars + aiChars;
  let typedPct = 0;
  let pastedPct = 0;
  let aiPct = 0;
  if (totalChars > 0) {
    typedPct = Math.round((typedChars / totalChars) * 100);
    pastedPct = Math.round((pastedChars / totalChars) * 100);
    aiPct = Math.max(0, 100 - typedPct - pastedPct);
  }

  // Newest first for the chronological event log
  notableEvents.sort((a, b) => b.timestamp - a.timestamp);

  return {
    typedChars,
    pastedChars,
    aiChars,
    totalChars,
    typedPct,
    pastedPct,
    aiPct,
    pasteCount,
    largePasteCount,
    blurCount,
    totalBlurMs,
    blurThenPasteCount,
    aiApplyCount,
    notableEvents,
    byActor: Array.from(actorMap.values()),
  };
}
