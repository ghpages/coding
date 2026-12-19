import { createLowlight } from 'lowlight';
import type { LanguageFn } from 'highlight.js';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import css from 'highlight.js/lib/languages/css';
import dart from 'highlight.js/lib/languages/dart';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import makefile from 'highlight.js/lib/languages/makefile';
import markdown from 'highlight.js/lib/languages/markdown';
import plaintext from 'highlight.js/lib/languages/plaintext';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

// Keep the initial MarkdownEditor bundle lean by shipping the most common grammars upfront
// and dynamically loading rarer highlight.js grammars only when a document actually uses them.
export const markdownLowlight = createLowlight({
  bash,
  c,
  cpp,
  css,
  dart,
  diff,
  dockerfile,
  go,
  java,
  javascript,
  json,
  kotlin,
  makefile,
  markdown,
  plaintext,
  python,
  rust,
  sql,
  swift,
  typescript,
  xml,
  yaml,
});

const LAZY_HIGHLIGHT_LOADERS: Record<string, () => Promise<{ default: LanguageFn }>> = {
  csharp: () => import('highlight.js/lib/languages/csharp'),
  scss: () => import('highlight.js/lib/languages/scss'),
  less: () => import('highlight.js/lib/languages/less'),
  graphql: () => import('highlight.js/lib/languages/graphql'),
  protobuf: () => import('highlight.js/lib/languages/protobuf'),
  gradle: () => import('highlight.js/lib/languages/gradle'),
  groovy: () => import('highlight.js/lib/languages/groovy'),
  scala: () => import('highlight.js/lib/languages/scala'),
  ruby: () => import('highlight.js/lib/languages/ruby'),
  php: () => import('highlight.js/lib/languages/php'),
  lua: () => import('highlight.js/lib/languages/lua'),
  r: () => import('highlight.js/lib/languages/r'),
  powershell: () => import('highlight.js/lib/languages/powershell'),
  nginx: () => import('highlight.js/lib/languages/nginx'),
  ini: () => import('highlight.js/lib/languages/ini'),
  elixir: () => import('highlight.js/lib/languages/elixir'),
  haskell: () => import('highlight.js/lib/languages/haskell'),
  clojure: () => import('highlight.js/lib/languages/clojure'),
  objectivec: () => import('highlight.js/lib/languages/objectivec'),
  perl: () => import('highlight.js/lib/languages/perl'),
  cmake: () => import('highlight.js/lib/languages/cmake'),
  wasm: () => import('highlight.js/lib/languages/wasm'),
};

const pendingGrammarLoads = new Map<string, Promise<boolean>>();

/**
 * Dynamically registers a secondary highlight.js grammar on demand.
 * Returns `true` if the grammar was newly registered.
 */
export function ensureHighlightLanguage(language?: string | null): Promise<boolean> {
  if (!language) return Promise.resolve(false);
  const canonical = ALIAS_TO_CANONICAL[language.trim().toLowerCase()] ?? language.trim().toLowerCase();
  if (markdownLowlight.registered(canonical)) return Promise.resolve(false);
  const loader = LAZY_HIGHLIGHT_LOADERS[canonical];
  if (!loader) return Promise.resolve(false);
  const existing = pendingGrammarLoads.get(canonical);
  if (existing) return existing;
  const p = loader()
    .then((mod) => {
      if (!markdownLowlight.registered(canonical)) {
        markdownLowlight.register(canonical, mod.default);
        return true;
      }
      return false;
    })
    .catch(() => false)
    .finally(() => {
      pendingGrammarLoads.delete(canonical);
    });
  pendingGrammarLoads.set(canonical, p);
  return p;
}

// Register popular short fence aliases (e.g. ```kt, ```ts, ```py, ```rs, ```sh, ```yml)
markdownLowlight.registerAlias({
  dart: ['flutter'],
  kotlin: ['kt', 'kts'],
  javascript: ['js', 'jsx', 'mjs', 'cjs'],
  typescript: ['ts', 'tsx', 'mts', 'cts'],
  python: ['py', 'py3'],
  bash: ['sh', 'zsh', 'shellscript'],
  rust: ['rs'],
  go: ['golang'],
  cpp: ['c++', 'cc', 'cxx', 'hpp', 'hh'],
  c: ['h'],
  yaml: ['yml'],
  xml: ['html', 'htm', 'svg', 'xhtml', 'plist'],
  markdown: ['md', 'mdx'],
  dockerfile: ['docker'],
  plaintext: ['text', 'txt', 'plain'],
});

export interface CodeBlockLangOption {
  value: string;
  label: string;
}

