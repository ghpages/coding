import { sanitizeDisplayName, sanitizeHexColor } from './defaults';
import { translate, type AppLocale } from './i18n';

export type CommentAnchorScope = 'selection' | 'block';

export interface PendingCommentTarget {
  from: number;
  to: number;
  quote: string;
  scope: CommentAnchorScope;
  /** Optional vertical anchor position (px relative to article wrapper) for inline margin composer */
  top?: number;
}

export interface CommentReply {
  id: string;
  author: string;
  color: string;
  text: string;
  createdAt: number;
}

export interface CommentThread {
  id: string;
  /** Quoted anchor text from the document */
  quote: string;
  /** Optional ProseMirror anchor offsets (used for code blocks / nodes that disallow inline marks) */
  anchorFrom?: number;
  anchorTo?: number;
  author: string;
  color: string;
  text: string;
  createdAt: number;
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: number;
  replies: CommentReply[];
}

export type CommentsSidebarPref = 'auto' | 'open' | 'closed';

export const MAX_COMMENT_THREADS = 200;
export const MAX_COMMENT_REPLIES = 100;
const MAX_COMMENT_TEXT_CHARS = 2_000;
const MAX_QUOTE_CHARS = 240;

export function sanitizeCommentText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, MAX_COMMENT_TEXT_CHARS);
}

export function sanitizeCommentQuote(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_QUOTE_CHARS);
}

export function sanitizeCommentReply(raw: unknown): CommentReply | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<CommentReply>;
  const id = typeof r.id === 'string' && r.id.trim().length > 0 ? r.id.trim().slice(0, 64) : null;
  const text = sanitizeCommentText(r.text);
  if (!id || !text) return null;
  return {
    id,
    author: sanitizeDisplayName(r.author),
    color: sanitizeHexColor(r.color),
    text,
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : 0,
  };
}

export function sanitizeCommentThread(raw: unknown): CommentThread | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Partial<CommentThread>;
  const id = typeof t.id === 'string' && t.id.trim().length > 0 ? t.id.trim().slice(0, 64) : null;
  const text = sanitizeCommentText(t.text);
  if (!id || !text) return null;
  const rawReplies = Array.isArray(t.replies) ? t.replies : [];
  const replies: CommentReply[] = [];
  for (const item of rawReplies.slice(-MAX_COMMENT_REPLIES)) {
    const clean = sanitizeCommentReply(item);
    if (clean) replies.push(clean);
  }
  const resolved = Boolean(t.resolved);
  const rawFrom =
    typeof t.anchorFrom === 'number' && Number.isFinite(t.anchorFrom)
      ? Math.floor(t.anchorFrom)
      : undefined;
  const rawTo =
    typeof t.anchorTo === 'number' && Number.isFinite(t.anchorTo)
      ? Math.floor(t.anchorTo)
      : undefined;
  const hasValidAnchor =
    rawFrom !== undefined && rawTo !== undefined && rawFrom >= 1 && rawTo > rawFrom;
  return {
    id,
    quote: sanitizeCommentQuote(t.quote),
    ...(hasValidAnchor ? { anchorFrom: rawFrom, anchorTo: rawTo } : {}),
    author: sanitizeDisplayName(t.author),
    color: sanitizeHexColor(t.color),
    text,
    createdAt: typeof t.createdAt === 'number' && Number.isFinite(t.createdAt) ? t.createdAt : 0,
    resolved,
    resolvedBy: resolved && typeof t.resolvedBy === 'string' ? sanitizeDisplayName(t.resolvedBy) : undefined,
    resolvedAt:
      resolved && typeof t.resolvedAt === 'number' && Number.isFinite(t.resolvedAt)
        ? t.resolvedAt
        : undefined,
    replies,
  };
}

export function createCommentThread(params: {
  id: string;
  quote: string;
  anchorFrom?: number;
  anchorTo?: number;
  author: string;
  color: string;
  text: string;
  createdAt?: number;
}): CommentThread | null {
  return sanitizeCommentThread({
    id: params.id,
    quote: params.quote,
    anchorFrom: params.anchorFrom,
    anchorTo: params.anchorTo,
    author: params.author,
    color: params.color,
    text: params.text,
    createdAt: params.createdAt ?? Date.now(),
    resolved: false,
    replies: [],
  });
}

export function appendCommentReply(
  thread: CommentThread,
  reply: { id: string; author: string; color: string; text: string; createdAt?: number },
): CommentThread | null {
  const cleanReply = sanitizeCommentReply({
    ...reply,
    createdAt: reply.createdAt ?? Date.now(),
  });
  if (!cleanReply) return null;
  return {
    ...thread,
    replies: [...thread.replies.slice(-(MAX_COMMENT_REPLIES - 1)), cleanReply],
  };
}

