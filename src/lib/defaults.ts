import { randomUint32 } from './crypto';
import { detectInitialLocale, type AppLocale } from './i18n';
import type { EditorSettings, Language, ThemeMode } from '../types';

export const DEFAULT_LANGUAGE: Language = 'markdown';

export const SUPPORTED_LANGUAGES: readonly Language[] = [
  'markdown',
  'javascript',
  'typescript',
  'python',
  'go',
  'rust',
  'cpp',
  'kotlin',
  'dart',
  'flutter',
  'swift',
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
  flutter: {
    label: 'Flutter Web',
    short: 'FLUTTER',
    filename: 'main.dart',
    runtimeLabel: 'Web Preview · DartPad / Custom',
    locality: 'external',
    localityLabel: 'Web Preview',
    privacySummary:
      'Clicking Run renders your Flutter Web app live via DartPad embed (dartpad.dev) or your custom dart_services compile server.',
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
  go: {
    label: 'Go',
    short: 'GO',
    filename: 'main.go',
    runtimeLabel: 'Local · Yaegi Wasm',
    locality: 'local',
    localityLabel: 'Local Wasm',
    privacySummary:
      'Runs 100% locally in WebAssembly inside an isolated opaque-origin sandbox (Yaegi downloaded once from CDN). Source code never leaves your device.',
  },
  rust: {
    label: 'Rust',
    short: 'RS',
    filename: 'main.rs',
    runtimeLabel: 'External · Rust 1.99 API',
    locality: 'external',
    localityLabel: 'External API',
    privacySummary:
      'Clicking Run sends your Rust code over HTTPS to Compiler Explorer (godbolt.org, rustc 1.99) with automatic failover to Judge0 CE.',
  },
  cpp: {
    label: 'C++',
    short: 'C++',
    filename: 'main.cpp',
    runtimeLabel: 'External · C++23 API',
    locality: 'external',
    localityLabel: 'External API',
    privacySummary:
      'Clicking Run sends your C++ code over HTTPS to Compiler Explorer (godbolt.org, GCC 15.3 -std=c++23) with automatic failover to Judge0 CE.',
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
  flutter: `// coding-pages — Flutter Web Live Preview (DartPad Embed / Custom dart_services)
// Press Ctrl/Cmd+Enter (or click Run) to render your Flutter Web app live.

import 'package:flutter/material.dart';

void main() => runApp(const CodingPagesFlutterApp());

class CodingPagesFlutterApp extends StatelessWidget {
  const CodingPagesFlutterApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF0969DA),
          brightness: Brightness.dark,
        ),
        useMaterial3: true,
      ),
      home: const CounterHomePage(),
    );
  }
}

class CounterHomePage extends StatefulWidget {
  const CounterHomePage({super.key});

  @override
  State<CounterHomePage> createState() => _CounterHomePageState();
}

class _CounterHomePageState extends State<CounterHomePage> {
  int _count = 0;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Flutter Web Live Preview')),
      body: Center(
        child: Card(
          margin: const EdgeInsets.all(24),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Collaborative Flutter Counter',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 12),
                Text(
                  '\$_count',
                  style: Theme.of(context).textTheme.displayMedium?.copyWith(
                    color: scheme.primary,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: 16),
                Wrap(
                  spacing: 12,
                  children: [
                    FilledButton.icon(
                      onPressed: () => setState(() => _count++),
                      icon: const Icon(Icons.add),
                      label: const Text('Increment'),
                    ),
                    OutlinedButton(
                      onPressed: () => setState(() => _count = 0),
                      child: const Text('Reset'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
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
  go: `// coding-pages — Go (Yaegi WebAssembly) — 100% Local In-Browser Sandbox
// Press Ctrl/Cmd+Enter (or type :w in Vim) to run locally.

package main

import "fmt"

type Task struct {
	ID    int
	Title string
	Done  bool
}

func main() {
	tasks := []Task{
		{ID: 1, Title: "Edit collaboratively in real time", Done: true},
		{ID: 2, Title: "Run Go locally in Yaegi WebAssembly", Done: true},
		{ID: 3, Title: "Share console output with peers", Done: true},
	}

	completed := 0
	for _, t := range tasks {
		if t.Done {
			completed++
		}
	}
	fmt.Printf("Go Wasm ready — completed %d/%d tasks\\n", completed, len(tasks))

	ch := make(chan []int, 1)
	go func() {
		squares := make([]int, 5)
		for i := range squares {
			n := i + 1
			squares[i] = n * n
		}
		ch <- squares
	}()
	fmt.Println("Squares (from goroutine):", <-ch)
}
`,
  rust: `// coding-pages — Rust via Compiler Explorer API (godbolt.org)
// Press Ctrl/Cmd+Enter (or type :w in Vim) to compile & run.

struct Task {
    id: u32,
    title: &'static str,
    done: bool,
}

fn main() {
    let tasks = [
        Task { id: 1, title: "Edit collaboratively in real time", done: true },
        Task { id: 2, title: "Compile Rust via Compiler Explorer API", done: true },
        Task { id: 3, title: "Share console output with peers", done: true },
    ];

    let completed = tasks.iter().filter(|t| t.done).count();
    println!("Rust ready — completed {}/{} tasks", completed, tasks.len());

    let squares: Vec<u32> = (1..=5).map(|n| n * n).collect();
    println!("Squares: {:?}", squares);
}
`,
  cpp: `// coding-pages — C++23 (GCC 15.3) via Compiler Explorer API (godbolt.org)
// Press Ctrl/Cmd+Enter (or type :w in Vim) to compile & run.

#include <iostream>
#include <string>
#include <vector>

struct Task {
    int id;
    std::string title;
    bool done;
};

int main() {
    std::vector<Task> tasks = {
        {1, "Edit collaboratively in real time", true},
        {2, "Compile C++23 via Compiler Explorer API", true},
        {3, "Share console output with peers", true},
    };

    int completed = 0;
    for (const auto& t : tasks) {
        if (t.done) ++completed;
    }
    std::cout << "C++23 ready — completed " << completed << "/" << tasks.size() << " tasks\\n";

    std::cout << "Squares:";
    for (int n = 1; n <= 5; ++n) {
        std::cout << " " << (n * n);
    }
    std::cout << "\\n";
    return 0;
}
`,
  markdown: `# Shared Notes

Welcome! Everything here syncs in real time with **end-to-end encryption** — no backend database, no sign-up required.

## Agenda

- [x] Share this room link to collaborate live
- [ ] Hover any paragraph to add an inline comment on the right
- [ ] Click **+** on the left to insert checklists, code blocks, images, or GitHub Gists

## Code Example

\`\`\`ts
export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
\`\`\`

## Quick Tips

> Hover any heading to fold its section or copy a direct \`#anchor\` link. Drag the left outline minimap to scrub quickly through long documents.
`,
};

export const STARTER_MARKDOWN_BY_LOCALE: Record<AppLocale, string> = {
  en: STARTER_CODE.markdown,
  'zh-TW': `# 協作筆記

歡迎使用！這裡的內容會透過**端對端加密**即時同步，無需登入，也不經由後端資料庫儲存。

## 今日重點

- [x] 分享此房間連結即可開始多人即時協作
- [ ] 將游標移到段落上點選右側評論鈕，或選取文字新增行內評論
- [ ] 點選左側 **+** 插入待辦清單、程式碼區塊、圖片或 GitHub Gist

## 程式碼範例

\`\`\`ts
export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
\`\`\`

## 小技巧

> 將游標移到任意標題上即可摺疊章節或複製 \`#錨點\` 連結；長按拖曳左側大綱縮圖即可快速捲動文件。
`,
  ja: `# 共有ノート

ようこそ！ここに入力した内容は**エンドツーエンド暗号化**でリアルタイム同期されます（ログイン不要・サーバー保存なし）。

## アジェンダ

- [x] ルームリンクを共有してリアルタイム共同編集を開始
- [ ] 段落にホバーして右側のボタンからコメント、またはテキスト選択で範囲コメントを追加
- [ ] 左側の **+** からチェックリスト・コードブロック・画像・GitHub Gist を挿入

## コード例

\`\`\`ts
export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
\`\`\`

## ヒント

> 見出しにホバーするとセクションの折りたたみや \`#アンカー\` リンクのコピーができます。左のアウトラインミニマップを長押しドラッグすると素早くスクロールできます。
`,
  ko: `# 협업 노트

환영합니다! 여기에 작성한 내용은 **종단간 암호화**로 실시간 동기화되며, 별도 로그인이나 백엔드 데이터베이스 저장이 필요 없습니다.

## 오늘의 안건

- [x] 이 방 링크를 공유해 실시간 공동 편집 시작하기
- [ ] 문단에 마우스를 올려 오른쪽 댓글 버튼을 누르거나 텍스트를 선택해 인라인 댓글 남기기
- [ ] 왼쪽 **+** 버튼을 눌러 체크리스트, 코드 블록, 이미지 또는 GitHub Gist 삽입하기

## 코드 예제

\`\`\`ts
export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
\`\`\`

## 빠른 팁

> 제목에 마우스를 올리면 섹션을 접거나 \`#앵커\` 링크를 복사할 수 있습니다. 왼쪽 개요 미니맵을 길게 눌러 드래그하면 긴 문서를 빠르게 스크롤할 수 있습니다.
`,
  es: `# Notas compartidas

¡Bienvenido! Todo lo que escribas aquí se sincroniza en tiempo real con **cifrado de extremo a extremo**, sin registro ni base de datos en servidor.

## Agenda

- [x] Comparte el enlace de esta sala para colaborar en tiempo real
- [ ] Pasa el cursor sobre cualquier párrafo para añadir un comentario a la derecha
- [ ] Haz clic en **+** a la izquierda para insertar listas de tareas, bloques de código, imágenes o GitHub Gists

## Ejemplo de código

\`\`\`ts
export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
\`\`\`

## Consejos rápidos

> Pasa el cursor sobre cualquier encabezado para contraer su sección o copiar un enlace \`#ancla\`. Mantén pulsado y arrastra el minimapa izquierdo para desplazarte rápido por documentos largos.
`,
};

const ALL_STARTER_TRIMMED: ReadonlySet<string> = new Set([
  ...Object.values(STARTER_CODE).map((s) => s.trim()),
  ...Object.values(STARTER_MARKDOWN_BY_LOCALE).map((s) => s.trim()),
]);

export function getStarterCode(language: Language, locale?: AppLocale): string {
  if (language === 'markdown') {
    const resolved = locale ?? detectInitialLocale();
    return STARTER_MARKDOWN_BY_LOCALE[resolved] ?? STARTER_CODE.markdown;
  }
  return STARTER_CODE[language];
}

export function isStarterCode(code: string): boolean {
  return ALL_STARTER_TRIMMED.has(code.trim());
}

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

// Google Meet-style lowercase letter alphabet (26^10 ≈ 1.41×10^14 combinations, xxx-xxxx-xxx)
const ROOM_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz';
const ROOM_ID_REJECTION_LIMIT = 234; // largest multiple of 26 below 256 (9 * 26) for zero modulo bias

function randomRoomLetters(count: number): string {
  let out = '';
  const buf = new Uint8Array(count * 2);
  while (out.length < count) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && out.length < count; i++) {
      if (buf[i] < ROOM_ID_REJECTION_LIMIT) {
        out += ROOM_ID_ALPHABET[buf[i] % 26];
      }
    }
  }
  return out;
}

