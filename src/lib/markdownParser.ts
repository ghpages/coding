/**
 * Lightweight, zero-dependency, XSS-safe Markdown block & inline parser
 * tailored for AI chat responses in coding-pages (pure AST, no raw HTML).
 */

export type MarkdownInline =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'strong'; children: MarkdownInline[] }
  | { type: 'em'; children: MarkdownInline[] }
  | { type: 'del'; children: MarkdownInline[] }
  | { type: 'link'; href: string; children: MarkdownInline[] };

export interface MarkdownListItem {
  text: string;
  children: MarkdownBlock[];
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; start: number; items: MarkdownListItem[] }
  | { type: 'blockquote'; blocks: MarkdownBlock[] }
  | {
      type: 'table';
      headers: string[];
      alignments: Array<'left' | 'center' | 'right' | null>;
      rows: string[][];
    }
  | { type: 'hr' };

function isSafeHttpUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.toString();
    }
  } catch {
    // ignore invalid URLs
  }
  return null;
}

/**
 * Parses inline Markdown syntax recursively:
 * inline code (`...`), bold (**...** / __...__), italic (*...* / _..._),
 * strikethrough (~~...~~), and http/https links ([label](url)).
 */
export function parseInlineMarkdown(input: string, depth = 0): MarkdownInline[] {
  if (!input) return [];
  if (depth > 6) return [{ type: 'text', value: input }];

  const nodes: MarkdownInline[] = [];
  let i = 0;
  let textBuf = '';

  const flushText = () => {
    if (textBuf) {
      nodes.push({ type: 'text', value: textBuf });
      textBuf = '';
    }
  };

  while (i < input.length) {
    const ch = input[i];

    // Escaped punctuation: \* \` \[ etc.
    if (ch === '\\' && i + 1 < input.length && /[\\`*_{}[\]()#+\-.!~|]/.test(input[i + 1])) {
      textBuf += input[i + 1];
      i += 2;
      continue;
    }

    // Inline code span: `...` or ``...``
    if (ch === '`') {
      let tickLen = 1;
      while (i + tickLen < input.length && input[i + tickLen] === '`') {
        tickLen++;
      }
      const closer = '`'.repeat(tickLen);
      const end = input.indexOf(closer, i + tickLen);
      if (end !== -1) {
        flushText();
        let codeVal = input.slice(i + tickLen, end);
        if (codeVal.length >= 2 && codeVal.startsWith(' ') && codeVal.endsWith(' ')) {
          codeVal = codeVal.slice(1, -1);
        }
        nodes.push({ type: 'code', value: codeVal });
        i = end + tickLen;
        continue;
      }
    }

    // Link: [label](url)
    if (ch === '[') {
      const closeBracket = findMatchingBracket(input, i);
      if (closeBracket !== -1 && input[closeBracket + 1] === '(') {
        const closeParen = input.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          const label = input.slice(i + 1, closeBracket);
          const rawHref = input.slice(closeBracket + 2, closeParen);
          const safeHref = isSafeHttpUrl(rawHref);
          if (safeHref) {
            flushText();
            nodes.push({
              type: 'link',
              href: safeHref,
              children: parseInlineMarkdown(label, depth + 1),
            });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // Strikethrough: ~~...~~
    if (ch === '~' && input[i + 1] === '~') {
      const end = findClosingDelimiter(input, i + 2, '~~');
      if (end !== -1) {
        flushText();
        nodes.push({
          type: 'del',
          children: parseInlineMarkdown(input.slice(i + 2, end), depth + 1),
        });
        i = end + 2;
        continue;
      }
    }

    // Bold: **...** or __...__
    if ((ch === '*' && input[i + 1] === '*') || (ch === '_' && input[i + 1] === '_')) {
      const delim = ch + ch;
      const canOpen =
        i + 2 < input.length &&
        !/\s/.test(input[i + 2]) &&
        (ch === '*' || i === 0 || !/[A-Za-z0-9]/.test(input[i - 1]));
      if (canOpen) {
        const end = findClosingDelimiter(input, i + 2, delim);
        if (end !== -1 && !/\s/.test(input[end - 1])) {
          flushText();
          nodes.push({
            type: 'strong',
            children: parseInlineMarkdown(input.slice(i + 2, end), depth + 1),
          });
          i = end + 2;
          continue;
        }
      }
    }

    // Italic: *...* or _..._
    if ((ch === '*' && input[i + 1] !== '*') || (ch === '_' && input[i + 1] !== '_')) {
      const canOpen =
        i + 1 < input.length &&
        !/\s/.test(input[i + 1]) &&
        (ch === '*' || i === 0 || !/[A-Za-z0-9]/.test(input[i - 1]));
      if (canOpen) {
        const end = findClosingSingleDelimiter(input, i + 1, ch);
        if (
          end !== -1 &&
          !/\s/.test(input[end - 1]) &&
          (ch === '*' || end + 1 >= input.length || !/[A-Za-z0-9]/.test(input[end + 1]))
        ) {
          flushText();
          nodes.push({
            type: 'em',
            children: parseInlineMarkdown(input.slice(i + 1, end), depth + 1),
          });
          i = end + 1;
          continue;
        }
      }
    }

    textBuf += ch;
    i++;
  }

  flushText();
  return nodes;
}

function findMatchingBracket(str: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === '`') {
      const end = str.indexOf('`', i + 1);
      if (end !== -1) {
        i = end;
        continue;
      }
    }
    if (str[i] === '[') depth++;
    else if (str[i] === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Finds closing `**`, `__`, or `~~` while skipping inline `code` spans so
 * e.g. `**Declare \`Task\` model**` matches cleanly.
 */
function findClosingDelimiter(str: string, start: number, delim: string): number {
  for (let i = start; i <= str.length - delim.length; i++) {
    if (str[i] === '\\') {
      i++;
      continue;
    }
    if (str[i] === '`') {
      const closeTick = str.indexOf('`', i + 1);
      if (closeTick !== -1) {
        i = closeTick;
        continue;
      }
    }
    if (str.startsWith(delim, i)) {
      return i;
    }
  }
  return -1;
}

function findClosingSingleDelimiter(str: string, start: number, delim: '*' | '_'): number {
  for (let i = start; i < str.length; i++) {
    if (str[i] === '\\') {
      i++;
      continue;
    }
    if (str[i] === '`') {
      const closeTick = str.indexOf('`', i + 1);
      if (closeTick !== -1) {
        i = closeTick;
        continue;
      }
    }
    if (str[i] === delim && str[i + 1] !== delim && str[i - 1] !== delim) {
      return i;
    }
  }
  return -1;
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*$/;
const HR_RE = /^\s*(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})\s*$/;
const UL_RE = /^([ \t]*)([-*+])\s+(.*)$/;
const OL_RE = /^([ \t]*)(\d+)\.\s+(.*)$/;
const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/;

function indentWidth(ws: string): number {
  let w = 0;
  for (const ch of ws) w += ch === '\t' ? 2 : 1;
  return w;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function parseTableAlignments(line: string): Array<'left' | 'center' | 'right' | null> {
  return splitTableRow(line).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return null;
  });
}

function isBlockStart(lines: string[], idx: number): boolean {
  const line = lines[idx];
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (HEADING_RE.test(trimmed)) return true;
  if (HR_RE.test(trimmed)) return true;
  if (trimmed.startsWith('>')) return true;
  if (UL_RE.test(line) || OL_RE.test(line)) return true;
  if (
    line.includes('|') &&
    idx + 1 < lines.length &&
    TABLE_SEP_RE.test(lines[idx + 1])
  ) {
    return true;
  }
  return false;
}

/**
 * Parses a Markdown prose segment (outside fenced code blocks) into structured blocks:
 * headings, ordered/unordered nested lists, blockquotes, GFM tables, hrs, and paragraphs.
 */
export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Heading
    const hMatch = trimmed.match(HEADING_RE);
    if (hMatch) {
      blocks.push({
        type: 'heading',
        level: hMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        text: hMatch[2].trim(),
      });
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({
        type: 'blockquote',
        blocks: parseMarkdownBlocks(quoteLines.join('\n')),
      });
      continue;
    }

    // GFM Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      TABLE_SEP_RE.test(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    // Ordered or unordered list (supports nested sub-lists and indented continuation lines)
    const ulMatch = line.match(UL_RE);
    const olMatch = !ulMatch ? line.match(OL_RE) : null;
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const baseIndent = indentWidth((olMatch ? olMatch[1] : ulMatch![1]) || '');
      const start = olMatch ? Number.parseInt(olMatch[2], 10) || 1 : 1;
      const items: MarkdownListItem[] = [];

      while (i < lines.length) {
        const cur = lines[i];
        if (!cur.trim()) {
          // Peek ahead: if next non-empty line is another item at the same list indent or indented child, keep going
          let next = i + 1;
          while (next < lines.length && !lines[next].trim()) next++;
          if (next >= lines.length) break;
          const nextLine = lines[next];
          const nextSame = ordered ? nextLine.match(OL_RE) : nextLine.match(UL_RE);
          if (nextSame && indentWidth(nextSame[1]) === baseIndent) {
            i = next;
            continue;
          }
          const nextIndent = indentWidth(nextLine.match(/^([ \t]*)/)?.[1] ?? '');
          if (nextIndent > baseIndent && items.length > 0) {
            i++;
            continue;
          }
          break;
        }

        const curMatch = ordered ? cur.match(OL_RE) : cur.match(UL_RE);
        if (curMatch && indentWidth(curMatch[1]) === baseIndent) {
          const itemHead = curMatch[3].trim();
          i++;

          // Collect indented continuation / sub-list lines belonging to this list item
          const childLines: string[] = [];
          while (i < lines.length) {
            const sub = lines[i];
            if (!sub.trim()) {
              // Include blank line only if followed by more indented content
              let peek = i + 1;
              while (peek < lines.length && !lines[peek].trim()) peek++;
              if (peek < lines.length) {
                const peekIndent = indentWidth(lines[peek].match(/^([ \t]*)/)?.[1] ?? '');
                if (peekIndent > baseIndent) {
                  childLines.push('');
                  i++;
                  continue;
                }
              }
              break;
            }
            const subIndent = indentWidth(sub.match(/^([ \t]*)/)?.[1] ?? '');
            if (subIndent > baseIndent) {
              childLines.push(sub);
              i++;
              continue;
            }
            // Non-indented continuation line that isn't a new block start
            if (
              !UL_RE.test(sub) &&
              !OL_RE.test(sub) &&
              !HEADING_RE.test(sub.trim()) &&
              !HR_RE.test(sub.trim()) &&
              !sub.trim().startsWith('>')
            ) {
              childLines.push(sub);
              i++;
              continue;
            }
            break;
          }

          // Dedent collected child lines cleanly
          const nonEmptyChild = childLines.filter((l) => l.trim().length > 0);
          let minChildIndent = Infinity;
          for (const l of nonEmptyChild) {
            const w = indentWidth(l.match(/^([ \t]*)/)?.[1] ?? '');
            if (w < minChildIndent) minChildIndent = w;
          }
          const stripIndent = Number.isFinite(minChildIndent) ? minChildIndent : 0;
          const dedented = childLines
            .map((l) => {
              if (!l.trim()) return '';
              let removed = 0;
              let pos = 0;
              while (pos < l.length && removed < stripIndent) {
                if (l[pos] === '\t') removed += 2;
                else if (l[pos] === ' ') removed += 1;
                else break;
                pos++;
              }
              return l.slice(pos);
            })
            .join('\n')
            .trim();

          items.push({
            text: itemHead,
            children: dedented ? parseMarkdownBlocks(dedented) : [],
          });
          continue;
        }
        break;
      }

      blocks.push({ type: 'list', ordered, start, items });
      continue;
    }

    // Paragraph: collect contiguous non-block lines
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
  }

  return blocks;
}