export const CODE_BLOCK_LANGUAGES: CodeBlockLangOption[] = [
  { value: 'plaintext', label: 'Plain Text' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'dart', label: 'Dart' },
  { value: 'flutter', label: 'Flutter' },
  { value: 'java', label: 'Java' },
  { value: 'go', label: 'Go' },
  { value: 'rust', label: 'Rust' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'csharp', label: 'C#' },
  { value: 'swift', label: 'Swift' },
  { value: 'bash', label: 'Bash / Shell' },
  { value: 'sql', label: 'SQL' },
  { value: 'json', label: 'JSON' },
  { value: 'yaml', label: 'YAML' },
  { value: 'xml', label: 'HTML / XML' },
  { value: 'css', label: 'CSS' },
  { value: 'scss', label: 'SCSS' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'mermaid', label: 'Mermaid' },
  { value: 'diff', label: 'Diff' },
  { value: 'dockerfile', label: 'Dockerfile' },
  { value: 'graphql', label: 'GraphQL' },
  { value: 'protobuf', label: 'Protobuf' },
  { value: 'gradle', label: 'Gradle' },
  { value: 'groovy', label: 'Groovy' },
  { value: 'scala', label: 'Scala' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'php', label: 'PHP' },
  { value: 'lua', label: 'Lua' },
  { value: 'r', label: 'R' },
  { value: 'powershell', label: 'PowerShell' },
  { value: 'nginx', label: 'Nginx' },
  { value: 'makefile', label: 'Makefile' },
  { value: 'ini', label: 'INI / TOML' },
  { value: 'elixir', label: 'Elixir' },
  { value: 'haskell', label: 'Haskell' },
  { value: 'clojure', label: 'Clojure' },
  { value: 'wasm', label: 'WebAssembly' },
];

const ALIAS_TO_CANONICAL: Record<string, string> = {
  kt: 'kotlin',
  kts: 'kotlin',
  kotlin: 'kotlin',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  javascript: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  typescript: 'typescript',
  py: 'python',
  py3: 'python',
  python: 'python',
  dart: 'dart',
  flutter: 'dart',
  java: 'java',
  go: 'go',
  golang: 'go',
  rs: 'rust',
  rust: 'rust',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  'c#': 'csharp',
  csharp: 'csharp',
  swift: 'swift',
  sh: 'bash',
  zsh: 'bash',
  bash: 'bash',
  shell: 'bash',
  shellscript: 'bash',
  sql: 'sql',
  json: 'json',
  jsonc: 'json',
  yml: 'yaml',
  yaml: 'yaml',
  html: 'xml',
  htm: 'xml',
  xml: 'xml',
  svg: 'xml',
  css: 'css',
  scss: 'scss',
  less: 'less',
  md: 'markdown',
  mdx: 'markdown',
  markdown: 'markdown',
  mmd: 'mermaid',
  mermaid: 'mermaid',
  diff: 'diff',
  patch: 'diff',
  docker: 'dockerfile',
  dockerfile: 'dockerfile',
  gql: 'graphql',
  graphql: 'graphql',
  proto: 'protobuf',
  protobuf: 'protobuf',
  gradle: 'gradle',
  groovy: 'groovy',
  scala: 'scala',
  rb: 'ruby',
  ruby: 'ruby',
  php: 'php',
  lua: 'lua',
  r: 'r',
  ps: 'powershell',
  ps1: 'powershell',
  pwsh: 'powershell',
  powershell: 'powershell',
  nginx: 'nginx',
  mk: 'makefile',
  makefile: 'makefile',
  ini: 'ini',
  toml: 'ini',
  conf: 'ini',
  cfg: 'ini',
  env: 'ini',
  properties: 'ini',
  ex: 'elixir',
  exs: 'elixir',
  elixir: 'elixir',
  hs: 'haskell',
  haskell: 'haskell',
  clj: 'clojure',
  cljs: 'clojure',
  clojure: 'clojure',
  objc: 'objectivec',
  'objective-c': 'objectivec',
  objectivec: 'objectivec',
  mm: 'objectivec',
  pl: 'perl',
  perl: 'perl',
  cmake: 'cmake',
  wasm: 'wasm',
  wat: 'wasm',
  text: 'plaintext',
  txt: 'plaintext',
  plain: 'plaintext',
  plaintext: 'plaintext',
};

/**
 * Resolves a language tag (e.g. `kt`, `Kotlin`, `C++`, `tsx`) or filename
 * (e.g. `Main.kt`, `Dockerfile`, `Makefile`, `app.dart`) to a registered lowlight language.
 */