// GitHub Primer data-viz & semantic peer colors (well-separated hues, accessible on light & dark)
export const PEER_COLORS = [
  '#2f81f7', // Blue
  '#3fb950', // Green
  '#a371f7', // Purple
  '#d29922', // Amber
  '#db61a2', // Pink
  '#39c5cf', // Teal
  '#f0883e', // Orange
  '#f85149', // Crimson
  '#84cc16', // Lime
  '#6366f1', // Indigo
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeHexColor(value: unknown, fallback = '#2f81f7'): string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value) ? value : fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = sanitizeHexColor(hex);
  return [
    Number.parseInt(clean.slice(1, 3), 16),
    Number.parseInt(clean.slice(3, 5), 16),
    Number.parseInt(clean.slice(5, 7), 16),
  ];
}

/**
 * Computes perceptual color distance using the weighted redmean RGB metric (0 = identical, ~765 = max).
 */
export function perceptualColorDistance(hexA: string, hexB: string): number {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const rMean = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db,
  );
}

/** Threshold below which two peer colors look too visually similar in a collaborative room. */
export const MIN_DISTINCT_PEER_COLOR_DISTANCE = 135;

export function arePeerColorsTooClose(hexA: string, hexB: string): boolean {
  return perceptualColorDistance(hexA, hexB) < MIN_DISTINCT_PEER_COLOR_DISTANCE;
}

