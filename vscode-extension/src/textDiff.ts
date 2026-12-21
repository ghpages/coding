import type * as Y from 'yjs';

export interface MinimalTextDiff {
  prefix: number;
  deleteCount: number;
  insertText: string;
}

/**
 * Computes the minimal single-splice prefix/suffix diff between two strings.
 */
export function computeMinimalTextDiff(existing: string, next: string): MinimalTextDiff {
  if (existing === next) {
    return { prefix: existing.length, deleteCount: 0, insertText: '' };
  }
  const minLen = Math.min(existing.length, next.length);
  let prefix = 0;
  while (prefix < minLen && existing.charCodeAt(prefix) === next.charCodeAt(prefix)) {
    prefix += 1;
  }
  let suffix = 0;
  const maxSuffix = minLen - prefix;
  while (
    suffix < maxSuffix &&
    existing.charCodeAt(existing.length - 1 - suffix) === next.charCodeAt(next.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  const deleteCount = existing.length - prefix - suffix;
  const insertText = next.slice(prefix, next.length - suffix);
  return { prefix, deleteCount, insertText };
}

/**
 * Applies a minimal splice to a Y.Text so unchanged lines keep their CRDT identity
 * and remote cursors/selections stay anchored.
 */
export function applyMinimalYTextDiff(yText: Y.Text, next: string): boolean {
  const existing = yText.toString();
  if (existing === next) return false;
  const { prefix, deleteCount, insertText } = computeMinimalTextDiff(existing, next);
  if (deleteCount > 0) {
    yText.delete(prefix, deleteCount);
  }
  if (insertText.length > 0) {
    yText.insert(prefix, insertText);
  }
  return true;
}
