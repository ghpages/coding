import type { EditorSettings, Language, ThemeMode } from '../types';

function detectPreferredTheme(): ThemeMode {
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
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
    runtimeLabel: 'Local · JS Worker',
    locality: 'local',
    localityLabel: 'Local',
    privacySummary: 'Runs 100% locally in your browser Web Worker. Source code never leaves your device.',
  },
  typescript: {
    label: 'TypeScript',
    short: 'TS',
    filename: 'main.ts',
    runtimeLabel: 'Local · TS (Sucrase)',
    locality: 'local',
    localityLabel: 'Local',
    privacySummary: 'Transpiled and executed 100% locally in your browser Web Worker. Source code never leaves your device.',
  },
  python: {
    label: 'Python',
    short: 'PY',
    filename: 'main.py',
    runtimeLabel: 'Local · Pyodide Wasm',
    locality: 'local',
    localityLabel: 'Local Wasm',
    privacySummary: 'Runs locally in WebAssembly (Pyodide downloaded once from CDN). Source code never leaves your device.',
  },
  kotlin: {
    label: 'Kotlin',
    short: 'KT',
    filename: 'Main.kt',
    runtimeLabel: 'External · Kotlin API',
    locality: 'external',
    localityLabel: 'External API',
    privacySummary: 'Clicking Run sends your Kotlin code over HTTPS to JetBrains public compiler server (api.kotlinlang.org).',
  },
  dart: {
    label: 'Dart',
    short: 'DART',
    filename: 'main.dart',
    runtimeLabel: 'External · DartPad DDC',
    locality: 'external',
    localityLabel: 'External API',
    privacySummary: 'Clicking Run sends your Dart code over HTTPS to Google DartPad DDC (stable.api.dartpad.dev) to compile, then executes locally in a sandboxed iframe.',
  },
};

export const STARTER_CODE: Record<Language, string> = {
  javascript: `// coding-pages — Real-time Vim Pad + In-Browser Runtime
// Press Ctrl+Enter (or type :w in Vim) to run.

const greet = (name) => \`Hello, \${name}! Welcome to coding-pages.\`;

console.log(greet('developer'));

const nums = [1, 2, 3, 4, 5];
const squares = nums.map((n) => n * n);
console.log('Squares:', squares);

// Top-level await is supported inside the isolated worker:
await new Promise((r) => setTimeout(r, 80));
console.info('Async execution complete.');
`,
  typescript: `// coding-pages — TypeScript transpiled locally with Sucrase
// Press Ctrl+Enter (or type :w in Vim) to run.

interface Task {
  id: number;
  title: string;
  done: boolean;
}

const tasks: Task[] = [
  { id: 1, title: 'Enable Vim mode', done: true },
  { id: 2, title: 'Sync P2P with Yjs + WebRTC', done: true },
  { id: 3, title: 'Run TypeScript in Web Worker', done: true },
];

function summarize(items: Task[]): string {
  const completed = items.filter((t) => t.done).length;
  return \`Completed \${completed}/\${items.length} tasks\`;
}

console.log(summarize(tasks));
console.table(tasks);
`,
  python: `# coding-pages — Python powered by Pyodide (WebAssembly)
# Press Ctrl+Enter (or type :w in Vim) to run.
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
  kotlin: `// coding-pages — Kotlin via JetBrains Compiler Server API
// Press Ctrl+Enter (or type :w in Vim) to compile & run.

data class Task(val id: Int, val title: String, val done: Boolean)

fun main() {
    val tasks = listOf(
        Task(1, "Edit collaboratively in Vim mode", true),
        Task(2, "Compile Kotlin via public API", true),
        Task(3, "Inspect output in console", true),
    )

    val completed = tasks.count { it.done }
    println("Kotlin ready — completed \$completed/\${tasks.size} tasks")

    val squares = (1..5).map { it * it }
    println("Squares: \$squares")
}
`,
  dart: `// coding-pages — Dart compiled via DartPad DDC & run in sandboxed iframe
// Press Ctrl+Enter (or type :w in Vim) to compile & run.

class Task {
  const Task(this.id, this.title, {this.done = false});
  final int id;
  final String title;
  final bool done;
}

void main() {
  const tasks = [
    Task(1, 'Edit collaboratively in Vim mode', done: true),
    Task(2, 'Compile Dart 3 via DartPad DDC', done: true),
    Task(3, 'Execute in isolated browser sandbox', done: true),
  ];

  final completed = tasks.where((t) => t.done).length;
  print('Dart ready — completed \$completed/\${tasks.length} tasks');

  final squares = [for (var n = 1; n <= 5; n++) n * n];
  print('Squares: \$squares');
}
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
];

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

export function generateRoomId(): string {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${adj}-${noun}-${suffix}`;
}

export function generateUserName(): string {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  return `${adj[0].toUpperCase()}${adj.slice(1)}${noun[0].toUpperCase()}${noun.slice(1)}`;
}

export function pickPeerColor(seed?: string): string {
  if (!seed) {
    return PEER_COLORS[Math.floor(Math.random() * PEER_COLORS.length)];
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
        return { name: parsed.name, color: parsed.color };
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
    localStorage.setItem('coding-pages:user', JSON.stringify({ name, color }));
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
  return { ...DEFAULT_SETTINGS, theme: detectPreferredTheme() };
}

export function saveSettings(settings: EditorSettings): void {
  try {
    localStorage.setItem('coding-pages:settings', JSON.stringify(settings));
  } catch {
    // ignore
  }
}
