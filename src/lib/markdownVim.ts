import { NodeSelection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { CursorPosition, VimMode } from '@/types';

export type MarkdownVimMode = 'NORMAL' | 'INSERT' | 'VISUAL' | 'V-LINE';

export interface VimRegister {
  text: string;
  linewise: boolean;
}

export interface TextBlockInfo {
  index: number;
  nodePos: number;
  /** Start/end of the owning ProseMirror textblock node's inner content (equals start/end for single-line blocks) */
  nodeStart: number;
  nodeEnd: number;
  /** True when this visual line belongs to a `codeBlock` node (which uses `\n` newlines internally) */
  isCodeBlock: boolean;
  start: number;
  end: number;
  text: string;
  /** Length `text.length + 1`: maps character index i -> ProseMirror doc position. */
  offsetToPos: number[];
}

export interface VimRecordedChange {
  /** Key sequence executed in NORMAL mode (e.g. `['d', 'w']`, `['2', 'x']`, `['r', 'z']`, `['c', 'w']`) */
  keys: string[];
  /** Text typed while in INSERT mode before pressing Escape (undefined for non-insert edits) */
  insertedText?: string;
}

export interface MarkdownVimState {
  enabled: boolean;
  mode: MarkdownVimMode;
  countStr: string;
  pendingOperator: '' | 'd' | 'c' | 'y' | '>' | '<';
  pendingG: boolean;
  pendingFind: '' | 'f' | 'F' | 't' | 'T' | 'r';
  lastFind: { kind: 'f' | 'F' | 't' | 'T'; char: string } | null;
  visualAnchor: number | null;
  desiredCol: number | null;
  register: VimRegister;
  lastSearch: { query: string; direction: 1 | -1 } | null;
  lastChange: VimRecordedChange | null;
  pendingKeys: string[];
  recordingInsert: { keys: string[]; text: string } | null;
  replayingDot: boolean;
}

export interface MarkdownVimCallbacks {
  readOnly: boolean;
  onModeChange?: (mode: VimMode) => void;
  onStatusMessage?: (msg: string) => void;
  onOpenCommandBar?: (prefix: ':' | '/' | '?', initialValue?: string) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onIndentList?: () => boolean;
  onOutdentList?: () => boolean;
  onCopyRegister?: (text: string) => void;
}

export interface MarkdownVimKeyResult {
  handled: boolean;
  tr?: Transaction;
  scrollIntoView?: boolean;
}

export function createInitialMarkdownVimState(enabled: boolean): MarkdownVimState {
  return {
    enabled,
    mode: 'NORMAL',
    countStr: '',
    pendingOperator: '',
    pendingG: false,
    pendingFind: '',
    lastFind: null,
    visualAnchor: null,
    desiredCol: null,
    register: { text: '', linewise: false },
    lastSearch: null,
    lastChange: null,
    pendingKeys: [],
    recordingInsert: null,
    replayingDot: false,
  };
}

/**
 * Records printable text typed while in INSERT mode so `.` (dot repeat) can replay it.
 */
export function recordMarkdownVimInsertText(vim: MarkdownVimState, text: string): void {
  if (!vim.enabled || vim.mode !== 'INSERT' || vim.replayingDot || !vim.recordingInsert) return;
  if (!text) return;
  vim.recordingInsert.text += text;
}

export function toPublicVimMode(vim: MarkdownVimState): VimMode {
  return vim.enabled ? vim.mode : 'OFF';
}

export function collectTextBlocks(doc: ProseMirrorNode): TextBlockInfo[] {
  const blocks: TextBlockInfo[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const nodeStart = pos + 1;
    const nodeEnd = nodeStart + node.content.size;
    const isCodeBlock = node.type.name === 'codeBlock';
    let fullText = '';
    const fullOffsetToPos: number[] = [];

    node.forEach((child, childOffset) => {
      if (child.isText && child.text) {
        for (let i = 0; i < child.text.length; i += 1) {
          fullOffsetToPos.push(nodeStart + childOffset + i);
        }
        fullText += child.text;
      } else {
        fullOffsetToPos.push(nodeStart + childOffset);
        fullText += ' ';
      }
    });
    fullOffsetToPos.push(nodeEnd);

    // Split multi-line code blocks on `\n` so every Vim motion/operator (`j`/`k`/`dd`/`o`/`O`/`$`/`0`/`p`/`J`)
    // works line-by-line inside fenced code blocks just like a native code editor.
    if (isCodeBlock && fullText.includes('\n')) {
      let lineStartIdx = 0;
      for (let i = 0; i <= fullText.length; i += 1) {
        if (i === fullText.length || fullText.charCodeAt(i) === 10 /* '\n' */) {
          const lineText = fullText.slice(lineStartIdx, i);
          const lineOffsets = fullOffsetToPos.slice(lineStartIdx, i + 1);
          const lineStartPos = lineOffsets[0];
          const lineEndPos = lineOffsets[lineOffsets.length - 1];
          blocks.push({
            index: blocks.length,
            nodePos: pos,
            nodeStart,
            nodeEnd,
            isCodeBlock: true,
            start: lineStartPos,
            end: lineEndPos,
            text: lineText,
            offsetToPos: lineOffsets,
          });
          lineStartIdx = i + 1;
        }
      }
      return false;
    }

    blocks.push({
      index: blocks.length,
      nodePos: pos,
      nodeStart,
      nodeEnd,
      isCodeBlock,
      start: nodeStart,
      end: nodeEnd,
      text: fullText,
      offsetToPos: fullOffsetToPos,
    });
    return false;
  });
  return blocks;
}

export function posToBlockCol(
  blocks: TextBlockInfo[],
  pos: number,
): { block: TextBlockInfo; col: number } | null {
  if (blocks.length === 0) return null;

  let chosen = blocks[0];
  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (pos >= b.start && pos <= b.end) {
      chosen = b;
      break;
    }
    if (pos > b.end) {
      chosen = b;
    } else {
      break;
    }
  }

  let col = 0;
  for (let i = 0; i < chosen.offsetToPos.length; i += 1) {
    if (chosen.offsetToPos[i] <= pos) {
      col = i;
    } else {
      break;
    }
  }
  return { block: chosen, col };
}

export function getCursorLineCol(doc: ProseMirrorNode, pos: number): CursorPosition {
  const blocks = collectTextBlocks(doc);
  const found = posToBlockCol(blocks, pos);
  if (!found) return { line: 1, col: 1 };
  return { line: found.block.index + 1, col: found.col + 1 };
}

function clampNormalCol(block: TextBlockInfo, col: number): number {
  if (block.text.length === 0) return 0;
  return Math.max(0, Math.min(col, block.text.length - 1));
}

function clampInsertCol(block: TextBlockInfo, col: number): number {
  return Math.max(0, Math.min(col, block.text.length));
}

function firstNonSpaceCol(text: string): number {
  const idx = text.search(/\S/);
  return idx === -1 ? 0 : idx;
}

function charClass(ch: string, bigWord: boolean): 0 | 1 | 2 {
  if (/\s/.test(ch)) return 0;
  if (bigWord) return 1;
  if (/[\p{L}\p{N}_]/u.test(ch)) return 1;
  return 2;
}

