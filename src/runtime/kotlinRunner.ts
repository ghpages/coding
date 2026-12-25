import type { ConsoleLevel } from '@/types';

const KOTLIN_COMPILER_API = 'https://api.kotlinlang.org/api/compiler/run';

export interface KotlinCompilerDiagnostic {
  interval?: {
    start?: { line: number; ch: number };
    end?: { line: number; ch: number };
  };
  message: string;
  severity: 'ERROR' | 'WARNING' | 'INFO' | string;
}

export interface KotlinStackFrame {
  className: string;
  methodName: string;
  fileName: string | null;
  lineNumber: number;
}

export interface KotlinExceptionInfo {
  fullName: string;
  message: string | null;
  stackTrace?: KotlinStackFrame[];
}

export interface KotlinApiResponse {
  errors?: Record<string, KotlinCompilerDiagnostic[]>;
  exception?: KotlinExceptionInfo | null;
  text?: string;
}

export interface ParsedKotlinOutput {
  entries: Array<{ level: ConsoleLevel; text: string }>;
  ok: boolean;
}

export interface PreparedKotlinSource {
  code: string;
  wrapped: boolean;
  remapLine: (line: number) => number;
}

/**
 * Replaces Kotlin comments (`//`, nested `/* ... *\/`) and string/char literals
 * (`"""..."""`, `"..."`, `'...'`) with spaces while preserving `\n` line breaks.
 */