/**
 * Picks a peer color from `PEER_COLORS` that maximizes the minimum perceptual distance
 * from all `usedColors` already present in the room.
 */
export function pickDistinctPeerColor(
  usedColors: ReadonlyArray<string>,
  seed?: string,
): string {
  const normalizedUsed = usedColors
    .filter((c) => typeof c === 'string' && HEX_COLOR_RE.test(c))
    .map((c) => c.toLowerCase());
  if (normalizedUsed.length === 0) {
    return pickPeerColor(seed);
  }

  const scored = PEER_COLORS.map((candidate) => {
    let minDist = Infinity;
    for (const used of normalizedUsed) {
      const dist = perceptualColorDistance(candidate, used);
      if (dist < minDist) minDist = dist;
    }
    return { candidate, minDist };
  });

  const bestDist = Math.max(...scored.map((s) => s.minDist));
  const topCandidates = scored
    .filter((s) => bestDist - s.minDist <= 12)
    .map((s) => s.candidate);

  if (topCandidates.length === 1) {
    return topCandidates[0];
  }
  if (!seed) {
    return topCandidates[randomUint32() % topCandidates.length];
  }
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return topCandidates[hash % topCandidates.length];
}

const USER_COLOR_CUSTOM_STORAGE_KEY = 'coding-pages:user-color-custom';

export function hasCustomUserColor(): boolean {
  try {
    return (
      typeof localStorage !== 'undefined' &&
      localStorage.getItem(USER_COLOR_CUSTOM_STORAGE_KEY) === '1'
    );
  } catch {
    return false;
  }
}

export function markUserColorCustomized(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(USER_COLOR_CUSTOM_STORAGE_KEY, '1');
    }
  } catch {
    // ignore storage errors
  }
}

export function sanitizeDisplayName(value: unknown, fallback = 'Peer'): string {
  if (typeof value !== 'string') return fallback;
  // Strip control characters and clamp length
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24);
  return cleaned || fallback;
}

export function generateRoomId(): string {
  // Google Meet-style 10-letter code grouped as xxx-xxxx-xxx (12 chars total)
  // Unbiased CSPRNG over 26^10 (~141 trillion combinations); E2EE uses a separate 256-bit roomKey.
  const letters = randomRoomLetters(10);
  return `${letters.slice(0, 3)}-${letters.slice(3, 7)}-${letters.slice(7, 10)}`;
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