function stepWordForward(
  blocks: TextBlockInfo[],
  blockIdx: number,
  col: number,
  bigWord: boolean,
): { blockIdx: number; col: number } {
  let bi = blockIdx;
  let c = col;
  let text = blocks[bi].text;

  if (c >= text.length) {
    if (bi + 1 < blocks.length) {
      bi += 1;
      text = blocks[bi].text;
      c = firstNonSpaceCol(text);
    }
    return { blockIdx: bi, col: clampNormalCol(blocks[bi], c) };
  }

  const startClass = charClass(text[c], bigWord);
  if (startClass !== 0) {
    while (c < text.length && charClass(text[c], bigWord) === startClass) {
      c += 1;
    }
  }
  while (c < text.length && charClass(text[c], bigWord) === 0) {
    c += 1;
  }
  if (c < text.length) {
    return { blockIdx: bi, col: c };
  }
  if (bi + 1 < blocks.length) {
    bi += 1;
    return { blockIdx: bi, col: clampNormalCol(blocks[bi], firstNonSpaceCol(blocks[bi].text)) };
  }
  return { blockIdx: bi, col: clampNormalCol(blocks[bi], text.length - 1) };
}

function stepWordBackward(
  blocks: TextBlockInfo[],
  blockIdx: number,
  col: number,
  bigWord: boolean,
): { blockIdx: number; col: number } {
  let bi = blockIdx;
  let c = col - 1;

  while (bi >= 0) {
    const text = blocks[bi].text;
    while (c >= 0 && charClass(text[c], bigWord) === 0) {
      c -= 1;
    }
    if (c >= 0) {
      const targetClass = charClass(text[c], bigWord);
      while (c > 0 && charClass(text[c - 1], bigWord) === targetClass) {
        c -= 1;
      }
      return { blockIdx: bi, col: c };
    }
    if (bi === 0) {
      return { blockIdx: 0, col: 0 };
    }
    bi -= 1;
    c = blocks[bi].text.length - 1;
  }

  return { blockIdx: 0, col: 0 };
}

function stepWordEnd(
  blocks: TextBlockInfo[],
  blockIdx: number,
  col: number,
  bigWord: boolean,
): { blockIdx: number; col: number } {
  let bi = blockIdx;
  let c = col + 1;

  while (bi < blocks.length) {
    const text = blocks[bi].text;
    while (c < text.length && charClass(text[c], bigWord) === 0) {
      c += 1;
    }
    if (c < text.length) {
      const targetClass = charClass(text[c], bigWord);
      while (c + 1 < text.length && charClass(text[c + 1], bigWord) === targetClass) {
        c += 1;
      }
      return { blockIdx: bi, col: c };
    }
    if (bi + 1 >= blocks.length) {
      return { blockIdx: bi, col: clampNormalCol(blocks[bi], text.length - 1) };
    }
    bi += 1;
    c = 0;
  }

  return { blockIdx: blocks.length - 1, col: 0 };
}

function findCharOnLine(
  text: string,
  col: number,
  kind: 'f' | 'F' | 't' | 'T',
  ch: string,
  count: number,
): number | null {
  let cur = col;
  const forward = kind === 'f' || kind === 't';
  for (let n = 0; n < count; n += 1) {
    if (forward) {
      const searchFrom = kind === 't' && n === 0 ? cur + 2 : cur + 1;
      const idx = text.indexOf(ch, searchFrom);
      if (idx === -1) return null;
      cur = kind === 't' ? idx - 1 : idx;
    } else {
      const searchFrom = kind === 'T' && n === 0 ? cur - 2 : cur - 1;
      if (searchFrom < 0) return null;
      const idx = text.lastIndexOf(ch, searchFrom);
      if (idx === -1) return null;
      cur = kind === 'T' ? idx + 1 : idx;
    }
  }
  return cur;
}

function computeVisualSelection(
  state: EditorState,
  blocks: TextBlockInfo[],
  mode: 'VISUAL' | 'V-LINE',
  anchorPos: number,
  headPos: number,
): TextSelection {
  if (mode === 'V-LINE') {
    const a = posToBlockCol(blocks, anchorPos);
    const h = posToBlockCol(blocks, headPos);
    if (a && h) {
      const fromBlock = a.block.index <= h.block.index ? a.block : h.block;
      const toBlock = a.block.index <= h.block.index ? h.block : a.block;
      return TextSelection.create(state.doc, fromBlock.start, toBlock.end);
    }
  }
  if (headPos >= anchorPos) {
    const h = posToBlockCol(blocks, headPos);
    const inclusiveEnd = h
      ? h.block.offsetToPos[Math.min(h.col + 1, h.block.text.length)]
      : headPos;
    return TextSelection.create(state.doc, anchorPos, Math.max(anchorPos, inclusiveEnd));
  }
  const a = posToBlockCol(blocks, anchorPos);
  const inclusiveAnchor = a
    ? a.block.offsetToPos[Math.min(a.col + 1, a.block.text.length)]
    : anchorPos;
  return TextSelection.create(state.doc, Math.max(headPos, inclusiveAnchor), headPos);
}

function getTargetBlockBounds(
  doc: ProseMirrorNode,
  block: TextBlockInfo,
): { from: number; to: number } {
  const $pos = doc.resolve(block.nodeStart);
  for (let d = $pos.depth; d >= 1; d -= 1) {
    const n = $pos.node(d);
    if (n.type.name === 'listItem' || n.type.name === 'taskItem') {
      return { from: $pos.before(d), to: $pos.after(d) };
    }
  }
  return { from: block.nodePos, to: block.nodeEnd + 1 };
}

function deleteBlockRange(
  state: EditorState,
  blocks: TextBlockInfo[],
  startIdx: number,
  endIdx: number,
  enterInsert: boolean,
): { tr: Transaction; yanked: string } {
  const clampedStart = Math.max(0, Math.min(startIdx, blocks.length - 1));
  const clampedEnd = Math.max(clampedStart, Math.min(endIdx, blocks.length - 1));
  const yanked = blocks
    .slice(clampedStart, clampedEnd + 1)
    .map((b) => b.text)
    .join('\n');

  const tr = state.tr;
  const first = blocks[clampedStart];
  const last = blocks[clampedEnd];

  if (enterInsert) {
    tr.delete(first.start, last.end);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(first.start, tr.doc.content.size))));
    return { tr, yanked };
  }

  // Deleting a subset of lines inside the same codeBlock: delete line(s) + adjacent `\n`
  // so the codeBlock stays intact instead of removing the whole fenced block.
  if (first.isCodeBlock && last.isCodeBlock && first.nodePos === last.nodePos) {
    const coversWholeCodeBlock = first.start === first.nodeStart && last.end === last.nodeEnd;
    if (!coversWholeCodeBlock) {
      if (last.end < last.nodeEnd) {
        // Remove selected line(s) plus trailing `\n`
        tr.delete(first.start, last.end + 1);
        const nextPos = Math.min(first.start, tr.doc.content.size);
        tr.setSelection(TextSelection.near(tr.doc.resolve(nextPos)));
      } else {
        // Removing trailing line(s) of codeBlock: remove preceding `\n` + line(s)
        const delFrom = Math.max(first.nodeStart, first.start - 1);
        tr.delete(delFrom, last.end);
        const prevLine = clampedStart > 0 ? blocks[clampedStart - 1] : null;
        const nextPos = prevLine && prevLine.nodePos === first.nodePos ? prevLine.start : delFrom;
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(nextPos, tr.doc.content.size))));
      }
      return { tr, yanked };
    }
  }

  // Delete entire blocks if at least one block remains; otherwise clear text inside remaining block
  if (clampedStart === 0 && clampedEnd === blocks.length - 1) {
    tr.delete(first.start, last.end);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(first.start, tr.doc.content.size))));
    return { tr, yanked };
  }

  // If selection starts or ends mid-codeBlock across block boundaries, fall back to text deletion
  const partialCodeStart = first.isCodeBlock && first.start > first.nodeStart;
  const partialCodeEnd = last.isCodeBlock && last.end < last.nodeEnd;
  if (partialCodeStart || partialCodeEnd) {
    tr.delete(first.start, last.end);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(first.start, tr.doc.content.size))));
    return { tr, yanked };
  }

  const firstBounds = getTargetBlockBounds(state.doc, first);
  const lastBounds = getTargetBlockBounds(state.doc, last);
  const delFrom = firstBounds.from;
  const delTo = lastBounds.to;

  try {
    tr.delete(delFrom, delTo);
    const nextPos = Math.max(1, Math.min(delFrom + 1, tr.doc.content.size));
    tr.setSelection(TextSelection.near(tr.doc.resolve(nextPos)));
  } catch {
    tr.delete(first.start, last.end);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(first.start, tr.doc.content.size))));
  }
  return { tr, yanked };
}

