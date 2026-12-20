export interface MarkdownViewSyncState {
  /** Raw Markdown character offset of selection anchor */
  anchorOffset: number;
  /** Raw Markdown character offset of selection head (active cursor) */
  headOffset: number;
  /** Raw Markdown character offset of the block/line at the top of the viewport */
  topOffset: number;
  /** 0..1 scroll progress fallback */
  scrollRatio: number;
  /** 0..1 vertical position of cursor within viewport when visible, or null if off-screen */
  cursorViewportRatio: number | null;
  /** Monotonic sequence id so repeated switches re-apply reliably */
  seq: number;
}

export interface MarkdownSplitCursorSync {
  /** Which pane originated the cursor movement */
  origin: 'doc' | 'source';
  /** Raw Markdown character offset of selection anchor */
  anchorOffset: number;
  /** Raw Markdown character offset of selection head (active cursor) */
  headOffset: number;
  /** Monotonic sequence id so repeated syncs re-apply reliably */
  seq: number;
}

export interface ProseMirrorNodeLike {
  isText: boolean;
  isTextblock: boolean;
  text?: string | null;
  nodeSize: number;
  content: { size: number };
  descendants: (callback: (node: ProseMirrorNodeLike, pos: number) => boolean | void) => void;
}

export interface ProseMirrorTextMap {
  text: string;
  /** Length === text.length + 1; posMap[i] is the ProseMirror doc pos at character i */
  posMap: number[];
  maxPos: number;
}

/**
 * Extracts a flat plain-text projection of a ProseMirror document together with
 * exact character-index -> ProseMirror document position mappings.
 */
export function extractProseMirrorTextMap(doc: ProseMirrorNodeLike): ProseMirrorTextMap {
  const maxPos = Math.max(1, doc.content.size);
  const chars: string[] = [];
  const posMap: number[] = [];
  let blockCount = 0;
  let lastBlockEndPos = Math.min(1, maxPos);

  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;

    const blockStart = Math.min(pos + 1, maxPos);
    const blockEnd = Math.min(pos + node.nodeSize - 1, maxPos);

    if (blockCount > 0) {
      chars.push('\n');
      posMap.push(lastBlockEndPos);
    }
    blockCount += 1;

    node.descendants((child, relPos) => {
      if (child.isText && child.text) {
        const textStart = pos + 1 + relPos;
        for (let i = 0; i < child.text.length; i++) {
          chars.push(child.text[i]);
          posMap.push(Math.min(textStart + i, maxPos));
        }
      }
      return false;
    });

    lastBlockEndPos = Math.max(blockStart, blockEnd);
    return false;
  });

  posMap.push(lastBlockEndPos);
  return {
    text: chars.join(''),
    posMap,
    maxPos,
  };
}

export interface StrippedMarkdownMap {
  plain: string;
  /** Length === md.length + 1; maps every raw Markdown offset to a plain-text index */
  mdToPlain: number[];
  /** Length === plain.length + 1; maps every plain-text index back to a raw Markdown offset */
  plainToMd: number[];
}

/**
 * Strips common Markdown syntax in a single linear pass while preserving a 1:1
 * bidirectional character offset map between raw Markdown source and rendered plain text.
 */
