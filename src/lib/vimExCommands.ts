import type { EditorSettings, Language } from '../types';

export interface VimCommandHandlers {
  onRun: () => void;
  onClear: () => void;
  onChangeLanguage: (lang: Language) => void;
  onShareSnapshot: () => void;
  onOpenHelp: () => void;
  onUpdateSettings: (updater: (prev: EditorSettings) => EditorSettings) => void;
  onStatusMessage: (message: string) => void;
  onToggleMarkdownMode?: (mode: 'doc' | 'source') => void;
}

export function parseLanguageAlias(input: string): Language | null {
  const normalized = input.trim().toLowerCase();
  if (normalized === 'js' || normalized === 'javascript') return 'javascript';
  if (normalized === 'ts' || normalized === 'typescript') return 'typescript';
  if (normalized === 'py' || normalized === 'python' || normalized === 'python3') return 'python';
  if (normalized === 'kt' || normalized === 'kts' || normalized === 'kotlin') return 'kotlin';
  if (normalized === 'dart') return 'dart';
  if (normalized === 'flutter' || normalized === 'fl') return 'flutter';
  if (normalized === 'swift') return 'swift';
  if (normalized === 'go' || normalized === 'golang') return 'go';
  if (normalized === 'rs' || normalized === 'rust') return 'rust';
  if (normalized === 'cpp' || normalized === 'c++' || normalized === 'cxx' || normalized === 'cc') {
    return 'cpp';
  }
  if (normalized === 'md' || normalized === 'markdown') return 'markdown';
  return null;
}

export interface SetDirectiveResult {
  patch?: Partial<EditorSettings>;
  language?: Language;
  message: string;
  ok: boolean;
}

/**
 * Parses common Vim `:set` options like `nu`, `nonu`, `rnu`, `nornu`, `rnu!`,
 * `wrap`, `nowrap`, `wrap!`, `ts=4`, `tabstop=2`, `vim`, `novim`, `theme=light`.
 */
export function applySetDirective(
  expr: string,
  current: EditorSettings,
): SetDirectiveResult {
  const token = expr.trim().toLowerCase();
  if (!token) {
    return {
      ok: true,
      message: `nu=${current.lineNumbers} rnu=${current.relativeLineNumbers} wrap=${current.lineWrap} ts=${current.tabSize} vim=${current.vimEnabled}`,
    };
  }

  const toggle = token.endsWith('!');
  const clean = toggle ? token.slice(0, -1) : token;

  // key=value or key:value forms
  const eqIdx = clean.search(/[=:]/);
  if (eqIdx > 0) {
    const key = clean.slice(0, eqIdx).trim();
    const val = clean.slice(eqIdx + 1).trim();

    if (key === 'ts' || key === 'tabstop' || key === 'sw' || key === 'shiftwidth') {
      const parsed = Number.parseInt(val, 10);
      if (Number.isNaN(parsed) || parsed < 1 || parsed > 8) {
        return { ok: false, message: `Invalid tabstop: ${val} (expected 1-8)` };
      }
      return {
        ok: true,
        patch: { tabSize: parsed },
        message: `set tabstop=${parsed}`,
      };
    }

    if (key === 'lang' || key === 'ft' || key === 'filetype') {
      const lang = parseLanguageAlias(val);
      if (!lang) {
        return { ok: false, message: `Unknown language "${val}" (use js, ts, py, kt, dart)` };
      }
      return {
        ok: true,
        language: lang,
        message: `set filetype=${lang}`,
      };
    }

    if (key === 'bg' || key === 'background' || key === 'theme') {
      if (val === 'dark' || val === 'light') {
        return {
          ok: true,
          patch: { theme: val },
          message: `set background=${val}`,
        };
      }
      return { ok: false, message: `Unknown theme "${val}" (use dark or light)` };
    }

    return { ok: false, message: `Unknown option: ${token}` };
  }

  // Boolean options
  switch (clean) {
    case 'nu':
    case 'number': {
      const next = toggle ? !current.lineNumbers : true;
      return {
        ok: true,
        patch: next ? { lineNumbers: true } : { lineNumbers: false, relativeLineNumbers: false },
        message: next ? 'set number' : 'set nonumber',
      };
    }
    case 'nonu':
    case 'nonumber':
      return {
        ok: true,
        patch: { lineNumbers: false, relativeLineNumbers: false },
        message: 'set nonumber',
      };

    case 'rnu':
    case 'relativenumber': {
      const next = toggle ? !current.relativeLineNumbers : true;
      return {
        ok: true,
        patch: { relativeLineNumbers: next, lineNumbers: next ? true : current.lineNumbers },
        message: next ? 'set relativenumber' : 'set norelativenumber',
      };
    }
    case 'nornu':
    case 'norelativenumber':
      return { ok: true, patch: { relativeLineNumbers: false }, message: 'set norelativenumber' };

    case 'wrap': {
      const next = toggle ? !current.lineWrap : true;
      return { ok: true, patch: { lineWrap: next }, message: next ? 'set wrap' : 'set nowrap' };
    }
    case 'nowrap':
      return { ok: true, patch: { lineWrap: false }, message: 'set nowrap' };

    case 'vim': {
      const next = toggle ? !current.vimEnabled : true;
      return { ok: true, patch: { vimEnabled: next }, message: next ? 'Vim mode ON' : 'Vim mode OFF' };
    }
    case 'novim':
      return { ok: true, patch: { vimEnabled: false }, message: 'Vim mode OFF' };

    default:
      return { ok: false, message: `Unknown option: ${token}` };
  }
}

