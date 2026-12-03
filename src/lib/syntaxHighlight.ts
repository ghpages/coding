import { common, createLowlight } from 'lowlight';
import cmake from 'highlight.js/lib/languages/cmake';
import clojure from 'highlight.js/lib/languages/clojure';
import dart from 'highlight.js/lib/languages/dart';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import elixir from 'highlight.js/lib/languages/elixir';
import gradle from 'highlight.js/lib/languages/gradle';
import groovy from 'highlight.js/lib/languages/groovy';
import haskell from 'highlight.js/lib/languages/haskell';
import nginx from 'highlight.js/lib/languages/nginx';
import powershell from 'highlight.js/lib/languages/powershell';
import protobuf from 'highlight.js/lib/languages/protobuf';
import scala from 'highlight.js/lib/languages/scala';

export const markdownLowlight = createLowlight({
  ...common,
  dart,
  dockerfile,
  scala,
  groovy,
  gradle,
  powershell,
  protobuf,
  nginx,
  cmake,
  elixir,
  haskell,
  clojure,
});

// Register popular short fence aliases (e.g. ```kt, ```ts, ```py, ```rs, ```sh, ```yml)
markdownLowlight.registerAlias({
  kotlin: ['kt', 'kts'],
  javascript: ['js', 'jsx', 'mjs', 'cjs'],
  typescript: ['ts', 'tsx', 'mts', 'cts'],
  python: ['py', 'py3'],
  bash: ['sh', 'zsh', 'shellscript'],
  rust: ['rs'],
  go: ['golang'],
  cpp: ['c++', 'cc', 'cxx', 'hpp', 'hh'],
  c: ['h'],
  csharp: ['cs', 'c#', 'dotnet'],
  ruby: ['rb'],
  yaml: ['yml'],
  xml: ['html', 'htm', 'svg', 'xhtml', 'plist'],
  markdown: ['md', 'mdx'],
  ini: ['toml', 'conf', 'cfg', 'properties', 'env'],
  dockerfile: ['docker'],
  protobuf: ['proto'],
  powershell: ['ps', 'ps1', 'pwsh'],
  objectivec: ['objc', 'obj-c', 'mm'],
  haskell: ['hs'],
  elixir: ['ex', 'exs'],
  clojure: ['clj', 'cljs'],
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
    return markdownLowlight.registered(mapped) ? mapped : null;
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
