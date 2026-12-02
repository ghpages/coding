import { describe, expect, it } from 'vitest';
import { formatArgs, formatTable, formatValue, transpileTypeScript } from './jsFormat';

describe('jsFormat utilities', () => {
  it('formats primitive values, BigInt, Date, RegExp, and functions', () => {
    expect(formatValue(null)).toBe('null');
    expect(formatValue(undefined)).toBe('undefined');
    expect(formatValue('hello')).toBe('hello');
    expect(formatValue(42)).toBe('42');
    expect(formatValue(true)).toBe('true');
    expect(formatValue(9007199254740993n)).toBe('9007199254740993n');
    expect(formatValue(/abc/gi)).toBe('/abc/gi');
    expect(formatValue(new Date('2026-01-02T03:04:05.000Z'))).toBe('2026-01-02T03:04:05.000Z');
    expect(formatValue(function greet() {})).toBe('[Function: greet]');
  });

  it('formats nested objects, arrays, Map, Set, and circular references safely', () => {
    expect(formatValue([1, 'a', true])).toBe('[ 1, "a", true ]');
    expect(formatValue({ id: 1, name: 'vim' })).toBe('{ id: 1, name: "vim" }');
    expect(formatValue(new Set([1, 2]))).toBe('Set(2) { 1, 2 }');
    expect(formatValue(new Map([['k', 9]]))).toBe('Map(1) { "k" => 9 }');

    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic.self = cyclic;
    expect(formatValue(cyclic)).toBe('{ a: 1, self: [Circular] }');
  });

  it('joins multiple console arguments with spaces', () => {
    expect(formatArgs(['count:', 3, { ok: true }])).toBe('count: 3 { ok: true }');
  });

  it('renders ASCII tables for arrays of objects and primitives', () => {
    const out = formatTable([
      { id: 1, lang: 'kt' },
      { id: 2, lang: 'dart' },
    ]);
    expect(out).toContain('┌');
    expect(out).toContain('(idx)');
    expect(out).toContain('"kt"');
    expect(out).toContain('"dart"');
    expect(out).toContain('┘');

    expect(formatTable([])).toBe('[  ]');
  });

  it('transpiles TypeScript interfaces and type annotations to runnable JS', () => {
    const js = transpileTypeScript(`
      interface User { name: string; score: number }
      const u: User = { name: 'ada', score: 100 };
      const sum = (a: number, b: number): number => a + b;
    `);
    expect(js).not.toContain('interface User');
    expect(js).not.toContain(': number');
    expect(js).toContain("const u = { name: 'ada', score: 100 };");
    expect(js).toContain('const sum = (a, b) => a + b;');
  });
});