export type VimSubstituteRange =
  | { kind: 'all' }
  | { kind: 'current' }
  | { kind: 'selection' }
  | { kind: 'lines'; start: number | '.' | '$'; end: number | '.' | '$' };

export interface VimSubstituteCommand {
  range: VimSubstituteRange;
  pattern: string;
  replacement: string;
  global: boolean;
  ignoreCase: boolean;
  countOnly: boolean;
}

/**
 * Expands Vim replacement metacharacters (`&`, `\0`, `\1`..`\9`, `\n`, `\t`, `\\`, `\&`)
 * for a single RegExp match.
 */
export function expandVimReplacement(rawReplacement: string, match: RegExpExecArray): string {
  let out = '';
  for (let i = 0; i < rawReplacement.length; i += 1) {
    const ch = rawReplacement[i];
    if (ch === '&') {
      out += match[0] ?? '';
      continue;
    }
    if (ch === '\\' && i + 1 < rawReplacement.length) {
      const next = rawReplacement[i + 1];
      if (next === '&') {
        out += '&';
        i += 1;
        continue;
      }
      if (next === '\\') {
        out += '\\';
        i += 1;
        continue;
      }
      if (next === 'n') {
        out += '\n';
        i += 1;
        continue;
      }
      if (next === 't') {
        out += '\t';
        i += 1;
        continue;
      }
      if (next >= '0' && next <= '9') {
        const idx = Number.parseInt(next, 10);
        out += match[idx] ?? '';
        i += 1;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function parseLineAddress(token: string): number | '.' | '$' | null {
  const t = token.trim();
  if (t === '.' || t === '$') return t;
  if (/^\d+$/.test(t)) {
    const n = Number.parseInt(t, 10);
    return n >= 1 ? n : 1;
  }
  return null;
}

/**
 * Parses Vim Ex substitute commands such as:
 *   `%s/aaa/bbb/g`, `s/aaa/bbb/gi`, `'<,'>s/foo/bar/g`, `1,5s#http://#https://#g`, `%s/old//g`, `%s/foo/bar/gn`.
 */
export function parseVimSubstituteCommand(rawInput: string): VimSubstituteCommand | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Match optional range prefix + command name (`s`, `sub`, `substitute`) + non-alphanumeric delimiter
  const headerMatch =
    /^(%|'<,'>|(?:(?:\d+|\.|\$)(?:,(?:\d+|\.|\$))?))?\s*(?:substitute|sub|s)([^A-Za-z0-9\s])(.*)$/.exec(
      trimmed,
    );
  if (!headerMatch) return null;

  const rawRange = (headerMatch[1] ?? '').trim();
  const delim = headerMatch[2];
  const rest = headerMatch[3];

  let range: VimSubstituteRange;
  if (!rawRange) {
    range = { kind: 'current' };
  } else if (rawRange === '%') {
    range = { kind: 'all' };
  } else if (rawRange === "'<,'>") {
    range = { kind: 'selection' };
  } else if (rawRange.includes(',')) {
    const [a, b] = rawRange.split(',');
    const start = parseLineAddress(a);
    const end = parseLineAddress(b);
    if (start === null || end === null) return null;
    range = { kind: 'lines', start, end };
  } else {
    const line = parseLineAddress(rawRange);
    if (line === null) return null;
    range = { kind: 'lines', start: line, end: line };
  }

  // Split `rest` on unescaped delimiter into: pattern, replacement, [flags]
  const segments: string[] = [];
  let current = '';
  let i = 0;
  while (i < rest.length) {
    const ch = rest[i];
    if (ch === '\\' && i + 1 < rest.length) {
      if (rest[i + 1] === delim) {
        current += delim;
        i += 2;
        continue;
      }
      current += ch + rest[i + 1];
      i += 2;
      continue;
    }
    if (ch === delim && segments.length < 2) {
      segments.push(current);
      current = '';
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }
  segments.push(current);

  if (segments.length < 2) return null;
  const pattern = segments[0];
  const replacement = segments[1];
  const rawFlags = (segments[2] ?? '').trim();

  if (!pattern) return null;

  let global = false;
  let ignoreCase = false;
  let countOnly = false;
  for (const flag of rawFlags) {
    if (flag === 'g') global = true;
    else if (flag === 'i') ignoreCase = true;
    else if (flag === 'I') ignoreCase = false;
    else if (flag === 'n') countOnly = true;
    else if (flag === ' ') continue;
    else return null;
  }

  return {
    range,
    pattern,
    replacement,
    global,
    ignoreCase,
    countOnly,
  };
}

export interface MarkdownExCommandHandlers extends VimCommandHandlers {
  onUndo?: () => void;
  onRedo?: () => void;
  onJumpToLine?: (lineNumber: number) => void;
  onSubstitute?: (cmd: VimSubstituteCommand) => void;
}

export interface ProseMirrorSubstituteNodeLike {
  isText: boolean;
  isTextblock: boolean;
  text?: string | null;
  nodeSize: number;
  content: { size: number };
  descendants: (
    callback: (node: ProseMirrorSubstituteNodeLike, pos: number) => boolean | void,
  ) => void;
}

export interface ProseMirrorTextReplacement {
  from: number;
  to: number;
  text: string;
}

export interface ProseMirrorSubstituteResult {
  ok: boolean;
  edits: ProseMirrorTextReplacement[];
  matchCount: number;
  lineCount: number;
  message: string;
}

/**
 * Computes ProseMirror document text replacements for a parsed Vim `:s` / `:%s` command
 * while preserving rich marks, headings, code blocks, and single-step undo atomicity.
 */
export function computeProseMirrorSubstituteEdits(
  doc: ProseMirrorSubstituteNodeLike,
  selection: { from: number; to: number; head: number },
  cmd: VimSubstituteCommand,
): ProseMirrorSubstituteResult {
  interface DocLine {
    lineNumber: number;
    text: string;
    /** Length === text.length + 1; charPos[i] is the ProseMirror pos at character i */
    charPos: number[];
    fromPos: number;
    toPos: number;
  }

  const lines: DocLine[] = [];
  let currentLineNumber = 1;

  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;

    const blockStart = pos + 1;
    const blockEnd = pos + node.nodeSize - 1;
    const chars: string[] = [];
    const positions: number[] = [];

    node.descendants((child, relPos) => {
      if (child.isText && child.text) {
        const textStart = pos + 1 + relPos;
        for (let i = 0; i < child.text.length; i += 1) {
          chars.push(child.text[i]);
          positions.push(textStart + i);
        }
      }
      return false;
    });

    // Split textblock into logical `\n`-delimited lines (handles multi-line code blocks cleanly)
    let segChars: string[] = [];
    let segPos: number[] = [];
    let segStartPos = blockStart;

    for (let i = 0; i < chars.length; i += 1) {
      if (chars[i] === '\n') {
        const segEndPos = positions[i];
        segPos.push(segEndPos);
        lines.push({
          lineNumber: currentLineNumber++,
          text: segChars.join(''),
          charPos: segPos,
          fromPos: segStartPos,
          toPos: segEndPos,
        });
        segChars = [];
        segPos = [];
        segStartPos = positions[i] + 1;
      } else {
        if (segChars.length === 0) segStartPos = positions[i];
        segChars.push(chars[i]);
        segPos.push(positions[i]);
      }
    }

    segPos.push(blockEnd);
    lines.push({
      lineNumber: currentLineNumber++,
      text: segChars.join(''),
      charPos: segPos,
      fromPos: segStartPos,
      toPos: blockEnd,
    });

    return false;
  });

  if (lines.length === 0) {
    return {
      ok: true,
      edits: [],
      matchCount: 0,
      lineCount: 0,
      message: `E486: Pattern not found: ${cmd.pattern}`,
    };
  }

  const findLineForPos = (p: number): number => {
    for (const line of lines) {
      if (p >= line.fromPos - 1 && p <= line.toPos) {
        return line.lineNumber;
      }
    }
    return p <= lines[0].fromPos ? 1 : lines.length;
  };

  const headLine = findLineForPos(selection.head);
  let startLine = 1;
  let endLine = lines.length;

  if (cmd.range.kind === 'current') {
    startLine = headLine;
    endLine = headLine;
  } else if (cmd.range.kind === 'selection') {
    const selFrom = Math.min(selection.from, selection.to);
    const selTo = Math.max(selection.from, selection.to);
    startLine = findLineForPos(selFrom);
    endLine = findLineForPos(selTo);
  } else if (cmd.range.kind === 'lines') {
    const resolveAddr = (addr: number | '.' | '$'): number => {
      if (addr === '.') return headLine;
      if (addr === '$') return lines.length;
      return Math.max(1, Math.min(addr, lines.length));
    };
    const a = resolveAddr(cmd.range.start);
    const b = resolveAddr(cmd.range.end);
    startLine = Math.min(a, b);
    endLine = Math.max(a, b);
  }

  let regex: RegExp;
  try {
    const flags = `${cmd.global ? 'g' : ''}${cmd.ignoreCase ? 'i' : ''}`;
    regex = new RegExp(cmd.pattern, flags);
  } catch (err) {
    return {
      ok: false,
      edits: [],
      matchCount: 0,
      lineCount: 0,
      message: `E486: Invalid pattern: ${err instanceof Error ? err.message : cmd.pattern}`,
    };
  }

  const edits: ProseMirrorTextReplacement[] = [];
  let matchCount = 0;
  let matchedLines = 0;

  for (const line of lines) {
    if (line.lineNumber < startLine || line.lineNumber > endLine) continue;
    regex.lastIndex = 0;
    let lineHadMatch = false;

    if (cmd.global) {
      let m: RegExpExecArray | null;
      while ((m = regex.exec(line.text)) !== null) {
        const startIdx = m.index;
        const endIdx = startIdx + m[0].length;
        const from = line.charPos[startIdx] ?? line.fromPos;
        const to = line.charPos[endIdx] ?? line.toPos;
        edits.push({ from, to, text: expandVimReplacement(cmd.replacement, m) });
        matchCount += 1;
        lineHadMatch = true;
        if (m[0].length === 0) {
          regex.lastIndex += 1;
          if (regex.lastIndex > line.text.length) break;
        }
      }
    } else {
      const m = regex.exec(line.text);
      if (m) {
        const startIdx = m.index;
        const endIdx = startIdx + m[0].length;
        const from = line.charPos[startIdx] ?? line.fromPos;
        const to = line.charPos[endIdx] ?? line.toPos;
        edits.push({ from, to, text: expandVimReplacement(cmd.replacement, m) });
        matchCount += 1;
        lineHadMatch = true;
      }
    }

    if (lineHadMatch) matchedLines += 1;
  }

  if (matchCount === 0) {
    return {
      ok: true,
      edits: [],
      matchCount: 0,
      lineCount: 0,
      message: `E486: Pattern not found: ${cmd.pattern}`,
    };
  }

  const verb = cmd.countOnly
    ? `${matchCount} match${matchCount === 1 ? '' : 'es'}`
    : `${matchCount} substitution${matchCount === 1 ? '' : 's'}`;
  const message = `${verb} on ${matchedLines} line${matchedLines === 1 ? '' : 's'}`;

  return {
    ok: true,
    edits,
    matchCount,
    lineCount: matchedLines,
    message,
  };
}

export const MAX_VIM_COMMAND_HISTORY = 50;

export interface VimHistoryNavigationState {
  /** `-1` means editing the live draft; `0..entries.length - 1` points into `entries` (oldest -> newest) */
  index: number;
  /** Unsent text saved when the user first pressed ArrowUp */
  draft: string;
}

/**
 * Appends a non-empty command/search entry to history, deduplicating any prior identical entry
 * and capping length at `maxEntries` (oldest at index 0, newest at end).
 */
export function pushVimHistory(
  entries: readonly string[],
  rawEntry: string,
  maxEntries = MAX_VIM_COMMAND_HISTORY,
): string[] {
  const entry = rawEntry.trim();
  if (!entry) return [...entries];
  const filtered = entries.filter((item) => item !== entry);
  filtered.push(entry);
  if (filtered.length > maxEntries) {
    return filtered.slice(filtered.length - maxEntries);
  }
  return filtered;
}

/**
 * Steps backward (`prev` / ArrowUp) or forward (`next` / ArrowDown) through Vim command history,
 * preserving the user's unsent draft when returning past the newest entry.
 */
export function navigateVimHistory(
  entries: readonly string[],
  nav: VimHistoryNavigationState,
  currentValue: string,
  direction: 'prev' | 'next',
): { value: string; nav: VimHistoryNavigationState; changed: boolean } {
  if (entries.length === 0) {
    return { value: currentValue, nav, changed: false };
  }

  if (direction === 'prev') {
    if (nav.index === -1) {
      const nextIdx = entries.length - 1;
      return {
        value: entries[nextIdx],
        nav: { index: nextIdx, draft: currentValue },
        changed: true,
      };
    }
    if (nav.index > 0) {
      const nextIdx = nav.index - 1;
      return {
        value: entries[nextIdx],
        nav: { index: nextIdx, draft: nav.draft },
        changed: true,
      };
    }
    return { value: currentValue, nav, changed: false };
  }

  // direction === 'next'
  if (nav.index === -1) {
    return { value: currentValue, nav, changed: false };
  }
  if (nav.index < entries.length - 1) {
    const nextIdx = nav.index + 1;
    return {
      value: entries[nextIdx],
      nav: { index: nextIdx, draft: nav.draft },
      changed: true,
    };
  }
  return {
    value: nav.draft,
    nav: { index: -1, draft: '' },
    changed: true,
  };
}

export function loadVimHistory(storageKey: string): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(-MAX_VIM_COMMAND_HISTORY);
  } catch {
    return [];
  }
}

