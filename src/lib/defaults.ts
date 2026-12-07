import { randomUint32 } from './crypto';
import type { EditorSettings, Language, ThemeMode } from '../types';

export const SUPPORTED_LANGUAGES: readonly Language[] = [
  'javascript',
  'typescript',
  'python',
  'kotlin',
  'dart',
  'swift',
  'markdown',
] as const;

const SUPPORTED_LANGUAGE_SET: ReadonlySet<string> = new Set(SUPPORTED_LANGUAGES);

export function isSupportedLanguage(value: unknown): value is Language {
  return typeof value === 'string' && SUPPORTED_LANGUAGE_SET.has(value);
}

function detectPreferredTheme(): ThemeMode {
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

function detectPreferredLineWrap(): boolean {
  if (typeof window !== 'undefined' && typeof window.innerWidth === 'number') {
    return window.innerWidth < 768;
  }
  return false;
}

export const DEFAULT_SETTINGS: EditorSettings = {
  vimEnabled: false,
  lineNumbers: true,
  relativeLineNumbers: false,
  lineWrap: false,
  tabSize: 2,
  theme: 'dark',
};

export type ExecutionLocality = 'local' | 'external';

export const LANGUAGE_META: Record<
  Language,
  {
    label: string;
    short: string;
    filename: string;
    runtimeLabel: string;
    locality: ExecutionLocality;
    localityLabel: string;
    privacySummary: string;
  }
> = {
  javascript: {
    label: 'JavaScript',
    short: 'JS',
    filename: 'main.js',
    runtimeLabel: 'Local · JS Sandbox',
    locality: 'local',
    localityLabel: 'Local',
    privacySummary:
      'Runs 100% locally in an isolated opaque-origin browser sandbox with network disabled. Source code never leaves your device.',
  },
  typescript: {
    label: 'TypeScript',
    short: 'TS',
    filename: 'main.ts',
    runtimeLabel: 'Local · TS (Sucrase)',
    locality: 'local',
    localityLabel: 'Local',
    privacySummary:
      'Transpiled locally with Sucrase and executed in an isolated opaque-origin browser sandbox. Source code never leaves your device.',
  },
  python: {
    label: 'Python',
    short: 'PY',
    filename: 'main.py',
    runtimeLabel: 'Local · Pyodide Wasm',
    locality: 'local',
    localityLabel: 'Local Wasm',
    privacySummary:
      'Runs locally in WebAssembly inside an isolated opaque-origin sandbox (Pyodide downloaded once from CDN). Source code never leaves your device.',
  },
  kotlin: {
    label: 'Kotlin',
    short: 'KT',
    filename: 'Main.kt',
    runtimeLabel: 'External · Kotlin API',
    locality: 'external',
    localityLabel: 'External API',
    privacySummary:
      'Clicking Run sends your Kotlin code over HTTPS to JetBrains public compiler server (api.kotlinlang.org).',
  },
  dart: {
    label: 'Dart',
    short: 'DART',
    filename: 'main.dart',
    runtimeLabel: 'External · Dart 3.9 API',
    locality: 'external',
    localityLabel: 'External API',
    privacySummary:
      'Clicking Run sends your Dart code over HTTPS to Compiler Explorer (godbolt.org, Dart 3.9.4) with automatic failover to Judge0 CE.',
  },
  swift: {
    label: 'Swift',
    short: 'SWIFT',
    filename: 'main.swift',
    runtimeLabel: 'External · Swift 6.4 API',
    locality: 'external',
    localityLabel: 'External API',
    privacySummary:
      'Clicking Run sends your Swift code over HTTPS to Compiler Explorer (godbolt.org, Swift 6.4.3) with automatic failover to Judge0 CE.',
  },
  markdown: {
    label: 'Markdown',
    short: 'MD',
    filename: 'README.md',
    runtimeLabel: 'Collaborative Doc · WYSIWYG',
    locality: 'local',
    localityLabel: 'WYSIWYG Doc',
    privacySummary:
      'Real-time E2EE collaborative Markdown pad (Medium-style WYSIWYG). Embedded GitHub Gists fetch public gist content via api.github.com.',
  },
};

export const STARTER_CODE: Record<Language, string> = {
  javascript: `// coding-pages — Real-time Collaborative Pad + In-Browser Sandbox
// Press Ctrl/Cmd+Enter (or type :w in Vim) to run.

const greet = (name) => \`Hello, \${name}! Welcome to coding-pages.\`;

console.log(greet('developer'));

const nums = [1, 2, 3, 4, 5];
const squares = nums.map((n) => n * n);
console.log('Squares:', squares);

// Top-level await is supported inside the isolated sandbox:
await new Promise((r) => setTimeout(r, 80));
console.info('Async execution complete.');
`,
  typescript: `// coding-pages — TypeScript transpiled locally with Sucrase
// Press Ctrl/Cmd+Enter (or type :w in Vim) to run.

interface Task {
  id: number;
  title: string;
  done: boolean;
}

const tasks: Task[] = [
  { id: 1, title: 'Sync live with Yjs + AES-256-GCM', done: true },
  { id: 2, title: 'Verify guests via Host Approval', done: true },
  { id: 3, title: 'Run TypeScript in isolated browser sandbox', done: true },
];

function summarize(items: Task[]): string {
  const completed = items.filter((t) => t.done).length;
  return \`Completed \${completed}/\${items.length} tasks\`;
}

console.log(summarize(tasks));
console.table(tasks);
`,
  python: `# coding-pages — Python powered by Pyodide (WebAssembly)
# Press Ctrl/Cmd+Enter (or type :w in Vim) to run.
# First run downloads Pyodide (~10MB) and caches it in your browser.

import sys
import math

print(f"Python {sys.version.split()[0]} running in WebAssembly")

def fibonacci(n: int) -> list[int]:
    seq = [0, 1]
    for _ in range(n - 2):
        seq.append(seq[-1] + seq[-2])
    return seq[:n]

print("Fibonacci(10):", fibonacci(10))
print("pi =", round(math.pi, 6))
`,
  kotlin: `// coding-pages — Kotlin via JetBrains Compiler Server API (External API)
// Press Ctrl/Cmd+Enter (or type :w in Vim) to compile & run.

data class Task(val id: Int, val title: String, val done: Boolean)

fun main() {
    val tasks = listOf(
        Task(1, "Edit collaboratively in real time", true),
        Task(2, "Compile Kotlin via public API", true),
        Task(3, "Share console output with peers", true),
    )

    val completed = tasks.count { it.done }
    println("Kotlin ready — completed \$completed/\${tasks.size} tasks")

    val squares = (1..5).map { it * it }
    println("Squares: \$squares")
}
`,
  dart: `// coding-pages — Dart 3 via Compiler Explorer API (godbolt.org)
// Press Ctrl/Cmd+Enter (or type :w in Vim) to compile & run.

class Task {
  const Task(this.id, this.title, {this.done = false});
  final int id;
  final String title;
  final bool done;
}

void main() {
  const tasks = [
    Task(1, 'Edit collaboratively in real time', done: true),
    Task(2, 'Compile Dart 3.9 via Compiler Explorer API', done: true),
    Task(3, 'Share console output with peers', done: true),
  ];

  final completed = tasks.where((t) => t.done).length;
  print('Dart ready — completed \$completed/\${tasks.length} tasks');

  final squares = [for (var n = 1; n <= 5; n++) n * n];
  print('Squares: \$squares');
}
`,
  swift: `// coding-pages — Swift 6 via Compiler Explorer API (godbolt.org)
// Press Ctrl/Cmd+Enter (or type :w in Vim) to compile & run.

struct Task {
    let id: Int
    let title: String
    let done: Bool
}

let tasks = [
    Task(id: 1, title: "Edit collaboratively in real time", done: true),
    Task(id: 2, title: "Compile Swift 6.4 via Compiler Explorer API", done: true),
    Task(id: 3, title: "Share console output with peers", done: true),
]

let completed = tasks.filter(\\.done).count
print("Swift ready — completed \\(completed)/\\(tasks.count) tasks")

let squares = (1...5).map { $0 * $0 }
print("Squares: \\(squares)")
`,
  markdown: `# Collaborative Markdown Pad

Write together in real time with **end-to-end encryption** — Medium-style, distraction-free.

> Select any text to format inline, or hover/click the **+** button on the left side to insert headings, checklists, code blocks, images, or live **GitHub Gists**.

## Quick Tips

- [x] Real-time Yjs CRDT co-editing & colored live cursors
- [x] Paste any \`https://gist.github.com/user/gist-id\` URL to embed a live GitHub Gist
- [ ] Click **Source** anytime to inspect or edit raw Markdown

\`\`\`ts
const note = 'Markdown co-editing works with AI, History & Draw Over Code!';
console.log(note);
\`\`\`
`,
};

const ADJECTIVES = [
  'swift',
  'lunar',
  'amber',
  'coral',
  'crisp',
  'vivid',
  'cobalt',
  'cedar',
  'prism',
  'pixel',
  'frost',
  'spark',
  'solar',
  'mint',
  'maple',
  'ivory',
];

const NOUNS = [
  'falcon',
  'otter',
  'panda',
  'fox',
  'lynx',
  'whale',
  'crane',
  'koala',
  'finch',
  'tiger',
  'moth',
  'wolf',
  'raven',
  'gecko',
  'bison',
  'robin',
];

// Crockford Base32 (lowercase, excludes visually ambiguous i/l/o/u — 5 bits per char)
const CROCKFORD_BASE32 = '0123456789abcdefghjkmnpqrstvwxyz';

function encodeCrockfordBase32(bytes: Uint8Array): string {
  let out = '';
  let buffer = 0;
  let bitsLeft = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bitsLeft += 8;
    while (bitsLeft >= 5) {
      bitsLeft -= 5;
      out += CROCKFORD_BASE32[(buffer >>> bitsLeft) & 0x1f];
    }
  }
  if (bitsLeft > 0) {
    out += CROCKFORD_BASE32[(buffer << (5 - bitsLeft)) & 0x1f];
  }
  return out;
}

