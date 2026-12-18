import * as Y from 'yjs';
import { sanitizeDisplayName, sanitizeHexColor } from './defaults';
import { translate, type AppLocale } from './i18n';

export interface AuthorDirectoryEntry {
  name: string;
  color: string;
  updatedAt: number;
}

export interface AuthorContribution {
  name: string;
  color: string;
  chars: number;
  share: number;
  lastOrder: number;
}

export type AuthorBarsPref = 'auto' | 'on' | 'off';

export function resolveAuthorBarsVisible(
  pref: AuthorBarsPref,
  distinctAuthors: number,
  peerCount: number,
): boolean {
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  return distinctAuthors > 1 || peerCount > 1;
}

export interface LineAuthorAttribution {
  /** Author who contributed the most characters to this line/block */
  primary: AuthorContribution;
  /** Author who made the most recent edit on this line/block */
  lastEditor: AuthorContribution;
  /** Secondary bar color shown on the bottom 32% when multiple authors co-edited this line/block */
  secondary: AuthorContribution | null;
  /** All distinct authors who contributed to this line/block, ordered by contribution share desc */
  contributors: AuthorContribution[];
  /** Total distinct authors who contributed to this line/block */
  authorCount: number;
}

export type ResolveAuthorFn = (clientId: number) => AuthorDirectoryEntry | null;
export type GetItemOrderFn = (clientId: number, clock: number) => number;

interface MutableBucket {
  byAuthor: Map<string, AuthorContribution>;
  totalChars: number;
}

function recordChars(
  bucket: MutableBucket,
  author: AuthorDirectoryEntry,
  chars: number,
  order: number,
): void {
  if (chars <= 0) return;
  const key = `${author.name}\0${author.color.toLowerCase()}`;
  const existing = bucket.byAuthor.get(key);
  if (existing) {
    existing.chars += chars;
    if (order > existing.lastOrder) {
      existing.lastOrder = order;
    }
  } else {
    bucket.byAuthor.set(key, {
      name: author.name,
      color: author.color,
      chars,
      share: 0,
      lastOrder: order,
    });
  }
  bucket.totalChars += chars;
}

function finalizeBucket(bucket: MutableBucket): LineAuthorAttribution | null {
  if (bucket.totalChars <= 0 || bucket.byAuthor.size === 0) return null;
  const entries = Array.from(bucket.byAuthor.values());
  for (const e of entries) {
    e.share = e.chars / bucket.totalChars;
  }

  // Primary = most characters contributed (tie-break by most recent order)
  const byMost = [...entries].sort((a, b) =>
    b.chars !== a.chars ? b.chars - a.chars : b.lastOrder - a.lastOrder,
  );
  const primary = byMost[0];

  // Last editor = highest edit order (tie-break by most characters)
  const byRecent = [...entries].sort((a, b) =>
    b.lastOrder !== a.lastOrder ? b.lastOrder - a.lastOrder : b.chars - a.chars,
  );
  const lastEditor = byRecent[0];

  let secondary: AuthorContribution | null = null;
  if (entries.length > 1) {
    secondary =
      lastEditor.name !== primary.name || lastEditor.color !== primary.color
        ? lastEditor
        : byMost[1];
  }

  return {
    primary,
    lastEditor,
    secondary,
    contributors: byMost,
    authorCount: entries.length,
  };
}

export function sanitizeAuthorEntry(raw: unknown): AuthorDirectoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Partial<AuthorDirectoryEntry>;
  if (typeof entry.name !== 'string' || !entry.name.trim()) return null;
  return {
    name: sanitizeDisplayName(entry.name),
    color: sanitizeHexColor(entry.color),
    updatedAt:
      typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)
        ? entry.updatedAt
        : 0,
  };
}

/**
 * Walks Yjs `Y.Text` CRDT items to compute per-line (1-based) author attribution.
 * Handles multi-author co-edited lines by tracking BOTH dominant (most chars) and last editor.
 */