function openNewLine(
  state: EditorState,
  block: TextBlockInfo,
  above: boolean,
): Transaction {
  const tr = state.tr;

  // Inside a codeBlock, `o` / `O` opens a new line inside the code block (`\n`) rather than breaking out
  if (block.isCodeBlock) {
    const insertPos = above ? block.start : block.end;
    tr.insertText('\n', insertPos);
    const cursorPos = above ? insertPos : insertPos + 1;
    tr.setSelection(TextSelection.create(tr.doc, Math.min(cursorPos, tr.doc.content.size)));
    return tr;
  }

  const paragraphType = state.schema.nodes.paragraph;
  if (!paragraphType) return tr;

  const bounds = getTargetBlockBounds(state.doc, block);
  const $start = state.doc.resolve(block.start);
  const listItemType = $start.depth >= 2 ? $start.node($start.depth - 1).type : null;
  const inList =
    listItemType && (listItemType.name === 'listItem' || listItemType.name === 'taskItem');

  if (inList && listItemType) {
    const insertPos = above ? bounds.from : bounds.to;
    const itemAttrs = listItemType.name === 'taskItem' ? { checked: false } : undefined;
    const newItem = listItemType.create(itemAttrs, paragraphType.create());
    tr.insert(insertPos, newItem);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(insertPos + 2, tr.doc.content.size))));
    return tr;
  }

  const insertPos = above ? block.nodePos : block.end + 1;
  tr.insert(insertPos, paragraphType.create());
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(insertPos + 1, tr.doc.content.size))));
  return tr;
}

function putRegister(
  state: EditorState,
  current: { block: TextBlockInfo; col: number },
  register: VimRegister,
  before: boolean,
): Transaction | null {
  if (!register.text) return null;
  const tr = state.tr;
  const paragraphType = state.schema.nodes.paragraph;

  if (register.linewise && current.block.isCodeBlock) {
    if (before) {
      const insertPos = current.block.start;
      tr.insertText(`${register.text}\n`, insertPos);
      tr.setSelection(TextSelection.create(tr.doc, Math.min(insertPos, tr.doc.content.size)));
    } else {
      const insertPos = current.block.end;
      tr.insertText(`\n${register.text}`, insertPos);
      tr.setSelection(TextSelection.create(tr.doc, Math.min(insertPos + 1, tr.doc.content.size)));
    }
    return tr;
  }

  if (register.linewise && paragraphType) {
    const lines = register.text.split('\n');
    const nodes = lines.map((line) =>
      line ? paragraphType.create(null, state.schema.text(line)) : paragraphType.create(),
    );
    const bounds = getTargetBlockBounds(state.doc, current.block);
    const insertPos = before ? bounds.from : bounds.to;
    let cursorPos = insertPos + 1;
    let offset = insertPos;
    for (const node of nodes) {
      tr.insert(offset, node);
      offset += node.nodeSize;
    }
    cursorPos = Math.min(insertPos + 1, tr.doc.content.size);
    tr.setSelection(TextSelection.near(tr.doc.resolve(cursorPos)));
    return tr;
  }

  const targetCol = before
    ? clampInsertCol(current.block, current.col)
    : clampInsertCol(current.block, current.col + 1);
  const insertPos = current.block.offsetToPos[targetCol];
  tr.insertText(register.text, insertPos);
  const endPos = Math.max(insertPos, insertPos + register.text.length - 1);
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(endPos, tr.doc.content.size))));
  return tr;
}

export function findSearchMatch(
  doc: ProseMirrorNode,
  fromPos: number,
  query: string,
  direction: 1 | -1,
): { from: number; to: number } | null {
  if (!query) return null;
  const needle = query.toLowerCase();
  const blocks = collectTextBlocks(doc);
  if (blocks.length === 0) return null;

  const matches: Array<{ from: number; to: number }> = [];
  for (const b of blocks) {
    const hay = b.text.toLowerCase();
    let idx = hay.indexOf(needle);
    while (idx !== -1) {
      const from = b.offsetToPos[idx];
      const to = b.offsetToPos[Math.min(idx + query.length, b.text.length)];
      matches.push({ from, to });
      idx = hay.indexOf(needle, idx + 1);
    }
  }
  if (matches.length === 0) return null;

  if (direction === 1) {
    return matches.find((m) => m.from > fromPos) ?? matches[0];
  }
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    if (matches[i].from < fromPos) return matches[i];
  }
  return matches[matches.length - 1];
}

function resetPending(vim: MarkdownVimState): void {
  vim.countStr = '';
  vim.pendingOperator = '';
  vim.pendingG = false;
  vim.pendingFind = '';
}

function setMode(
  vim: MarkdownVimState,
  mode: MarkdownVimMode,
  cb: MarkdownVimCallbacks,
): void {
  if (vim.mode !== mode) {
    vim.mode = mode;
    cb.onModeChange?.(toPublicVimMode(vim));
  }
}

function consumeCount(vim: MarkdownVimState): number {
  const parsed = vim.countStr ? Number.parseInt(vim.countStr, 10) : 1;
  vim.countStr = '';
  if (Number.isNaN(parsed) || parsed < 1) return 1;
  return Math.min(parsed, 500);
}

type VimKeyEventLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

