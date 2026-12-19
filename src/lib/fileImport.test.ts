import { describe, expect, it } from 'vitest';
import {
  MAX_IMPORT_FILE_BYTES,
  formatFileSize,
  inferLanguageFromFilename,
  isLikelyBinaryBytes,
  readImportedFile,
} from './fileImport';

describe('fileImport', () => {
  it('infers supported editor languages from filenames and keeps unknown text raw', () => {
    expect(inferLanguageFromFilename('Main.kt', 'javascript')).toEqual({
      language: 'kotlin',
      matched: true,
      preferRawSource: false,
    });
    expect(inferLanguageFromFilename('script.py', 'javascript')).toEqual({
      language: 'python',
      matched: true,
      preferRawSource: false,
    });
    expect(inferLanguageFromFilename('app.tsx', 'javascript')).toEqual({
      language: 'typescript',
      matched: true,
      preferRawSource: false,
    });
    expect(inferLanguageFromFilename('main.dart', 'javascript')).toEqual({
      language: 'dart',
      matched: true,
      preferRawSource: false,
    });
    expect(inferLanguageFromFilename('main.swift', 'javascript')).toEqual({
      language: 'swift',
      matched: true,
      preferRawSource: false,
    });
    expect(inferLanguageFromFilename('main.go', 'javascript')).toEqual({
      language: 'go',
      matched: true,
      preferRawSource: false,
    });
    expect(inferLanguageFromFilename('main.rs', 'javascript')).toEqual({
      language: 'rust',
      matched: true,
      preferRawSource: false,
    });
    expect(inferLanguageFromFilename('main.cpp', 'javascript')).toEqual({
      language: 'cpp',
      matched: true,
      preferRawSource: false,
    });
    expect(inferLanguageFromFilename('NOTES.md', 'javascript')).toEqual({
      language: 'markdown',
      matched: true,
      preferRawSource: false,
    });
    expect(inferLanguageFromFilename('config.json', 'markdown')).toEqual({
      language: 'markdown',
      matched: false,
      preferRawSource: true,
    });
  });

  it('rejects binary extensions, NUL-byte buffers, and oversized files', async () => {
    expect(isLikelyBinaryBytes(new Uint8Array([0x61, 0x00, 0x62]))).toBe(true);
    expect(isLikelyBinaryBytes(new TextEncoder().encode('hello\n世界'))).toBe(false);

    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'photo.png', {
      type: 'image/png',
    });
    const pngRes = await readImportedFile(pngFile, 'javascript');
    expect(pngRes.ok).toBe(false);

    const binFile = new File([new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x00])], 'a.out');
    const binRes = await readImportedFile(binFile, 'javascript');
    expect(binRes.ok).toBe(false);

    const hugeFile = new File(['a'.repeat(MAX_IMPORT_FILE_BYTES + 10)], 'huge.ts');
    const hugeRes = await readImportedFile(hugeFile, 'javascript');
    expect(hugeRes.ok).toBe(false);
  });

  it('reads UTF-8 files cleanly and normalizes CRLF line endings', async () => {
    const file = new File(['fun main() {\r\n  println("你好")\r\n}\r\n'], 'Demo.kt', {
      type: 'text/plain',
    });
    const res = await readImportedFile(file, 'javascript');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.filename).toBe('Demo.kt');
      expect(res.language).toBe('kotlin');
      expect(res.content).toBe('fun main() {\n  println("你好")\n}\n');
      expect(res.preferRawSource).toBe(false);
      expect(formatFileSize(res.sizeBytes)).toContain('B');
    }
  });
});
