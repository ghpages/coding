export interface DiffLine {
  type: 'context' | 'add' | 'del';
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export type CollapsedDiffItem =
  | DiffLine
  | {
      type: 'hunk';
      hiddenCount: number;
    };

export interface LineDiffResult {
  lines: DiffLine[];
  additions: number;
  deletions: number;
  hasChanges: boolean;
}

const MAX_LCS_CELLS = 250_000;

function splitLines(text: string): string[] {
  if (text === '') return [];
  return text.replace(/\r\n/g, '\n').split('\n');
}

/**
 * Computes a GitHub-style line-by-line unified diff using LCS with prefix/suffix trimming.
 * Falls back to linear diffing on very large files (>250k DP cells) so the UI stays responsive.
 */
export function computeLineDiff(oldText: string, newText: string): LineDiffResult {
  if (oldText === newText) {
    const same = splitLines(newText);
    return {
      lines: same.map((text, idx) => ({
        type: 'context',
        oldLine: idx + 1,
        newLine: idx + 1,
        text,
      })),
      additions: 0,
      deletions: 0,
      hasChanges: false,
    };
  }

  const a = splitLines(oldText);
  const b = splitLines(newText);

  // Trim common prefix
  let prefix = 0;
  const minLen = Math.min(a.length, b.length);
  while (prefix < minLen && a[prefix] === b[prefix]) {
    prefix += 1;
  }

  // Trim common suffix
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const aMid = a.slice(prefix, a.length - suffix);
  const bMid = b.slice(prefix, b.length - suffix);

  const lines: DiffLine[] = [];
  for (let i = 0; i < prefix; i++) {
    lines.push({ type: 'context', oldLine: i + 1, newLine: i + 1, text: a[i] });
  }

  let additions = 0;
  let deletions = 0;

  if (aMid.length * bMid.length <= MAX_LCS_CELLS) {
    const m = aMid.length;
    const n = bMid.length;
    const stride = n + 1;
    const dp = new Uint32Array((m + 1) * stride);

    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (aMid[i] === bMid[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * stride + j];
          const right = dp[i * stride + (j + 1)];
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (aMid[i] === bMid[j]) {
        lines.push({
          type: 'context',
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
          text: aMid[i],
        });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        lines.push({
          type: 'del',
          oldLine: prefix + i + 1,
          newLine: null,
          text: aMid[i],
        });
        deletions += 1;
        i += 1;
      } else {
        lines.push({
          type: 'add',
          oldLine: null,
          newLine: prefix + j + 1,
          text: bMid[j],
        });
        additions += 1;
        j += 1;
      }
    }
    while (i < m) {
      lines.push({ type: 'del', oldLine: prefix + i + 1, newLine: null, text: aMid[i] });
      deletions += 1;
      i += 1;
    }
    while (j < n) {
      lines.push({ type: 'add', oldLine: null, newLine: prefix + j + 1, text: bMid[j] });
      additions += 1;
      j += 1;
    }
  } else {
    // Large-file fallback: emit all removed middle lines then added middle lines
    for (let i = 0; i < aMid.length; i++) {
      lines.push({ type: 'del', oldLine: prefix + i + 1, newLine: null, text: aMid[i] });
      deletions += 1;
    }
    for (let j = 0; j < bMid.length; j++) {
      lines.push({ type: 'add', oldLine: null, newLine: prefix + j + 1, text: bMid[j] });
      additions += 1;
    }
  }

  for (let k = 0; k < suffix; k++) {
    const oldIdx = a.length - suffix + k;
    const newIdx = b.length - suffix + k;
    lines.push({
      type: 'context',
      oldLine: oldIdx + 1,
      newLine: newIdx + 1,
      text: a[oldIdx],
    });
  }

  return {
    lines,
    additions,
    deletions,
    hasChanges: additions > 0 || deletions > 0,
  };
}

/**
 * Collapses long stretches of unchanged context lines into compact hunk separators
 * (GitHub unified diff style).
 */
export function collapseDiffContext(
  lines: DiffLine[],
  contextRadius = 2,
): CollapsedDiffItem[] {
  const keep = new Uint8Array(lines.length);
  let anyChange = false;

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].type !== 'context') {
      anyChange = true;
      const start = Math.max(0, i - contextRadius);
      const end = Math.min(lines.length - 1, i + contextRadius);
      for (let k = start; k <= end; k++) {
        keep[k] = 1;
      }
    }
  }

  if (!anyChange) return [];

  const result: CollapsedDiffItem[] = [];
  let hidden = 0;
  for (let i = 0; i < lines.length; i++) {
    if (keep[i]) {
      if (hidden > 0) {
        result.push({ type: 'hunk', hiddenCount: hidden });
        hidden = 0;
      }
      result.push(lines[i]);
    } else {
      hidden += 1;
    }
  }
  if (hidden > 0) {
    result.push({ type: 'hunk', hiddenCount: hidden });
  }
  return result;
}

/**
 * Deterministic 7-character git-style short hash (FNV-1a mixed) for a code revision.
 */
export function computeShortHash(language: string, code: string, timestamp?: number): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const payload = `${language}\n${code}\n${timestamp ?? 0}`;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  const combined = `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
  return combined.slice(0, 7);
}
