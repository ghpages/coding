import { describe, expect, it } from 'vitest';
import { applyCodePatch } from './mcpBridge';

describe('mcpBridge applyCodePatch', () => {
  it('replaces a unique matching snippet cleanly', () => {
    const src = 'const x = 1;\nconsole.log(x);\n';
    const res = applyCodePatch(src, 'const x = 1;', 'const x = 42;');
    expect(res).toEqual({
      ok: true,
      nextCode: 'const x = 42;\nconsole.log(x);\n',
      replacements: 1,
    });
  });

  it('rejects ambiguous matches unless replaceAll is true', () => {
    const src = 'foo();\nfoo();\n';
    const amb = applyCodePatch(src, 'foo()', 'bar()');
    expect(amb.ok).toBe(false);
    expect(amb.error).toContain('multiple');

    const all = applyCodePatch(src, 'foo()', 'bar()', true);
    expect(all).toEqual({
      ok: true,
      nextCode: 'bar();\nbar();\n',
      replacements: 2,
    });
  });

  it('rejects missing or empty oldText', () => {
    expect(applyCodePatch('hello', '', 'world').ok).toBe(false);
    expect(applyCodePatch('hello', 'missing', 'world').ok).toBe(false);
  });
});