export function resolveHighlightLanguage(
  language?: string | null,
  filename?: string | null,
): string | null {
  const tryToken = (raw: string | null | undefined): string | null => {
    if (!raw) return null;
    const cleaned = raw.trim().toLowerCase();
    if (!cleaned) return null;
    const mapped = ALIAS_TO_CANONICAL[cleaned] ?? cleaned;
    if (mapped === 'mermaid') return 'mermaid';
    return markdownLowlight.registered(mapped) || mapped in LAZY_HIGHLIGHT_LOADERS ? mapped : null;
  };

  const fromLang = tryToken(language);
  if (fromLang) return fromLang;

  if (filename) {
    const base = filename.trim().split('/').pop() ?? '';
    const lowerBase = base.toLowerCase();
    if (lowerBase === 'dockerfile' || lowerBase.startsWith('dockerfile.')) return 'dockerfile';
    if (lowerBase === 'makefile' || lowerBase === 'gnumakefile') return 'makefile';
    if (lowerBase === 'cmakelists.txt') return 'cmake';
    if (lowerBase.endsWith('.gradle.kts')) return 'kotlin';
    if (lowerBase.endsWith('.gradle')) return 'gradle';

    const dotIdx = lowerBase.lastIndexOf('.');
    if (dotIdx > 0 && dotIdx < lowerBase.length - 1) {
      const ext = lowerBase.slice(dotIdx + 1);
      const fromExt = tryToken(ext);
      if (fromExt) return fromExt;
    }
  }

  return null;
}

export type RunnableCodeLanguage =
  | 'javascript'
  | 'typescript'
  | 'python'
  | 'go'
  | 'rust'
  | 'cpp'
  | 'kotlin'
  | 'dart'
  | 'flutter'
  | 'swift';

const RUNNABLE_CODE_LANGUAGE_SET: ReadonlySet<string> = new Set<RunnableCodeLanguage>([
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
]);

/**
 * Resolves a Markdown fenced code block language tag (e.g. `js`, `ts`, `py`, `go`, `rust`, `cpp`,
 * `kt`, `dart`, `flutter`, `swift`) to a runnable language supported by RuntimeRunner / FlutterPreview,
 * or `null` if the block is not directly runnable.
 * Excludes React JSX/TSX snippets and C++ header-only tags (`hpp`, `hh`).
 */
export function resolveRunnableCodeBlockLanguage(
  language?: string | null,
): RunnableCodeLanguage | null {
  if (!language) return null;
  const cleaned = language.trim().toLowerCase();
  if (!cleaned || cleaned === 'jsx' || cleaned === 'tsx' || cleaned === 'hpp' || cleaned === 'hh') {
    return null;
  }
  if (cleaned === 'flutter') {
    return 'flutter';
  }
  const canonical = resolveHighlightLanguage(cleaned);
  if (canonical && RUNNABLE_CODE_LANGUAGE_SET.has(canonical)) {
    return canonical as RunnableCodeLanguage;
  }
  return null;
}

export interface HastTextNode {
  type: 'text';
  value: string;
}

export interface HastElementNode {
  type: 'element';
  tagName: string;
  properties?: { className?: string[] };
  children: HastChildNode[];
}

export type HastChildNode = HastTextNode | HastElementNode;

export interface HighlightResult {
  language: string | null;
  children: HastChildNode[];
}

const MAX_HIGHLIGHT_CHARS = 120_000;

/**
 * Highlights source code into a safe HAST token tree (no HTML string injection).
 */
export function highlightCodeTokens(
  code: string,
  language?: string | null,
  filename?: string | null,
): HighlightResult {
  const resolved = resolveHighlightLanguage(language, filename);
  if (!code || code.length > MAX_HIGHLIGHT_CHARS || resolved === 'plaintext') {
    return {
      language: resolved,
      children: [{ type: 'text', value: code }],
    };
  }

  try {
    if (resolved) {
      if (!markdownLowlight.registered(resolved)) {
        void ensureHighlightLanguage(resolved);
        return {
          language: resolved,
          children: [{ type: 'text', value: code }],
        };
      }
      const tree = markdownLowlight.highlight(resolved, code);
      return {
        language: resolved,
        children: tree.children as HastChildNode[],
      };
    }
    const auto = markdownLowlight.highlightAuto(code);
    const detected = (auto.data as { language?: string } | undefined)?.language ?? null;
    return {
      language: detected,
      children: auto.children as HastChildNode[],
    };
  } catch {
    return {
      language: resolved,
      children: [{ type: 'text', value: code }],
    };
  }
}