export function saveVimHistory(storageKey: string, entries: readonly string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(storageKey, JSON.stringify(entries.slice(-MAX_VIM_COMMAND_HISTORY)));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

/**
 * Executes a Vim Ex command line (without the leading `:`) for editors that
 * implement their own Ex command bar (e.g., Markdown WYSIWYG Doc mode).
 */
export function executeExCommandLine(
  rawInput: string,
  handlers: MarkdownExCommandHandlers,
): boolean {
  const trimmed = rawInput.trim();
  if (!trimmed) return false;

  // Numeric line jump: `:12`
  if (/^\d+$/.test(trimmed)) {
    const lineNum = Number.parseInt(trimmed, 10);
    handlers.onJumpToLine?.(lineNum);
    handlers.onStatusMessage(`Line ${lineNum}`);
    return true;
  }

  // Vim substitute: `:%s/aaa/bbb/g`, `:s/aaa/bbb/`, `:'<,'>s/aaa/bbb/gi`, `:1,5s#a#b#g`
  const subCmd = parseVimSubstituteCommand(trimmed);
  if (subCmd) {
    if (handlers.onSubstitute) {
      handlers.onSubstitute(subCmd);
    } else {
      handlers.onStatusMessage('Substitute is not available in this view');
    }
    return true;
  }

  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const args = parts.slice(1);

  switch (cmd) {
    case 'w':
    case 'write':
    case 'wq':
    case 'run':
      handlers.onStatusMessage(`:${cmd} — Updating Markdown stats...`);
      handlers.onRun();
      return true;
    case 'cl':
    case 'clear':
      handlers.onClear();
      handlers.onStatusMessage(':clear — Console cleared');
      return true;
    case 'u':
    case 'undo':
      handlers.onUndo?.();
      return true;
    case 'red':
    case 'redo':
      handlers.onRedo?.();
      return true;
    case 'src':
    case 'source':
    case 'raw':
      handlers.onToggleMarkdownMode?.('source');
      handlers.onStatusMessage('Switched to raw Markdown source');
      return true;
    case 'doc':
    case 'preview':
      handlers.onToggleMarkdownMode?.('doc');
      handlers.onStatusMessage('Switched to Markdown Doc preview');
      return true;
    case 'lang': {
      const parsed = parseLanguageAlias(args[0] ?? '');
      if (parsed) {
        handlers.onChangeLanguage(parsed);
        handlers.onStatusMessage(`Switched runtime to ${parsed}`);
      } else {
        handlers.onStatusMessage('Usage: :lang js | ts | py | kt | dart | md');
      }
      return true;
    }
    case 'share':
      handlers.onShareSnapshot();
      return true;
    case 'h':
    case 'help':
      handlers.onOpenHelp();
      return true;
    case 'se':
    case 'set': {
      if (args.length === 0) {
        handlers.onUpdateSettings((prev) => {
          const res = applySetDirective('', prev);
          handlers.onStatusMessage(res.message);
          return prev;
        });
        return true;
      }
      for (const arg of args) {
        handlers.onUpdateSettings((prev) => {
          const res = applySetDirective(arg, prev);
          handlers.onStatusMessage(res.message);
          if (res.language) {
            queueMicrotask(() => handlers.onChangeLanguage(res.language!));
          }
          return res.patch ? { ...prev, ...res.patch } : prev;
        });
      }
      return true;
    }
    default:
      handlers.onStatusMessage(`Not an editor command: :${trimmed}`);
      return false;
  }
}
