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

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export function parseKotlinResponse(data: KotlinApiResponse): ParsedKotlinOutput {
  const entries: Array<{ level: ConsoleLevel; text: string }> = [];
  let hasError = false;

  // 1. Compiler diagnostics (errors / warnings)
  if (data.errors) {
    for (const [file, list] of Object.entries(data.errors)) {
      for (const diag of list) {
        const line = diag.interval?.start ? diag.interval.start.line + 1 : null;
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
      .map((f) => `    at ${f.className}.${f.methodName}(${f.fileName}:${f.lineNumber})`);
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

  const response = await fetch(KOTLIN_COMPILER_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      args: '',
      files: [{ name: 'File.kt', text: code }],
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
  const parsed = parseKotlinResponse(data);
  return {
    ...parsed,
    durationMs: Math.round(performance.now() - start),
  };
}