function stripKotlinCommentsAndStrings(source: string): string {
  let out = '';
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    // Single-line comment
    if (ch === '/' && next === '/') {
      out += '  ';
      i += 2;
      while (i < len && source[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    // Nested block comment
    if (ch === '/' && next === '*') {
      let depth = 1;
      out += '  ';
      i += 2;
      while (i < len && depth > 0) {
        if (source[i] === '/' && source[i + 1] === '*') {
          depth++;
          out += '  ';
          i += 2;
        } else if (source[i] === '*' && source[i + 1] === '/') {
          depth--;
          out += '  ';
          i += 2;
        } else {
          out += source[i] === '\n' ? '\n' : ' ';
          i++;
        }
      }
      continue;
    }

    // Triple-quoted raw string
    if (ch === '"' && next === '"' && source[i + 2] === '"') {
      out += '   ';
      i += 3;
      while (i < len) {
        if (source[i] === '"' && source[i + 1] === '"' && source[i + 2] === '"') {
          out += '   ';
          i += 3;
          while (i < len && source[i] === '"') {
            out += ' ';
            i++;
          }
          break;
        }
        out += source[i] === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }

    // Regular string or char literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ' ';
      i++;
      while (i < len) {
        if (source[i] === '\\' && i + 1 < len) {
          out += source[i + 1] === '\n' ? ' \n' : '  ';
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          out += ' ';
          i++;
          break;
        }
        out += source[i] === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function hasTopLevelMain(stripped: string): boolean {
  let depth = 0;
  let topLevel = '';
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === '{') {
      depth++;
      topLevel += ' ';
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      topLevel += ' ';
    } else {
      topLevel += depth === 0 ? ch : ch === '\n' ? '\n' : ' ';
    }
  }
  return /(?:^|[\s;])fun\s+main\s*\(/.test(topLevel);
}

/**
 * Prepares Kotlin code for JetBrains Compiler Server API (`File.kt`).
 *
 * Full files that already define a top-level `fun main(...)` are sent as-is.
 * Expression/statement snippets without `fun main` (e.g. `listOf(1, 2, 3)`) are
 * wrapped inside `fun main() { val __res: Any? = run { ... }; if (__res !== Unit) println(__res) }`
 * while keeping leading `@file:` / `package` / `import` directives at top level
 * and remapping compiler/runtime line numbers back to the user's original lines.
 */
export function prepareKotlinSource(code: string): PreparedKotlinSource {
  const normalized = code.replace(/\r\n/g, '\n');
  const stripped = stripKotlinCommentsAndStrings(normalized);

  if (hasTopLevelMain(stripped)) {
    return {
      code,
      wrapped: false,
      remapLine: (line) => line,
    };
  }

  const rawLines = normalized.split('\n');
  const strippedLines = stripped.split('\n');

  let headerLineCount = 0;
  for (let i = 0; i < strippedLines.length; i++) {
    const trimmed = strippedLines[i].trim();
    if (trimmed.length === 0) continue;
    if (/^(@file:|package\s|import\s)/.test(trimmed)) {
      headerLineCount = i + 1;
      continue;
    }
    break;
  }

  const headerLines = rawLines.slice(0, headerLineCount);
  const bodyLines = rawLines.slice(headerLineCount);
  const totalUserLines = Math.max(1, rawLines.length);

  const wrappedCode = [
    ...headerLines,
    'fun main() { val __res: Any? = run {',
    ...bodyLines,
    '}; if (__res !== Unit) println(__res) }',
  ].join('\n');

  return {
    code: wrappedCode,
    wrapped: true,
    remapLine: (line: number) => {
      if (line <= headerLineCount) return line;
      return Math.min(Math.max(1, line - 1), totalUserLines);
    },
  };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export function parseKotlinResponse(
  data: KotlinApiResponse,
  remapLine: (line: number) => number = (line) => line,
): ParsedKotlinOutput {
  const entries: Array<{ level: ConsoleLevel; text: string }> = [];
  let hasError = false;

  // 1. Compiler diagnostics (errors / warnings)
  if (data.errors) {
    for (const [file, list] of Object.entries(data.errors)) {
      for (const diag of list) {
        const rawLine = diag.interval?.start ? diag.interval.start.line + 1 : null;
        const line = rawLine !== null ? remapLine(rawLine) : null;
        const col = diag.interval?.start ? diag.interval.start.ch + 1 : null;
        const loc = line !== null && col !== null ? `${file}:${line}:${col}` : file;
        const severity = (diag.severity || 'ERROR').toUpperCase();
        if (severity === 'ERROR') {
          hasError = true;
          entries.push({ level: 'error', text: `${loc} — ${diag.message}` });
        } else if (severity === 'WARNING') {
          entries.push({ level: 'warn', text: `${loc} — ${diag.message}` });
        } else {
          entries.push({ level: 'info', text: `${loc} — ${diag.message}` });
        }
      }
    }
  }

  // 2. Output / error streams wrapped in <outStream> / <errStream>
  const rawText = data.text ?? '';
  if (rawText) {
    const streamRegex = /<(outStream|errStream)>([\s\S]*?)<\/\1>/g;
    let matched = false;
    let match: RegExpExecArray | null;
    while ((match = streamRegex.exec(rawText)) !== null) {
      matched = true;
      const tag = match[1];
      const body = decodeHtmlEntities(match[2]).replace(/\n$/, '');
      if (body.length > 0) {
        entries.push({
          level: tag === 'errStream' ? 'error' : 'log',
          text: body,
        });
      }
    }
    if (!matched) {
      const cleaned = decodeHtmlEntities(rawText).trimEnd();
      if (cleaned.length > 0) {
        entries.push({ level: 'log', text: cleaned });
      }
    }
  }

  // 3. Uncaught JVM runtime exception
  if (data.exception) {
    hasError = true;
    const ex = data.exception;
    const header = ex.message ? `${ex.fullName}: ${ex.message}` : ex.fullName;
    const frames = (ex.stackTrace ?? [])
      .filter((f) => f.fileName === 'File.kt' && f.lineNumber > 0)
      .map(
        (f) => `    at ${f.className}.${f.methodName}(${f.fileName}:${remapLine(f.lineNumber)})`,
      );
    entries.push({
      level: 'error',
      text: frames.length > 0 ? `${header}\n${frames.join('\n')}` : header,
    });
  }

  return { entries, ok: !hasError };
}

export async function runKotlinCode(
  code: string,
  signal: AbortSignal,
): Promise<ParsedKotlinOutput & { durationMs: number }> {
  const start = performance.now();
  const prepared = prepareKotlinSource(code);

  const response = await fetch(KOTLIN_COMPILER_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      args: '',
      files: [{ name: 'File.kt', text: prepared.code }],
    }),
    signal,
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(
      `Kotlin compiler API returned HTTP ${response.status}${body ? `: ${body.slice(0, 200)}` : ''}`,
    );
  }

  const data = (await response.json()) as KotlinApiResponse;
  const parsed = parseKotlinResponse(data, prepared.remapLine);
  return {
    ...parsed,
    durationMs: Math.round(performance.now() - start),
  };
}