export function stripMarkdownWithIndexMap(md: string): StrippedMarkdownMap {
  const n = md.length;
  const plainChars: string[] = [];
  const mdToPlain = new Array<number>(n + 1).fill(0);
  const plainToMd: number[] = [];

  let i = 0;
  let inFence = false;
  let fenceJustOpened = false;
  let fenceChar = '';
  let fenceLen = 0;
  let atLineStart = true;
  let pendingNewline = false;
  let pendingNewlineMdPos = 0;

  const emitChar = (ch: string, mdPos: number) => {
    if (pendingNewline && plainChars.length > 0) {
      plainToMd.push(pendingNewlineMdPos);
      plainChars.push('\n');
    }
    pendingNewline = false;
    mdToPlain[mdPos] = plainChars.length;
    plainToMd.push(mdPos);
    plainChars.push(ch);
  };

  const skipRange = (end: number) => {
    const curPlain = plainChars.length;
    while (i < end && i < n) {
      mdToPlain[i] = curPlain;
      i += 1;
    }
  };

  while (i < n) {
    // Handle line breaks (CRLF or LF)
    if (md[i] === '\r' || md[i] === '\n') {
      const nlPos = i;
      const curPlain = plainChars.length;
      if (md[i] === '\r' && md[i + 1] === '\n') {
        mdToPlain[i] = curPlain;
        mdToPlain[i + 1] = curPlain;
        i += 2;
      } else {
        mdToPlain[i] = curPlain;
        i += 1;
      }
      if (inFence) {
        if (fenceJustOpened) {
          fenceJustOpened = false;
        } else {
          // Inside fenced code blocks, preserve newlines verbatim (unless next line closes fence)
          const nextLineRest = md.slice(i);
          const closeRe =
            fenceChar === '`'
              ? /^[ \t]{0,3}(`{3,})[ \t]*(?:\r?\n|$)/
              : /^[ \t]{0,3}(~{3,})[ \t]*(?:\r?\n|$)/;
          const closeMatch = closeRe.exec(nextLineRest);
          if (!closeMatch || closeMatch[1].length < fenceLen) {
            emitChar('\n', nlPos);
          }
        }
      } else if (plainChars.length > 0 && !pendingNewline) {
        pendingNewline = true;
        pendingNewlineMdPos = nlPos;
      }
      atLineStart = true;
      continue;
    }

    if (atLineStart) {
      atLineStart = false;
      const rest = md.slice(i);

      // Opening or closing fenced code block
      const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})[^\r\n]*/.exec(rest);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (!inFence) {
          inFence = true;
          fenceJustOpened = true;
          fenceChar = marker[0];
          fenceLen = marker.length;
          if (plainChars.length > 0 && !pendingNewline) {
            pendingNewline = true;
            pendingNewlineMdPos = i;
          }
          skipRange(i + fenceMatch[0].length);
          continue;
        } else if (marker[0] === fenceChar && marker.length >= fenceLen && /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(?:\r?\n|$)/.test(rest)) {
          inFence = false;
          fenceJustOpened = false;
          fenceChar = '';
          fenceLen = 0;
          if (plainChars.length > 0 && !pendingNewline) {
            pendingNewline = true;
            pendingNewlineMdPos = i;
          }
          skipRange(i + fenceMatch[0].length);
          continue;
        }
      }

      if (!inFence) {
        // Horizontal rule line
        const hrMatch = /^[ \t]{0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})(?=\r?\n|$)/.exec(rest);
        if (hrMatch) {
          skipRange(i + hrMatch[0].length);
          continue;
        }

        // Strip leading block prefixes (blockquotes, headings, task/bullet/ordered lists)
        let prefixEnd = i;
        while (prefixEnd < n) {
          const sub = md.slice(prefixEnd);
          const bq = /^[ \t]{0,3}>[ \t]?/.exec(sub);
          if (bq) {
            prefixEnd += bq[0].length;
            continue;
          }
          const heading = /^[ \t]{0,3}#{1,6}[ \t]+/.exec(sub);
          if (heading) {
            prefixEnd += heading[0].length;
            break;
          }
          const task = /^[ \t]*[-*+][ \t]+\[[ xX]\][ \t]+/.exec(sub);
          if (task) {
            prefixEnd += task[0].length;
            continue;
          }
          const bullet = /^[ \t]*[-*+][ \t]+/.exec(sub);
          if (bullet) {
            prefixEnd += bullet[0].length;
            continue;
          }
          const ordered = /^[ \t]*\d+[.)][ \t]+/.exec(sub);
          if (ordered) {
            prefixEnd += ordered[0].length;
            continue;
          }
          break;
        }
        if (prefixEnd > i) {
          skipRange(prefixEnd);
          continue;
        }
      }
    }

    if (inFence) {
      mdToPlain[i] = plainChars.length;
      emitChar(md[i], i);
      i += 1;
      continue;
    }

    // Escape sequence \* \_ \` \[ etc.
    if (md[i] === '\\' && i + 1 < n && /[\\`*_{}[\]()#+\-.!~]/.test(md[i + 1])) {
      mdToPlain[i] = plainChars.length;
      i += 1;
      mdToPlain[i] = plainChars.length;
      emitChar(md[i], i);
      i += 1;
      continue;
    }

    // Inline image: ![alt](url) -> skip whole token
    if (md[i] === '!' && md[i + 1] === '[') {
      const imgMatch = /^!\[[^\r\n\]]*\]\([^\r\n)]*\)/.exec(md.slice(i));
      if (imgMatch) {
        skipRange(i + imgMatch[0].length);
        continue;
      }
    }

    // Inline link: [label](url) -> keep label 1:1, skip [ and ](url)
    if (md[i] === '[') {
      const linkMatch = /^\[([^\r\n\]]+)\]\([^\r\n)]*\)/.exec(md.slice(i));
      if (linkMatch) {
        const label = linkMatch[1];
        mdToPlain[i] = plainChars.length; // '['
        i += 1;
        for (let k = 0; k < label.length; k++) {
          mdToPlain[i] = plainChars.length;
          emitChar(label[k], i);
          i += 1;
        }
        skipRange(i + (linkMatch[0].length - label.length - 1));
        continue;
      }
    }

    // Two-character emphasis / strikethrough delimiters: **, __, ~~
    const two = md.slice(i, i + 2);
    if (two === '**' || two === '__' || two === '~~') {
      skipRange(i + 2);
      continue;
    }

    // Single-character inline formatting delimiters: `, *, _
    const ch = md[i];
    if (ch === '`' || ch === '*') {
      skipRange(i + 1);
      continue;
    }
    if (ch === '_') {
      const prev = i > 0 ? md[i - 1] : ' ';
      const next = i + 1 < n ? md[i + 1] : ' ';
      const intraWord = /[A-Za-z0-9]/.test(prev) && /[A-Za-z0-9]/.test(next);
      if (!intraWord) {
        skipRange(i + 1);
        continue;
      }
    }

    mdToPlain[i] = plainChars.length;
    emitChar(ch, i);
    i += 1;
  }

  mdToPlain[n] = plainChars.length;
  plainToMd.push(pendingNewline ? pendingNewlineMdPos : n);

  return {
    plain: plainChars.join(''),
    mdToPlain,
    plainToMd,
  };
}

