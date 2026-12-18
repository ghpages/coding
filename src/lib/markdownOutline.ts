export interface MarkdownOutlineItem {
  id: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  /** URL-friendly anchor slug (unique within the document, supports Unicode/CJK) */
  slug: string;
  /** 0-based index among all headings in document order */
  headingIndex: number;
  /** Optional 0-based top-level ProseMirror block index (Doc mode) */
  blockIndex?: number;
  /** Optional ProseMirror document position (Doc mode) */
  pos?: number;
  /** Optional 1-based line number (Source mode) */
  line?: number;
}

export interface HeadingSectionRange {
  id: string;
  slug: string;
  level: number;
  headingIndex: number;
  blockIndex: number;
  /** Inclusive end block index owned by this heading section */
  endBlockIndex: number;
  /** Number of child blocks inside this heading section */
  childCount: number;
}

export type OutlineSidebarPref = 'auto' | 'open' | 'closed';

/**
 * Strips common inline Markdown formatting so outline labels stay clean and scannable.
 */
export function cleanHeadingText(raw: string): string {
  return raw
    .replace(/\s+#+\s*$/, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Produces a stable GitHub-style URL slug for a heading (supports Latin & CJK characters).
 */
export function slugifyHeadingText(raw: string, fallbackIndex = 0): string {
  const cleaned = cleanHeadingText(raw)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `section-${fallbackIndex + 1}`;
}

export function allocateUniqueHeadingSlug(
  text: string,
  counts: Map<string, number>,
  fallbackIndex: number,
): string {
  const base = slugifyHeadingText(text, fallbackIndex);
  const seen = counts.get(base) ?? 0;
  counts.set(base, seen + 1);
  return seen === 0 ? base : `${base}-${seen + 1}`;
}

/**
 * Extracts ATX headings (`#` .. `######`) from raw Markdown while skipping fenced code blocks.
 */
export function extractMarkdownOutline(markdown: string): MarkdownOutlineItem[] {
  if (!markdown) return [];
  const lines = markdown.split(/\r?\n/);
  const items: MarkdownOutlineItem[] = [];
  const slugCounts = new Map<string, number>();
  let activeFence: { char: '`' | '~'; len: number } | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trimStart();

    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const char = marker[0] as '`' | '~';
      if (!activeFence) {
        activeFence = { char, len: marker.length };
      } else if (activeFence.char === char && marker.length >= activeFence.len) {
        activeFence = null;
      }
      continue;
    }

    if (activeFence) continue;

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (!headingMatch) continue;

    const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
    const text = cleanHeadingText(headingMatch[2]);
    if (!text) continue;

    const headingIndex = items.length;
    const slug = allocateUniqueHeadingSlug(text, slugCounts, headingIndex);
    items.push({
      id: `md-h-${headingIndex}`,
      level,
      text,
      slug,
      headingIndex,
      line: i + 1,
    });
  }

  return items;
}

/**
 * Computes collapsible section ranges for top-level headings in a ProseMirror document.
 * Each heading owns all following top-level blocks until the next heading with `level <= current.level`.
 */
export function computeHeadingSections(
  headings: ReadonlyArray<{
    id: string;
    slug: string;
    level: number;
    headingIndex: number;
    blockIndex: number;
  }>,
  totalBlocks: number,
): HeadingSectionRange[] {
  const sections: HeadingSectionRange[] = [];
  for (let i = 0; i < headings.length; i += 1) {
    const current = headings[i];
    let endBlockIndex = Math.max(current.blockIndex, totalBlocks - 1);
    for (let j = i + 1; j < headings.length; j += 1) {
      if (headings[j].level <= current.level) {
        endBlockIndex = Math.max(current.blockIndex, headings[j].blockIndex - 1);
        break;
      }
    }
    sections.push({
      id: current.id,
      slug: current.slug,
      level: current.level,
      headingIndex: current.headingIndex,
      blockIndex: current.blockIndex,
      endBlockIndex,
      childCount: Math.max(0, endBlockIndex - current.blockIndex),
    });
  }
  return sections;
}

/**
 * Computes which top-level block indices are hidden by the currently collapsed heading sections,
 * and how many blocks are folded under each visible collapsed heading.
 */
export function computeHiddenBlockIndices(
  sections: readonly HeadingSectionRange[],
  collapsedIds: ReadonlySet<string>,
): {
  hiddenBlocks: Set<number>;
  collapsedCountsByBlock: Map<number, number>;
} {
  const hiddenBlocks = new Set<number>();
  const collapsedCountsByBlock = new Map<number, number>();

  for (const sec of sections) {
    if (!collapsedIds.has(sec.id) && !collapsedIds.has(sec.slug)) continue;
    if (sec.childCount <= 0) continue;
    collapsedCountsByBlock.set(sec.blockIndex, sec.childCount);
    for (let idx = sec.blockIndex + 1; idx <= sec.endBlockIndex; idx += 1) {
      hiddenBlocks.add(idx);
    }
  }

  return { hiddenBlocks, collapsedCountsByBlock };
}