function makeReplayEvent(key: string): VimKeyEventLike {
  return { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
}

function isIndentRepeatKeys(keys: string[]): boolean {
  if (keys.length < 2) return false;
  const lastTwo = keys.slice(-2).join('');
  return lastTwo === '>>' || lastTwo === '<<';
}

function replayDotChange(
  state: EditorState,
  vim: MarkdownVimState,
  repeatCount: number,
  cb: MarkdownVimCallbacks,
): MarkdownVimKeyResult {
  const change = vim.lastChange;
  if (!change || change.keys.length === 0 || cb.readOnly) {
    return { handled: true };
  }

  let curState = state;
  const masterTr = state.tr;
  let hadDocChange = false;
  let hadSelectionChange = false;

  const applySubTr = (subTr: Transaction) => {
    for (const step of subTr.steps) {
      masterTr.step(step);
      hadDocChange = true;
    }
    curState = curState.apply(subTr);
    hadSelectionChange = true;
  };

  vim.replayingDot = true;
  try {
    for (let iter = 0; iter < repeatCount; iter += 1) {
      for (const k of change.keys) {
        const res = handleMarkdownVimKeyDownCore(curState, vim, makeReplayEvent(k), cb);
        if (res.tr) {
          applySubTr(res.tr);
        }
      }

      if (change.insertedText !== undefined && vim.mode === 'INSERT') {
        const text = change.insertedText;
        if (text.length > 0) {
          const parts = text.split('\n');
          for (let p = 0; p < parts.length; p += 1) {
            const segment = parts[p];
            if (segment.length > 0) {
              const head = curState.selection.head;
              applySubTr(curState.tr.insertText(segment, head));
            }
            if (p < parts.length - 1) {
              const head = curState.selection.head;
              const blocks = collectTextBlocks(curState.doc);
              const cur = posToBlockCol(blocks, head);
              if (cur?.block.isCodeBlock) {
                applySubTr(curState.tr.insertText('\n', head));
              } else {
                try {
                  applySubTr(curState.tr.split(head));
                } catch {
                  applySubTr(curState.tr.insertText('\n', head));
                }
              }
            }
          }
        }
        const escRes = handleMarkdownVimKeyDownCore(curState, vim, makeReplayEvent('Escape'), cb);
        if (escRes.tr) {
          applySubTr(escRes.tr);
        }
      }
    }
  } finally {
    vim.replayingDot = false;
    resetPending(vim);
    vim.pendingKeys = [];
  }

  if (hadDocChange || hadSelectionChange) {
    try {
      const anchor = Math.max(0, Math.min(curState.selection.anchor, masterTr.doc.content.size));
      const head = Math.max(0, Math.min(curState.selection.head, masterTr.doc.content.size));
      masterTr.setSelection(TextSelection.create(masterTr.doc, anchor, head));
    } catch {
      masterTr.setSelection(
        TextSelection.near(
          masterTr.doc.resolve(Math.min(curState.selection.head, masterTr.doc.content.size)),
        ),
      );
    }
    return { handled: true, tr: masterTr, scrollIntoView: true };
  }

  return { handled: true };
}

/**
 * Pure keydown dispatcher for ProseMirror/Tiptap Vim mode.
 * Mutates `vim` state in-place and returns `{ handled, tr, scrollIntoView }`.
 */
export function handleMarkdownVimKeyDown(
  state: EditorState,
  vim: MarkdownVimState,
  event: VimKeyEventLike,
  cb: MarkdownVimCallbacks,
): MarkdownVimKeyResult {
  if (!vim.enabled) return { handled: false };

  const { key, ctrlKey, metaKey, altKey } = event;

  // Never intercept browser/OS shortcuts (Cmd+C/V/Z, Alt+..., etc.)
  if (metaKey || altKey) return { handled: false };

  // Ignore bare modifier keypresses
  if (key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta' || key === 'CapsLock') {
    return { handled: false };
  }

  const isEscape = key === 'Escape' || (ctrlKey && (key === '[' || key === 'c'));

  // Record INSERT-mode Backspace / Enter for `.` repeat, and finalize on Escape
  if (vim.mode === 'INSERT' && !vim.replayingDot) {
    if (isEscape) {
      if (vim.recordingInsert) {
        vim.lastChange = {
          keys: vim.recordingInsert.keys,
          insertedText: vim.recordingInsert.text,
        };
        vim.recordingInsert = null;
      }
    } else if (vim.recordingInsert) {
      if (key === 'Backspace') {
        vim.recordingInsert.text = vim.recordingInsert.text.slice(0, -1);
      } else if (key === 'Enter') {
        vim.recordingInsert.text += '\n';
      }
    }
  }

  // Dot repeat (`.` or `<count>.`) in NORMAL mode
  if (
    vim.mode === 'NORMAL' &&
    !vim.replayingDot &&
    !ctrlKey &&
    !vim.pendingOperator &&
    !vim.pendingG &&
    !vim.pendingFind &&
    key === '.'
  ) {
    const repeatCount = consumeCount(vim);
    vim.pendingKeys = [];
    return replayDotChange(state, vim, repeatCount, cb);
  }

  const prevMode = vim.mode;
  const hadPendingBefore = Boolean(
    vim.pendingOperator || vim.pendingG || vim.pendingFind || vim.countStr,
  );
  if (prevMode === 'NORMAL' && !vim.replayingDot && !ctrlKey && !isEscape && key.length === 1) {
    if (!hadPendingBefore) {
      vim.pendingKeys = [key];
    } else {
      vim.pendingKeys.push(key);
    }
  }

  const result = handleMarkdownVimKeyDownCore(state, vim, event, cb);

  if (prevMode === 'NORMAL' && !vim.replayingDot) {
    const hasPendingAfter = Boolean(
      vim.pendingOperator || vim.pendingG || vim.pendingFind || vim.countStr,
    );
    if (vim.mode === 'INSERT') {
      if (vim.pendingKeys.length > 0) {
        vim.recordingInsert = { keys: [...vim.pendingKeys], text: '' };
      }
      vim.pendingKeys = [];
    } else if (!hasPendingAfter) {
      if (
        vim.pendingKeys.length > 0 &&
        (result.tr?.docChanged || isIndentRepeatKeys(vim.pendingKeys))
      ) {
        vim.lastChange = { keys: [...vim.pendingKeys] };
      }
      vim.pendingKeys = [];
    }
  }

  return result;
}

function handleMarkdownVimKeyDownCore(
  state: EditorState,
  vim: MarkdownVimState,
  event: VimKeyEventLike,
  cb: MarkdownVimCallbacks,
): MarkdownVimKeyResult {
  if (!vim.enabled) return { handled: false };

  const { key, ctrlKey, metaKey, altKey } = event;

  // Never intercept browser/OS shortcuts (Cmd+C/V/Z, Alt+..., etc.)
  if (metaKey || altKey) return { handled: false };

  // Ignore bare modifier keypresses
  if (key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta' || key === 'CapsLock') {
    return { handled: false };
  }

  const blocks = collectTextBlocks(state.doc);
  const current = posToBlockCol(blocks, state.selection.head);

  // Escape / Ctrl+[ / Ctrl+c exits INSERT or VISUAL back to NORMAL
  const isEscape = key === 'Escape' || (ctrlKey && (key === '[' || key === 'c'));
  if (isEscape) {
    resetPending(vim);
    if (vim.mode === 'INSERT') {
      setMode(vim, 'NORMAL', cb);
      if (current) {
        const backCol = clampNormalCol(current.block, Math.max(0, current.col - 1));
        const pos = current.block.offsetToPos[backCol];
        return {
          handled: true,
          tr: state.tr.setSelection(TextSelection.create(state.doc, pos)),
        };
      }
      return { handled: true };
    }
    if (vim.mode === 'VISUAL' || vim.mode === 'V-LINE') {
      vim.visualAnchor = null;
      setMode(vim, 'NORMAL', cb);
      const pos = state.selection.head;
      return {
        handled: true,
        tr: state.tr.setSelection(TextSelection.near(state.doc.resolve(pos))),
      };
    }
    // Already in NORMAL: collapse any mouse selection
    if (!state.selection.empty) {
      return {
        handled: true,
        tr: state.tr.setSelection(TextSelection.near(state.doc.resolve(state.selection.head))),
      };
    }
    return { handled: true };
  }

  // In INSERT mode, allow normal WYSIWYG typing (except Ctrl+r / Escape handled above)
  if (vim.mode === 'INSERT') {
    return { handled: false };
  }

  // Allow Tab inside NORMAL/VISUAL to be ignored or pass through? Let's keep focus navigation usable.
  if (key === 'Tab') {
    return { handled: false };
  }

  // Ctrl bindings in NORMAL / VISUAL
  if (ctrlKey) {
    if (key === 'r' || key === 'R') {
      resetPending(vim);
      if (!cb.readOnly) {
        cb.onRedo?.();
      }
      return { handled: true };
    }
    if ((key === 'd' || key === 'u') && current) {
      const count = consumeCount(vim);
      const delta = (key === 'd' ? 1 : -1) * Math.max(4, count * 8);
      const targetIdx = Math.max(0, Math.min(blocks.length - 1, current.block.index + delta));
      const targetBlock = blocks[targetIdx];
      const desired = vim.desiredCol ?? current.col;
      vim.desiredCol = desired;
      const col = clampNormalCol(targetBlock, desired);
      const pos = targetBlock.offsetToPos[col];
      const sel =
        (vim.mode === 'VISUAL' || vim.mode === 'V-LINE') && vim.visualAnchor != null
          ? computeVisualSelection(state, blocks, vim.mode, vim.visualAnchor, pos)
          : TextSelection.create(state.doc, pos);
      return { handled: true, tr: state.tr.setSelection(sel), scrollIntoView: true };
    }
    return { handled: false };
  }

  if (!current) {
    return { handled: true };
  }

  // Pending find/replace char (`f`, `F`, `t`, `T`, `r`)
  if (vim.pendingFind) {
    if (key.length !== 1) {
      resetPending(vim);
      return { handled: true };
    }
    const kind = vim.pendingFind;
    vim.pendingFind = '';

    if (kind === 'r') {
      const count = consumeCount(vim);
      vim.pendingOperator = '';
      if (cb.readOnly || current.block.text.length === 0) return { handled: true };
      const fromCol = clampNormalCol(current.block, current.col);
      const toCol = Math.min(current.block.text.length, fromCol + count);
      const fromPos = current.block.offsetToPos[fromCol];
      const toPos = current.block.offsetToPos[toCol];
      const tr = state.tr.insertText(key.repeat(toCol - fromCol), fromPos, toPos);
      tr.setSelection(TextSelection.create(tr.doc, Math.min(toPos - 1, tr.doc.content.size)));
      return { handled: true, tr };
    }

    const count = consumeCount(vim);
    vim.lastFind = { kind, char: key };
    const targetCol = findCharOnLine(current.block.text, current.col, kind, key, count);
    const op = vim.pendingOperator;
    vim.pendingOperator = '';

    if (targetCol === null) return { handled: true };
    return applyMotionResult(state, blocks, vim, current, current.block.index, targetCol, {
      operator: op,
      inclusive: true,
      linewise: false,
      cb,
    });
  }

  // Numeric count prefix (`1`-`9`, or `0` when countStr already started)
  if (key.length === 1 && ((key >= '1' && key <= '9') || (key === '0' && vim.countStr.length > 0))) {
    if (vim.countStr.length < 3) {
      vim.countStr += key;
    }
    return { handled: true };
  }

  // Pending `g` prefix (`gg`, `dgg`, `ygg`, `cgg`)
  if (vim.pendingG) {
    vim.pendingG = false;
    if (key === 'g') {
      const explicitCount = vim.countStr ? consumeCount(vim) : 1;
      const op = vim.pendingOperator;
      vim.pendingOperator = '';
      const targetIdx = Math.max(0, Math.min(blocks.length - 1, explicitCount - 1));
      vim.desiredCol = null;
      return applyMotionResult(
        state,
        blocks,
        vim,
        current,
        targetIdx,
        firstNonSpaceCol(blocks[targetIdx].text),
        {
          operator: op,
          inclusive: true,
          linewise: true,
          cb,
        },
      );
    }
    resetPending(vim);
    return { handled: true };
  }

  if (vim.pendingOperator === '>' || vim.pendingOperator === '<') {
    const dir = vim.pendingOperator;
    resetPending(vim);
    if (!cb.readOnly && key === dir) {
      if (current.block.isCodeBlock) {
        if (dir === '>') {
          const tr = state.tr.insertText('  ', current.block.start);
          tr.setSelection(TextSelection.create(tr.doc, current.block.start + 2));
          return { handled: true, tr };
        }
        const match = /^(?:\t| {1,2})/.exec(current.block.text);
        if (match) {
          const tr = state.tr.delete(current.block.start, current.block.start + match[0].length);
          tr.setSelection(TextSelection.create(tr.doc, current.block.start));
          return { handled: true, tr };
        }
        return { handled: true };
      }
      if (dir === '>') cb.onIndentList?.();
      else cb.onOutdentList?.();
    }
    return { handled: true };
  }

  if (
    (vim.pendingOperator === 'd' && key === 'd') ||
    (vim.pendingOperator === 'c' && key === 'c') ||
    (vim.pendingOperator === 'y' && key === 'y')
  ) {
    const op = vim.pendingOperator;
    const count = consumeCount(vim);
    vim.pendingOperator = '';
    const endIdx = Math.min(blocks.length - 1, current.block.index + count - 1);

    if (op === 'y') {
      const yanked = blocks
        .slice(current.block.index, endIdx + 1)
        .map((b) => b.text)
        .join('\n');
      vim.register = { text: yanked, linewise: true };
      cb.onCopyRegister?.(yanked);
      cb.onStatusMessage?.(`Yanked ${endIdx - current.block.index + 1} line${endIdx > current.block.index ? 's' : ''}`);
      return { handled: true };
    }

    if (cb.readOnly) return { handled: true };
    const { tr, yanked } = deleteBlockRange(state, blocks, current.block.index, endIdx, op === 'c');
    vim.register = { text: yanked, linewise: true };
    cb.onCopyRegister?.(yanked);
    if (op === 'c') {
      setMode(vim, 'INSERT', cb);
    }
    return { handled: true, tr, scrollIntoView: true };
  }

  // Visual mode direct actions (`d`, `x`, `c`, `s`, `y`, `~`)
  if ((vim.mode === 'VISUAL' || vim.mode === 'V-LINE') && !vim.pendingOperator) {
    if (key === 'v') {
      if (vim.mode === 'VISUAL') {
        vim.visualAnchor = null;
        setMode(vim, 'NORMAL', cb);
        return {
          handled: true,
          tr: state.tr.setSelection(TextSelection.near(state.doc.resolve(state.selection.head))),
        };
      }
      setMode(vim, 'VISUAL', cb);
      const anchor = vim.visualAnchor ?? state.selection.anchor;
      return {
        handled: true,
        tr: state.tr.setSelection(
          computeVisualSelection(state, blocks, 'VISUAL', anchor, state.selection.head),
        ),
      };
    }
    if (key === 'V') {
      if (vim.mode === 'V-LINE') {
        vim.visualAnchor = null;
        setMode(vim, 'NORMAL', cb);
        return {
          handled: true,
          tr: state.tr.setSelection(TextSelection.near(state.doc.resolve(state.selection.head))),
        };
      }
      setMode(vim, 'V-LINE', cb);
      const anchor = vim.visualAnchor ?? state.selection.anchor;
      return {
        handled: true,
        tr: state.tr.setSelection(
          computeVisualSelection(state, blocks, 'V-LINE', anchor, state.selection.head),
        ),
      };
    }

    if (key === 'd' || key === 'x' || key === 'c' || key === 's' || key === 'y') {
      const { from, to } = state.selection;
      const linewise = vim.mode === 'V-LINE';
      const selectedText = state.doc.textBetween(from, to, '\n');
      vim.register = { text: selectedText, linewise };
      cb.onCopyRegister?.(selectedText);
      vim.visualAnchor = null;

      if (key === 'y') {
        setMode(vim, 'NORMAL', cb);
        cb.onStatusMessage?.(`Yanked ${selectedText.length} char${selectedText.length === 1 ? '' : 's'}`);
        return {
          handled: true,
          tr: state.tr.setSelection(TextSelection.near(state.doc.resolve(from))),
        };
      }

      if (cb.readOnly) {
        setMode(vim, 'NORMAL', cb);
        return { handled: true };
      }

      let tr: Transaction;
      if (linewise) {
        const startBlk = posToBlockCol(blocks, from)?.block.index ?? current.block.index;
        const endBlk = posToBlockCol(blocks, Math.max(from, to - 1))?.block.index ?? current.block.index;
        tr = deleteBlockRange(state, blocks, startBlk, endBlk, key === 'c' || key === 's').tr;
      } else {
        tr = state.tr.delete(from, to);
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(from, tr.doc.content.size))));
      }
      setMode(vim, key === 'c' || key === 's' ? 'INSERT' : 'NORMAL', cb);
      return { handled: true, tr, scrollIntoView: true };
    }

    if (key === '~' && !cb.readOnly) {
      const { from, to } = state.selection;
      const raw = state.doc.textBetween(from, to, '\n');
      const toggled = Array.from(raw)
        .map((ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()))
        .join('');
      vim.visualAnchor = null;
      setMode(vim, 'NORMAL', cb);
      const tr = state.tr.insertText(toggled, from, to);
      tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(from, tr.doc.content.size))));
      return { handled: true, tr };
    }
  }

  // `g` motion prefix (works in NORMAL, VISUAL, V-LINE, and after operators like d/c/y)
  if (key === 'g') {
    vim.pendingG = true;
    return { handled: true };
  }

  // `f`, `F`, `t`, `T` find prefixes work in NORMAL, VISUAL, V-LINE, and after operators
  if (key === 'f' || key === 'F' || key === 't' || key === 'T') {
    vim.pendingFind = key;
    return { handled: true };
  }

  // Operator prefixes in NORMAL mode (`d`, `c`, `y`, `>`, `<`, `r`)
  if (vim.mode === 'NORMAL' && !vim.pendingOperator) {
    if (key === 'd' || key === 'c' || key === 'y' || key === '>' || key === '<') {
      vim.pendingOperator = key;
      return { handled: true };
    }
    if (key === 'r') {
      vim.pendingFind = 'r';
      return { handled: true };
    }
  }

  // Command bar / search triggers
  if (!vim.pendingOperator && (key === ':' || key === '/' || key === '?')) {
    const visualPrefix =
      key === ':' && (vim.mode === 'VISUAL' || vim.mode === 'V-LINE') ? "'<,'>" : undefined;
    resetPending(vim);
    cb.onOpenCommandBar?.(key, visualPrefix);
    return { handled: true };
  }

  // Repeat last search (`n` / `N`)
  if (!vim.pendingOperator && (key === 'n' || key === 'N')) {
    resetPending(vim);
    if (!vim.lastSearch) return { handled: true };
    const dir = key === 'n' ? vim.lastSearch.direction : (vim.lastSearch.direction * -1) as 1 | -1;
    const match = findSearchMatch(state.doc, state.selection.head, vim.lastSearch.query, dir);
    if (!match) {
      cb.onStatusMessage?.(`Pattern not found: ${vim.lastSearch.query}`);
      return { handled: true };
    }
    const sel =
      (vim.mode === 'VISUAL' || vim.mode === 'V-LINE') && vim.visualAnchor != null
        ? computeVisualSelection(state, blocks, vim.mode, vim.visualAnchor, match.from)
        : TextSelection.create(state.doc, match.from);
    return { handled: true, tr: state.tr.setSelection(sel), scrollIntoView: true };
  }

  // Repeat last find (`;` / `,`)
  if ((key === ';' || key === ',') && vim.lastFind) {
    const count = consumeCount(vim);
    const op = vim.pendingOperator;
    vim.pendingOperator = '';
    const flip: Record<'f' | 'F' | 't' | 'T', 'f' | 'F' | 't' | 'T'> = {
      f: 'F',
      F: 'f',
      t: 'T',
      T: 't',
    };
    const kind = key === ';' ? vim.lastFind.kind : flip[vim.lastFind.kind];
    const targetCol = findCharOnLine(current.block.text, current.col, kind, vim.lastFind.char, count);
    if (targetCol === null) return { handled: true };
    return applyMotionResult(state, blocks, vim, current, current.block.index, targetCol, {
      operator: op,
      inclusive: true,
      linewise: false,
      cb,
    });
  }

  // Direct NORMAL mode entry / editing commands (no pending operator)
  if (vim.mode === 'NORMAL' && !vim.pendingOperator) {
    if (key === 'v' || key === 'V') {
      resetPending(vim);
      const nextMode: MarkdownVimMode = key === 'V' ? 'V-LINE' : 'VISUAL';
      vim.visualAnchor = state.selection.head;
      setMode(vim, nextMode, cb);
      const sel = computeVisualSelection(
        state,
        blocks,
        nextMode,
        vim.visualAnchor,
        state.selection.head,
      );
      return { handled: true, tr: state.tr.setSelection(sel) };
    }

    if (key === 'i') {
      resetPending(vim);
      if (cb.readOnly) return { handled: true };
      setMode(vim, 'INSERT', cb);
      return { handled: true };
    }
    if (key === 'a') {
      resetPending(vim);
      if (cb.readOnly) return { handled: true };
      setMode(vim, 'INSERT', cb);
      const nextCol = clampInsertCol(current.block, current.col + 1);
      const pos = current.block.offsetToPos[nextCol];
      return { handled: true, tr: state.tr.setSelection(TextSelection.create(state.doc, pos)) };
    }
    if (key === 'I') {
      resetPending(vim);
      if (cb.readOnly) return { handled: true };
      setMode(vim, 'INSERT', cb);
      const pos = current.block.offsetToPos[firstNonSpaceCol(current.block.text)];
      return { handled: true, tr: state.tr.setSelection(TextSelection.create(state.doc, pos)) };
    }
    if (key === 'A') {
      resetPending(vim);
      if (cb.readOnly) return { handled: true };
      setMode(vim, 'INSERT', cb);
      const pos = current.block.offsetToPos[current.block.text.length];
      return { handled: true, tr: state.tr.setSelection(TextSelection.create(state.doc, pos)) };
    }
    if (key === 'o' || key === 'O') {
      resetPending(vim);
      if (cb.readOnly) return { handled: true };
      const tr = openNewLine(state, current.block, key === 'O');
      setMode(vim, 'INSERT', cb);
      return { handled: true, tr, scrollIntoView: true };
    }
    if (key === 'x' || key === 's') {
      const count = consumeCount(vim);
      if (cb.readOnly || current.block.text.length === 0) {
        if (key === 's' && !cb.readOnly) setMode(vim, 'INSERT', cb);
        return { handled: true };
      }
      const fromCol = clampNormalCol(current.block, current.col);
      const toCol = Math.min(current.block.text.length, fromCol + count);
      const fromPos = current.block.offsetToPos[fromCol];
      const toPos = current.block.offsetToPos[toCol];
      const deleted = current.block.text.slice(fromCol, toCol);
      vim.register = { text: deleted, linewise: false };
      cb.onCopyRegister?.(deleted);
      const tr = state.tr.delete(fromPos, toPos);
      const nextLen = current.block.text.length - (toCol - fromCol);
      const nextPos =
        key === 's'
          ? fromPos
          : Math.min(fromPos, current.block.start + Math.max(0, nextLen - 1));
      tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(nextPos, tr.doc.content.size))));
      if (key === 's') setMode(vim, 'INSERT', cb);
      return { handled: true, tr };
    }
    if (key === 'X') {
      const count = consumeCount(vim);
      if (cb.readOnly || current.col === 0) return { handled: true };
      const toCol = current.col;
      const fromCol = Math.max(0, toCol - count);
      const fromPos = current.block.offsetToPos[fromCol];
      const toPos = current.block.offsetToPos[toCol];
      const deleted = current.block.text.slice(fromCol, toCol);
      vim.register = { text: deleted, linewise: false };
      cb.onCopyRegister?.(deleted);
      const tr = state.tr.delete(fromPos, toPos);
      tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(fromPos, tr.doc.content.size))));
      return { handled: true, tr };
    }
    if (key === 'S') {
      resetPending(vim);
      if (cb.readOnly) return { handled: true };
      const { tr, yanked } = deleteBlockRange(state, blocks, current.block.index, current.block.index, true);
      vim.register = { text: yanked, linewise: true };
      cb.onCopyRegister?.(yanked);
      setMode(vim, 'INSERT', cb);
      return { handled: true, tr };
    }
    if (key === 'D' || key === 'C') {
      resetPending(vim);
      if (cb.readOnly) return { handled: true };
      const fromPos = current.block.offsetToPos[current.col];
      const toPos = current.block.end;
      const deleted = current.block.text.slice(current.col);
      vim.register = { text: deleted, linewise: false };
      cb.onCopyRegister?.(deleted);
      const tr = state.tr.delete(fromPos, toPos);
      const nextPos = key === 'C' ? fromPos : Math.max(current.block.start, fromPos - 1);
      tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(nextPos, tr.doc.content.size))));
      if (key === 'C') setMode(vim, 'INSERT', cb);
      return { handled: true, tr };
    }
    if (key === 'Y') {
      const count = consumeCount(vim);
      const endIdx = Math.min(blocks.length - 1, current.block.index + count - 1);
      const yanked = blocks
        .slice(current.block.index, endIdx + 1)
        .map((b) => b.text)
        .join('\n');
      vim.register = { text: yanked, linewise: true };
      cb.onCopyRegister?.(yanked);
      cb.onStatusMessage?.(`Yanked ${endIdx - current.block.index + 1} line${endIdx > current.block.index ? 's' : ''}`);
      return { handled: true };
    }
    if (key === 'p' || key === 'P') {
      resetPending(vim);
      if (cb.readOnly) return { handled: true };
      const tr = putRegister(state, current, vim.register, key === 'P');
      return tr ? { handled: true, tr, scrollIntoView: true } : { handled: true };
    }
    if (key === 'J') {
      resetPending(vim);
      if (cb.readOnly || current.block.index + 1 >= blocks.length) return { handled: true };
      const nextBlock = blocks[current.block.index + 1];
      const sep = current.block.text.length > 0 && nextBlock.text.length > 0 ? ' ' : '';
      const tr = state.tr;
      const joinPos = current.block.end;
      if (
        current.block.isCodeBlock &&
        nextBlock.isCodeBlock &&
        current.block.nodePos === nextBlock.nodePos
      ) {
        const leadingSpaces = nextBlock.text.length - nextBlock.text.trimStart().length;
        tr.insertText(sep, joinPos, nextBlock.start + leadingSpaces);
        tr.setSelection(TextSelection.create(tr.doc, Math.min(joinPos, tr.doc.content.size)));
        return { handled: true, tr };
      }
      if (nextBlock.isCodeBlock && nextBlock.end < nextBlock.nodeEnd) {
        // Joining a paragraph with the first line of a multi-line codeBlock
        tr.delete(nextBlock.start, nextBlock.end + 1);
      } else {
        tr.delete(nextBlock.nodePos, nextBlock.nodeEnd + 1);
      }
      if (nextBlock.text.length > 0 || sep) {
        tr.insertText(`${sep}${nextBlock.text.trimStart()}`, joinPos);
      }
      tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(joinPos, tr.doc.content.size))));
      return { handled: true, tr };
    }
    if (key === 'u') {
      resetPending(vim);
      if (!cb.readOnly) {
        cb.onUndo?.();
      }
      return { handled: true };
    }
    if (key === '~') {
      const count = consumeCount(vim);
      if (cb.readOnly || current.block.text.length === 0) return { handled: true };
      const fromCol = clampNormalCol(current.block, current.col);
      const toCol = Math.min(current.block.text.length, fromCol + count);
      const raw = current.block.text.slice(fromCol, toCol);
      const toggled = Array.from(raw)
        .map((ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()))
        .join('');
      const fromPos = current.block.offsetToPos[fromCol];
      const toPos = current.block.offsetToPos[toCol];
      const tr = state.tr.insertText(toggled, fromPos, toPos);
      const nextCol = clampNormalCol(current.block, toCol);
      tr.setSelection(TextSelection.create(tr.doc, current.block.offsetToPos[nextCol]));
      return { handled: true, tr };
    }
  }

  // Motions (work in NORMAL, VISUAL, V-LINE, and with pending operators d/c/y)
  const op = vim.pendingOperator;
  const hadExplicitCount = vim.countStr.length > 0;
  const count = consumeCount(vim);
  vim.pendingOperator = '';

  let targetBlockIdx = current.block.index;
  let targetCol = current.col;
  let inclusive = false;
  let linewise = false;
  let isMotion = true;

  switch (key) {
    case 'h':
    case 'ArrowLeft':
      targetCol = Math.max(0, current.col - count);
      vim.desiredCol = null;
      break;
    case 'l':
    case 'ArrowRight':
      targetCol = Math.min(
        op || vim.mode === 'VISUAL' ? current.block.text.length : Math.max(0, current.block.text.length - 1),
        current.col + count,
      );
      vim.desiredCol = null;
      break;
    case 'j':
    case 'ArrowDown': {
      targetBlockIdx = Math.min(blocks.length - 1, current.block.index + count);
      const desired = vim.desiredCol ?? current.col;
      vim.desiredCol = desired;
      targetCol = clampNormalCol(blocks[targetBlockIdx], desired);
      linewise = Boolean(op);
      break;
    }
    case 'k':
    case 'ArrowUp': {
      targetBlockIdx = Math.max(0, current.block.index - count);
      const desired = vim.desiredCol ?? current.col;
      vim.desiredCol = desired;
      targetCol = clampNormalCol(blocks[targetBlockIdx], desired);
      linewise = Boolean(op);
      break;
    }
    case '0':
    case 'Home':
      targetCol = 0;
      vim.desiredCol = null;
      break;
    case '^':
      targetCol = firstNonSpaceCol(current.block.text);
      vim.desiredCol = null;
      break;
    case '$':
    case 'End':
      targetCol = op ? current.block.text.length : clampNormalCol(current.block, current.block.text.length - 1);
      inclusive = !op;
      vim.desiredCol = null;
      break;
    case 'w':
    case 'W': {
      const bigWord = key === 'W';
      let pos = { blockIdx: current.block.index, col: current.col };
      for (let i = 0; i < count; i += 1) {
        pos = stepWordForward(blocks, pos.blockIdx, pos.col, bigWord);
      }
      targetBlockIdx = pos.blockIdx;
      targetCol = pos.col;
      // In `cw` / `dw` at last word of line, extend to end of current block if we crossed blocks
      if (op && targetBlockIdx > current.block.index) {
        targetBlockIdx = current.block.index;
        targetCol = current.block.text.length;
      }
      vim.desiredCol = null;
      break;
    }
    case 'b':
    case 'B': {
      const bigWord = key === 'B';
      let pos = { blockIdx: current.block.index, col: current.col };
      for (let i = 0; i < count; i += 1) {
        pos = stepWordBackward(blocks, pos.blockIdx, pos.col, bigWord);
      }
      targetBlockIdx = pos.blockIdx;
      targetCol = pos.col;
      vim.desiredCol = null;
      break;
    }
    case 'e':
    case 'E': {
      const bigWord = key === 'E';
      let pos = { blockIdx: current.block.index, col: current.col };
      for (let i = 0; i < count; i += 1) {
        pos = stepWordEnd(blocks, pos.blockIdx, pos.col, bigWord);
      }
      targetBlockIdx = pos.blockIdx;
      targetCol = pos.col;
      inclusive = true;
      vim.desiredCol = null;
      break;
    }
    case 'G': {
      targetBlockIdx = hadExplicitCount ? Math.min(blocks.length - 1, count - 1) : blocks.length - 1;
      targetCol = firstNonSpaceCol(blocks[targetBlockIdx].text);
      linewise = Boolean(op);
      vim.desiredCol = null;
      break;
    }
    case '}':
      targetBlockIdx = Math.min(blocks.length - 1, current.block.index + count);
      targetCol = 0;
      vim.desiredCol = null;
      break;
    case '{':
      targetBlockIdx = Math.max(0, current.block.index - count);
      targetCol = 0;
      vim.desiredCol = null;
      break;
    default:
      isMotion = false;
      break;
  }

  if (!isMotion) {
    // Swallow all unhandled keys in NORMAL/VISUAL so accidental typing never corrupts the doc
    return { handled: true };
  }

  return applyMotionResult(state, blocks, vim, current, targetBlockIdx, targetCol, {
    operator: op,
    inclusive,
    linewise,
    cb,
  });
}