export function computeYTextLineAttributions(
  yText: Y.Text,
  resolveAuthor: ResolveAuthorFn,
  getItemOrder: GetItemOrderFn = (_clientId, clock) => clock,
): { lines: Map<number, LineAuthorAttribution>; distinctAuthors: number } {
  const buckets = new Map<number, MutableBucket>();
  const globalAuthors = new Set<string>();
  let lineNo = 1;

  // Walk Yjs internal item linked list (non-deleted string contents)
  let item = (yText as unknown as { _start: Y.Item | null })._start;
  while (item) {
    if (!item.deleted && item.content instanceof Y.ContentString) {
      const str = item.content.str;
      const author = resolveAuthor(item.id.client);
      const order = getItemOrder(item.id.client, item.id.clock);

      let segmentStart = 0;
      for (let i = 0; i <= str.length; i++) {
        if (i === str.length || str.charCodeAt(i) === 10 /* '\n' */) {
          if (i > segmentStart && author) {
            const slice = str.slice(segmentStart, i);
            const nonSpaceLen = slice.replace(/\s+/g, '').length;
            if (nonSpaceLen > 0) {
              let bucket = buckets.get(lineNo);
              if (!bucket) {
                bucket = { byAuthor: new Map(), totalChars: 0 };
                buckets.set(lineNo, bucket);
              }
              recordChars(bucket, author, nonSpaceLen, order);
              globalAuthors.add(`${author.name}\0${author.color.toLowerCase()}`);
            }
          }
          if (i < str.length) {
            lineNo += 1;
          }
          segmentStart = i + 1;
        }
      }
    }
    item = item.right;
  }

  const lines = new Map<number, LineAuthorAttribution>();
  for (const [ln, bucket] of buckets) {
    const finalized = finalizeBucket(bucket);
    if (finalized) {
      lines.set(ln, finalized);
    }
  }
  return { lines, distinctAuthors: globalAuthors.size };
}

function collectXmlNodeAttribution(
  node: Y.AbstractType<unknown>,
  bucket: MutableBucket,
  globalAuthors: Set<string>,
  resolveAuthor: ResolveAuthorFn,
  getItemOrder: GetItemOrderFn,
): void {
  let item = (node as unknown as { _start: Y.Item | null })._start;
  while (item) {
    if (!item.deleted) {
      const author = resolveAuthor(item.id.client);
      const order = getItemOrder(item.id.client, item.id.clock);
      if (item.content instanceof Y.ContentString) {
        const nonSpaceLen = item.content.str.replace(/\s+/g, '').length;
        if (nonSpaceLen > 0 && author) {
          recordChars(bucket, author, nonSpaceLen, order);
          globalAuthors.add(`${author.name}\0${author.color.toLowerCase()}`);
        }
      } else if (item.content instanceof Y.ContentType) {
        const child = item.content.type;
        if (child) {
          collectXmlNodeAttribution(child, bucket, globalAuthors, resolveAuthor, getItemOrder);
        }
      }
    }
    item = item.right;
  }
}

/**
 * Walks Yjs `Y.XmlFragment` top-level ProseMirror blocks to compute per-block (0-based)
 * author attribution for Markdown Doc mode.
 */
export function computeYMarkdownBlockAttributions(
  yMarkdown: Y.XmlFragment,
  resolveAuthor: ResolveAuthorFn,
  getItemOrder: GetItemOrderFn = (_clientId, clock) => clock,
): { blocks: Map<number, LineAuthorAttribution>; distinctAuthors: number } {
  const blocks = new Map<number, LineAuthorAttribution>();
  const globalAuthors = new Set<string>();
  let blockIndex = 0;

  let item = (yMarkdown as unknown as { _start: Y.Item | null })._start;
  while (item) {
    if (!item.deleted && item.content instanceof Y.ContentType) {
      const child = item.content.type;
      if (child) {
        const bucket: MutableBucket = { byAuthor: new Map(), totalChars: 0 };
        collectXmlNodeAttribution(child, bucket, globalAuthors, resolveAuthor, getItemOrder);
        const finalized = finalizeBucket(bucket);
        if (finalized) {
          blocks.set(blockIndex, finalized);
        }
        blockIndex += 1;
      }
    }
    item = item.right;
  }

  return { blocks, distinctAuthors: globalAuthors.size };
}

export function formatAuthorAttributionTooltip(
  attr: LineAuthorAttribution,
  locale: AppLocale = 'en',
): string {
  if (attr.authorCount <= 1) {
    return translate(locale, 'author.singleTooltip', { name: attr.primary.name });
  }
  const pct = Math.max(1, Math.round(attr.primary.share * 100));
  const extra = attr.authorCount > 2 ? ` (+${attr.authorCount - 2})` : '';
  return (
    translate(locale, 'author.multiTooltip', {
      primary: attr.primary.name,
      percent: pct,
      last: attr.lastEditor.name,
    }) + extra
  );
}