// GitHub Primer data-viz & semantic peer colors (accessible on both light & dark)
export const PEER_COLORS = [
  '#2f81f7', // Primer blue
  '#3fb950', // Primer green
  '#a371f7', // Primer purple
  '#d29922', // Primer amber
  '#db61a2', // Primer pink
  '#f78166', // Primer coral
  '#39c5cf', // Primer teal
  '#f0883e', // Primer orange
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeHexColor(value: unknown, fallback = '#2f81f7'): string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value) ? value : fallback;
}

export function sanitizeDisplayName(value: unknown, fallback = 'Peer'): string {
  if (typeof value !== 'string') return fallback;
  // Strip control characters and clamp length
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24);
  return cleaned || fallback;
}

export function generateRoomId(): string {
  // Exact 128-bit CSPRNG with zero modulo bias:
  // - byte[0]: 4 bits adjective (16) + 4 bits noun (16) = 8 bits
  // - byte[1..15]: 120 bits -> 24 lowercase Crockford Base32 chars grouped as 4x6
  // Example: amber-panda-7k3m9p-2qx4v8-n6w2r5-t9h8c4
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const adj = ADJECTIVES[bytes[0] >>> 4];
  const noun = NOUNS[bytes[0] & 0x0f];
  const code = encodeCrockfordBase32(bytes.subarray(1));
  const grouped = `${code.slice(0, 6)}-${code.slice(6, 12)}-${code.slice(12, 18)}-${code.slice(18, 24)}`;
  return `${adj}-${noun}-${grouped}`;
}

