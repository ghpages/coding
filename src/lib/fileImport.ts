import type { Language } from '@/types';

export const MAX_IMPORT_FILE_BYTES = 512 * 1024; // 512 KB cap (matches MQTT / Yjs sync ceiling)

export const FILE_IMPORT_ACCEPT =
  '.js,.mjs,.cjs,.jsx,.ts,.mts,.cts,.tsx,.py,.kt,.kts,.dart,.md,.markdown,.mdx,.txt,.json,.yml,.yaml,.toml,.ini,.env,.sh,.bash,.zsh,.sql,.html,.htm,.css,.scss,.xml,.svg,.csv,.go,.rs,.java,.c,.h,.cpp,.hpp,.cs,.swift,.rb,.php,.lua,.r,.dockerfile,.graphql,.proto';

const BINARY_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'ico',
  'bmp',
  'avif',
  'pdf',
  'zip',
  'tar',
  'gz',
  'tgz',
  '7z',
  'rar',
  'exe',
  'dll',
  'so',
  'dylib',
  'wasm',
  'class',
  'jar',
  'apk',
  'ipa',
  'mp3',
  'wav',
  'ogg',
  'mp4',
  'mov',
  'webm',
  'avi',
  'mkv',
  'ttf',
  'otf',
  'woff',
  'woff2',
  'sqlite',
  'db',
]);

export interface FileImportSuccess {
  ok: true;
  filename: string;
  content: string;
  language: Language;
  sizeBytes: number;
  /** True when uploading non-Markdown raw code/config while currently in Markdown Doc mode. */
  preferRawSource: boolean;
}

export interface FileImportFailure {
  ok: false;
  error: string;
}

export type FileImportResult = FileImportSuccess | FileImportFailure;

export function inferLanguageFromFilename(
  filename: string,
  fallback: Language,
): { language: Language; matched: boolean; preferRawSource: boolean } {
  const lower = filename.trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx > 0 && dotIdx < lower.length - 1 ? lower.slice(dotIdx + 1) : '';

  if (ext === 'js' || ext === 'mjs' || ext === 'cjs' || ext === 'jsx') {
    return { language: 'javascript', matched: true, preferRawSource: false };
  }
  if (ext === 'ts' || ext === 'mts' || ext === 'cts' || ext === 'tsx') {
    return { language: 'typescript', matched: true, preferRawSource: false };
  }
  if (ext === 'py' || ext === 'pyw') {
    return { language: 'python', matched: true, preferRawSource: false };
  }
  if (ext === 'kt' || ext === 'kts') {
    return { language: 'kotlin', matched: true, preferRawSource: false };
  }
  if (ext === 'dart') {
    return { language: 'dart', matched: true, preferRawSource: false };
  }
  if (ext === 'swift') {
    return { language: 'swift', matched: true, preferRawSource: false };
  }
  if (ext === 'go') {
    return { language: 'go', matched: true, preferRawSource: false };
  }
  if (ext === 'rs') {
    return { language: 'rust', matched: true, preferRawSource: false };
  }
  if (ext === 'cpp' || ext === 'cc' || ext === 'cxx' || ext === 'hpp' || ext === 'hh') {
    return { language: 'cpp', matched: true, preferRawSource: false };
  }
  if (ext === 'md' || ext === 'markdown' || ext === 'mdx') {
    return { language: 'markdown', matched: true, preferRawSource: false };
  }
  if (ext === 'txt') {
    return { language: fallback, matched: false, preferRawSource: fallback === 'markdown' };
  }

  // Other UTF-8 text/code/config files (e.g. .json, .yaml, .sh, .go, .rs, Dockerfile):
  // keep raw text intact without Markdown WYSIWYG reformatting.
  return {
    language: fallback,
    matched: false,
    preferRawSource: fallback === 'markdown',
  };
}

export function isLikelyBinaryBytes(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.byteLength, 8192);
  let suspiciousControl = 0;
  for (let i = 0; i < sampleLen; i += 1) {
    const b = bytes[i];
    if (b === 0) return true; // NUL byte -> binary
    if (b < 7 || (b > 14 && b < 32 && b !== 27)) {
      suspiciousControl += 1;
    }
  }
  return sampleLen > 0 && suspiciousControl / sampleLen > 0.1;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/**
 * Validates and decodes a dropped or selected `File` into normalized UTF-8 text + detected language.
 */
export async function readImportedFile(
  file: File,
  currentLanguage: Language,
): Promise<FileImportResult> {
  const filename = file.name?.trim() || 'untitled.txt';
  const dotIdx = filename.lastIndexOf('.');
  const ext = dotIdx > 0 ? filename.slice(dotIdx + 1).toLowerCase() : '';

  if (ext && BINARY_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `Binary file "${filename}" cannot be opened in the text/code editor.`,
    };
  }

  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return {
      ok: false,
      error: `"${filename}" (${formatFileSize(file.size)}) exceeds the ${formatFileSize(MAX_IMPORT_FILE_BYTES)} limit.`,
    };
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    return { ok: false, error: `Unable to read "${filename}".` };
  }

  const bytes = new Uint8Array(buffer);
  if (isLikelyBinaryBytes(bytes)) {
    return {
      ok: false,
      error: `"${filename}" appears to be a binary file and cannot be edited as text.`,
    };
  }

  const rawText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const content = rawText.replace(/\r\n?/g, '\n');
  const { language, preferRawSource } = inferLanguageFromFilename(filename, currentLanguage);

  return {
    ok: true,
    filename,
    content,
    language,
    sizeBytes: bytes.byteLength,
    preferRawSource,
  };
}