/**
 * Finds collapsed ancestor section keys (`id` / `slug`) that must be expanded so a target block is visible.
 */
export function findAncestorSectionsToExpand(
  sections: readonly HeadingSectionRange[],
  targetBlockIndex: number,
  collapsedKeys: ReadonlySet<string>,
): string[] {
  const toExpand: string[] = [];
  for (const sec of sections) {
    if (sec.blockIndex < targetBlockIndex && targetBlockIndex <= sec.endBlockIndex) {
      if (collapsedKeys.has(sec.id)) toExpand.push(sec.id);
      if (collapsedKeys.has(sec.slug)) toExpand.push(sec.slug);
    }
  }
  return toExpand;
}

/**
 * Parses a heading anchor slug from a URL hash:
 * - Standard anchor format: `#quick-tips` or `#quick-tips&k=...&h=...`
 * - Ignores `#s=...` snapshots and `#p2p=...` manual offers
 * - Backward-compatible with legacy `#sec=...` / `&sec=...`
 */
export function parseSectionSlugFromHash(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw || raw.startsWith('s=') || raw.startsWith('p2p=')) return null;

  for (const part of raw.split('&')) {
    if (!part) continue;
    if (!part.includes('=')) {
      try {
        const decoded = decodeURIComponent(part).trim();
        if (decoded) return decoded;
      } catch {
        return part.trim() || null;
      }
    }
  }

  const params = new URLSearchParams(raw);
  const legacy = params.get('sec');
  return legacy && legacy.trim() ? legacy.trim() : null;
}

/**
 * Builds a clean `#<slug>` heading anchor URL (e.g. `/abc-defg-hij#quick-tips`),
 * preserving any existing E2EE `#k=` / `#h=` hash parameters as `#<slug>&k=...&h=...`.
 */
export function buildSectionLinkUrl(currentHref: string, slug: string): string {
  const encodedSlug = encodeURIComponent(slug);
  try {
    const url = new URL(currentHref);
    const raw = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
    const preservedParams: string[] = [];
    if (raw && !raw.startsWith('s=') && !raw.startsWith('p2p=')) {
      for (const part of raw.split('&')) {
        if (part.startsWith('k=') || part.startsWith('h=')) {
          preservedParams.push(part);
        }
      }
    }
    url.hash =
      preservedParams.length > 0
        ? `#${encodedSlug}&${preservedParams.join('&')}`
        : `#${encodedSlug}`;
    return url.toString();
  } catch {
    return `#${encodedSlug}`;
  }
}

/**
 * Converts a document heading title into a clean, filesystem-safe `<title>.md` filename
 * (preserving Unicode/CJK readability while stripping forbidden path characters).
 */
export function deriveMarkdownFilenameFromTitle(
  rawTitle: string | null | undefined,
  fallback = 'untitled.md',
): string {
  if (!rawTitle) return fallback;
  const cleaned = cleanHeadingText(rawTitle)
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 64)
    .trim();
  if (!cleaned) return fallback;
  return cleaned.toLowerCase().endsWith('.md') ? cleaned : `${cleaned}.md`;
}

/**
 * Derives a live `<title>.md` filename from extracted outline headings
 * (prefers the first H1 heading, falling back to the first heading of any level).
 */
export function deriveMarkdownFilenameFromOutline(
  items: readonly Pick<MarkdownOutlineItem, 'level' | 'text'>[],
  fallback = 'untitled.md',
): string {
  if (items.length === 0) return fallback;
  const h1 = items.find((item) => item.level === 1);
  return deriveMarkdownFilenameFromTitle((h1 ?? items[0]).text, fallback);
}

/**
 * Derives a live `<title>.md` filename directly from raw Markdown source text.
 */
export function deriveMarkdownFilenameFromSource(
  markdown: string,
  fallback = 'untitled.md',
): string {
  return deriveMarkdownFilenameFromOutline(extractMarkdownOutline(markdown), fallback);
}

/**
 * Resolves whether the Markdown Outline sidebar should be visible:
 * - Default (`'auto'`): hidden when there are no outline items; auto-shown on desktop once items exist.
 * - On compact viewports (mobile/narrow panes), `'auto'` stays collapsed so it never crowds the editor.
 * - Explicit `'open'` / `'closed'` always respect the user's manual toggle.
 */
export function shouldShowOutlineSidebar(
  pref: OutlineSidebarPref,
  itemCount: number,
  isCompactViewport: boolean,
): boolean {
  if (pref === 'open') return true;
  if (pref === 'closed') return false;
  if (isCompactViewport) return false;
  return itemCount > 0;
}
