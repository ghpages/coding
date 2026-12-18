export interface MarkdownOutlineItem {
  id: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  /** 0-based index among all headings in document order */
  headingIndex: number;
  /** Optional ProseMirror document position (Doc mode) */
  pos?: number;
  /** Optional 1-based line number (Source mode) */
  line?: number;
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
 * Extracts ATX headings (`#` .. `######`) from raw Markdown while skipping fenced code blocks.
 */
export function extractMarkdownOutline(markdown: string): MarkdownOutlineItem[] {
  if (!markdown) return [];
  const lines = markdown.split(/\r?\n/);
  const items: MarkdownOutlineItem[] = [];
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
    items.push({
      id: `md-h-${headingIndex}`,
      level,
      text,
      headingIndex,
      line: i + 1,
    });
  }

  return items;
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