export function generateUserName(): string {
  const adj = ADJECTIVES[randomUint32() % ADJECTIVES.length];
  const noun = NOUNS[randomUint32() % NOUNS.length];
  return `${adj[0].toUpperCase()}${adj.slice(1)}${noun[0].toUpperCase()}${noun.slice(1)}`;
}

export function pickPeerColor(seed?: string): string {
  if (!seed) {
    return PEER_COLORS[randomUint32() % PEER_COLORS.length];
  }
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PEER_COLORS[hash % PEER_COLORS.length];
}

export function loadOrCreateLocalUser(): { name: string; color: string } {
  try {
    const raw = localStorage.getItem('coding-pages:user');
    if (raw) {
      const parsed = JSON.parse(raw) as { name?: string; color?: string };
      if (parsed.name && parsed.color) {
        return {
          name: sanitizeDisplayName(parsed.name),
          color: sanitizeHexColor(parsed.color),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const name = generateUserName();
  const color = pickPeerColor(name);
  try {
    localStorage.setItem('coding-pages:user', JSON.stringify({ name, color }));
  } catch {
    // ignore
  }
  return { name, color };
}

export function saveLocalUserName(name: string, color: string): void {
  try {
    localStorage.setItem(
      'coding-pages:user',
      JSON.stringify({ name: sanitizeDisplayName(name), color: sanitizeHexColor(color) }),
    );
  } catch {
    // ignore
  }
}

export function loadSavedSettings(): EditorSettings {
  try {
    const raw = localStorage.getItem('coding-pages:settings');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<EditorSettings>;
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch {
    // ignore
  }
  return {
    ...DEFAULT_SETTINGS,
    theme: detectPreferredTheme(),
    lineWrap: detectPreferredLineWrap(),
  };
}

export function saveSettings(settings: EditorSettings): void {
  try {
    localStorage.setItem('coding-pages:settings', JSON.stringify(settings));
  } catch {
    // ignore
  }
}