/**
 * Aligns two near-identical strings monotonically with small bounded lookahead
 * and returns a forward index map aToB (length a.length + 1) and reverse bToA (length b.length + 1).
 */
function alignStringsMonotonic(a: string, b: string): { aToB: number[]; bToA: number[] } {
  const aLen = a.length;
  const bLen = b.length;
  const aToB = new Array<number>(aLen + 1).fill(0);
  const bToA = new Array<number>(bLen + 1).fill(0);

  let ia = 0;
  let ib = 0;
  const WINDOW = 18;

  while (ia < aLen && ib < bLen) {
    if (a[ia] === b[ib]) {
      aToB[ia] = ib;
      bToA[ib] = ia;
      ia += 1;
      ib += 1;
      continue;
    }

    // Try finding a match within a small lookahead window
    let bestDa = -1;
    let bestDb = -1;
    let bestCost = Infinity;

    for (let da = 0; da <= WINDOW && ia + da < aLen; da++) {
      for (let db = 0; db <= WINDOW && ib + db < bLen; db++) {
        if (da === 0 && db === 0) continue;
        if (a[ia + da] === b[ib + db]) {
          // Prefer matches where the next char also matches (reduces false hits)
          const nextMatches =
            ia + da + 1 < aLen && ib + db + 1 < bLen && a[ia + da + 1] === b[ib + db + 1];
          const cost = da + db - (nextMatches ? 0.5 : 0);
          if (cost < bestCost) {
            bestCost = cost;
            bestDa = da;
            bestDb = db;
          }
          break;
        }
      }
    }

    if (bestDa >= 0 && bestDb >= 0) {
      for (let k = 0; k < bestDa; k++) aToB[ia + k] = ib;
      for (let k = 0; k < bestDb; k++) bToA[ib + k] = ia;
      ia += bestDa;
      ib += bestDb;
    } else {
      aToB[ia] = ib;
      bToA[ib] = ia;
      ia += 1;
      ib += 1;
    }
  }

  while (ia < aLen) {
    aToB[ia] = ib;
    ia += 1;
  }
  while (ib < bLen) {
    bToA[ib] = ia;
    ib += 1;
  }

  aToB[aLen] = bLen;
  bToA[bLen] = aLen;
  return { aToB, bToA };
}

/**
 * Maps a raw Markdown source offset (e.g. from CodeMirror / Y.Text) to the
 * corresponding ProseMirror document position in the rendered Markdown Doc view.
 */
export function mapMarkdownOffsetToDocPos(
  mdSource: string,
  rawOffset: number,
  doc: ProseMirrorNodeLike,
): number {
  const pmMap = extractProseMirrorTextMap(doc);
  if (pmMap.posMap.length === 0) return 1;

  const clampedMd = Math.max(0, Math.min(rawOffset, mdSource.length));
  const stripped = stripMarkdownWithIndexMap(mdSource);
  const plainIdx = stripped.mdToPlain[clampedMd] ?? stripped.plain.length;

  const { aToB } = alignStringsMonotonic(stripped.plain, pmMap.text);
  const pmPlainIdx = Math.max(0, Math.min(aToB[plainIdx] ?? pmMap.text.length, pmMap.posMap.length - 1));
  return Math.max(1, Math.min(pmMap.posMap[pmPlainIdx], pmMap.maxPos));
}

/**
 * Maps a ProseMirror document position in the Markdown Doc view back to the
 * corresponding character offset in the raw Markdown source (Y.Text).
 */
export function mapDocPosToMarkdownOffset(
  doc: ProseMirrorNodeLike,
  pmPos: number,
  mdSource: string,
): number {
  if (!mdSource.length) return 0;
  const pmMap = extractProseMirrorTextMap(doc);
  if (pmMap.posMap.length === 0) return 0;

  // Binary search / linear scan for the closest pmPlainIdx whose posMap[idx] >= pmPos
  let pmPlainIdx = pmMap.posMap.length - 1;
  for (let i = 0; i < pmMap.posMap.length; i++) {
    if (pmMap.posMap[i] >= pmPos) {
      pmPlainIdx = i;
      break;
    }
  }

  const stripped = stripMarkdownWithIndexMap(mdSource);
  const { bToA } = alignStringsMonotonic(stripped.plain, pmMap.text);
  const strippedIdx = Math.max(
    0,
    Math.min(bToA[pmPlainIdx] ?? stripped.plain.length, stripped.plainToMd.length - 1),
  );
  return Math.max(0, Math.min(stripped.plainToMd[strippedIdx] ?? mdSource.length, mdSource.length));
}
