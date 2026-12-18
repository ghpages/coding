import { sanitizeDisplayName, sanitizeHexColor } from './defaults';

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
  return {
    id,
    quote: sanitizeCommentQuote(t.quote),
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
  author: string;
  color: string;
  text: string;
  createdAt?: number;
}): CommentThread | null {
  return sanitizeCommentThread({
    id: params.id,
    quote: params.quote,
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

export function formatRelativeCommentTime(timestamp: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 45) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}