export function toggleResolveThread(
  thread: CommentThread,
  actorName: string,
  now = Date.now(),
): CommentThread {
  if (thread.resolved) {
    return {
      ...thread,
      resolved: false,
      resolvedBy: undefined,
      resolvedAt: undefined,
    };
  }
  return {
    ...thread,
    resolved: true,
    resolvedBy: sanitizeDisplayName(actorName),
    resolvedAt: now,
  };
}

export function sortCommentThreads(threads: CommentThread[]): CommentThread[] {
  return [...threads].sort((a, b) => {
    if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
    return a.createdAt - b.createdAt;
  });
}

/**
 * Resolves whether the Markdown Comments sidebar should be visible:
 * - Default (`'auto'`): hidden when there are no open comments; auto-shown on wide desktop once open comments exist.
 * - On compact viewports, `'auto'` stays collapsed so it never crowds the editor.
 * - Explicit `'open'` / `'closed'` always respect manual toggles.
 */
export function shouldShowCommentsSidebar(
  pref: CommentsSidebarPref,
  openCount: number,
  isCompactViewport: boolean,
): boolean {
  if (pref === 'open') return true;
  if (pref === 'closed') return false;
  if (isCompactViewport) return false;
  return openCount > 0;
}

/**
 * Safely clamps a pending `[from, to]` ProseMirror selection range against the current
 * document size so concurrent remote edits can never throw RangeError when applying a mark.
 */
export function clampCommentRange(
  from: number,
  to: number,
  docSize: number,
): { from: number; to: number } | null {
  if (!Number.isFinite(from) || !Number.isFinite(to) || !Number.isFinite(docSize) || docSize < 2) {
    return null;
  }
  const start = Math.max(0, Math.min(Math.floor(Math.min(from, to)), docSize));
  const end = Math.max(0, Math.min(Math.floor(Math.max(from, to)), docSize));
  if (end <= start) return null;
  return { from: start, to: end };
}

/**
 * Matches a whitespace-normalized comment quote against raw textblock content
 * (e.g. a multiline code block containing newlines and indentation) and returns
 * every matching raw character span `{ start, end }` inside `blockText`.
 */
export function findNormalizedQuoteSpans(
  blockText: string,
  normalizedQuote: string,
): Array<{ start: number; end: number }> {
  const needle = sanitizeCommentQuote(normalizedQuote);
  if (!needle || !blockText) return [];

  let norm = '';
  const rawIndices: number[] = [];
  let inWhitespace = false;

  for (let i = 0; i < blockText.length; i += 1) {
    const ch = blockText[i];
    if (/\s/.test(ch)) {
      if (norm.length > 0 && !inWhitespace) {
        norm += ' ';
        rawIndices.push(i);
        inWhitespace = true;
      }
    } else {
      norm += ch;
      rawIndices.push(i);
      inWhitespace = false;
    }
  }
  if (norm.endsWith(' ')) {
    norm = norm.slice(0, -1);
    rawIndices.pop();
  }
  if (norm.length < needle.length) return [];

  const spans: Array<{ start: number; end: number }> = [];
  let searchFrom = 0;
  while (searchFrom <= norm.length - needle.length) {
    const idx = norm.indexOf(needle, searchFrom);
    if (idx === -1) break;
    const rawStart = rawIndices[idx];
    const rawEnd = rawIndices[idx + needle.length - 1] + 1;
    if (rawEnd > rawStart) {
      spans.push({ start: rawStart, end: rawEnd });
    }
    searchFrom = idx + 1;
  }
  return spans;
}

export interface MarginCommentLayoutInput {
  id: string;
  desiredTop: number;
  estimatedHeight: number;
}

/**
 * Computes collision-free vertical `top` positions (px) for Google Docs-style floating
 * margin comment cards aligned beside their document highlights.
 */
export function layoutMarginCommentCards(
  items: readonly MarginCommentLayoutInput[],
  gap = 10,
): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.desiredTop - b.desiredTop);
  const positions = new Map<string, number>();
  let cursorY = 0;

  for (const item of sorted) {
    const safeDesired = Math.max(0, Math.round(item.desiredTop));
    const placedTop = Math.max(safeDesired, cursorY);
    positions.set(item.id, placedTop);
    cursorY = placedTop + Math.max(60, Math.round(item.estimatedHeight)) + gap;
  }

  return positions;
}

export function formatRelativeCommentTime(
  timestamp: number,
  now = Date.now(),
  locale: AppLocale = 'en',
): string {
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 45) return translate(locale, 'comments.time.justNow');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return translate(locale, 'comments.time.minutesAgo', { count: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return translate(locale, 'comments.time.hoursAgo', { count: diffHr });
  const diffDay = Math.floor(diffHr / 24);
  return translate(locale, 'comments.time.daysAgo', { count: diffDay });
}