function applyMotionResult(
  state: EditorState,
  blocks: TextBlockInfo[],
  vim: MarkdownVimState,
  current: { block: TextBlockInfo; col: number },
  targetBlockIdx: number,
  targetCol: number,
  opts: {
    operator: MarkdownVimState['pendingOperator'];
    inclusive: boolean;
    linewise: boolean;
    cb: MarkdownVimCallbacks;
  },
): MarkdownVimKeyResult {
  const targetBlock = blocks[targetBlockIdx];
  const safeCol = clampInsertCol(targetBlock, targetCol);
  const targetPos = targetBlock.offsetToPos[safeCol];

  if (opts.operator === 'd' || opts.operator === 'c' || opts.operator === 'y') {
    if (opts.linewise) {
      const startIdx = Math.min(current.block.index, targetBlockIdx);
      const endIdx = Math.max(current.block.index, targetBlockIdx);
      if (opts.operator === 'y') {
        const yanked = blocks
          .slice(startIdx, endIdx + 1)
          .map((b) => b.text)
          .join('\n');
        vim.register = { text: yanked, linewise: true };
        opts.cb.onCopyRegister?.(yanked);
        opts.cb.onStatusMessage?.(`Yanked ${endIdx - startIdx + 1} lines`);
        return { handled: true };
      }
      if (opts.cb.readOnly) return { handled: true };
      const { tr, yanked } = deleteBlockRange(state, blocks, startIdx, endIdx, opts.operator === 'c');
      vim.register = { text: yanked, linewise: true };
      opts.cb.onCopyRegister?.(yanked);
      if (opts.operator === 'c') setMode(vim, 'INSERT', opts.cb);
      return { handled: true, tr, scrollIntoView: true };
    }

    const startPos = current.block.offsetToPos[current.col];
    let from = Math.min(startPos, targetPos);
    let to = Math.max(startPos, targetPos);
    if (opts.inclusive) {
      const endBlock = targetPos >= startPos ? targetBlock : current.block;
      const endCol = targetPos >= startPos ? safeCol : current.col;
      to = endBlock.offsetToPos[Math.min(endCol + 1, endBlock.text.length)];
    }
    if (from === to) return { handled: true };

    const yanked = state.doc.textBetween(from, to, '\n');
    vim.register = { text: yanked, linewise: false };
    opts.cb.onCopyRegister?.(yanked);

    if (opts.operator === 'y') {
      opts.cb.onStatusMessage?.(`Yanked ${yanked.length} char${yanked.length === 1 ? '' : 's'}`);
      return { handled: true };
    }
    if (opts.cb.readOnly) return { handled: true };

    const tr = state.tr.delete(from, to);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(from, tr.doc.content.size))));
    if (opts.operator === 'c') {
      setMode(vim, 'INSERT', opts.cb);
    }
    return { handled: true, tr, scrollIntoView: true };
  }

  // Plain movement or Visual selection extension
  const normalCol = clampNormalCol(targetBlock, safeCol);
  const destPos = targetBlock.offsetToPos[normalCol];

  if ((vim.mode === 'VISUAL' || vim.mode === 'V-LINE') && vim.visualAnchor != null) {
    const sel = computeVisualSelection(state, blocks, vim.mode, vim.visualAnchor, destPos);
    return { handled: true, tr: state.tr.setSelection(sel), scrollIntoView: true };
  }

  // If moving onto a non-textblock atom like Gist, keep cursor in nearest textblock
  if (state.selection instanceof NodeSelection) {
    return {
      handled: true,
      tr: state.tr.setSelection(TextSelection.create(state.doc, destPos)),
      scrollIntoView: true,
    };
  }

  return {
    handled: true,
    tr: state.tr.setSelection(TextSelection.create(state.doc, destPos)),
    scrollIntoView: true,
  };
}
