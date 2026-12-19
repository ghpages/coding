import { describe, expect, it } from 'vitest';
import { isMermaidLanguageTag } from '@/components/markdown/MermaidBlockPreview';
import {
  ensureHighlightLanguage,
  highlightCodeTokens,
  markdownLowlight,
  resolveHighlightLanguage,
  resolveRunnableCodeBlockLanguage,
  type HastChildNode,
} from './syntaxHighlight';

function collectClasses(nodes: HastChildNode[]): string[] {
  const classes: string[] = [];
  for (const n of nodes) {
    if (n.type === 'element') {
      if (n.properties?.className) classes.push(...n.properties.className);
      classes.push(...collectClasses(n.children));
    }
  }
  return classes;
}

describe('syntaxHighlight (lowlight + highlight.js)', () => {
  it('resolves popular short fence aliases and filenames', () => {
    expect(resolveHighlightLanguage('kt')).toBe('kotlin');
    expect(resolveHighlightLanguage('Kotlin')).toBe('kotlin');
    expect(resolveHighlightLanguage('tsx')).toBe('typescript');
    expect(resolveHighlightLanguage('py')).toBe('python');
    expect(resolveHighlightLanguage('dart')).toBe('dart');
    expect(resolveHighlightLanguage('rs')).toBe('rust');
    expect(resolveHighlightLanguage('golang')).toBe('go');
    expect(resolveHighlightLanguage('c++')).toBe('cpp');
    expect(resolveHighlightLanguage('sh')).toBe('bash');
    expect(resolveHighlightLanguage('yml')).toBe('yaml');
    expect(resolveHighlightLanguage('proto')).toBe('protobuf');
    expect(resolveHighlightLanguage('mermaid')).toBe('mermaid');
    expect(resolveHighlightLanguage('mmd')).toBe('mermaid');
    expect(isMermaidLanguageTag('Mermaid')).toBe(true);
    expect(isMermaidLanguageTag('mmd')).toBe(true);
    expect(isMermaidLanguageTag('typescript')).toBe(false);

    expect(resolveHighlightLanguage(null, 'Main.kt')).toBe('kotlin');
    expect(resolveHighlightLanguage(null, 'build.gradle.kts')).toBe('kotlin');
    expect(resolveHighlightLanguage(null, 'Dockerfile')).toBe('dockerfile');
    expect(resolveHighlightLanguage(null, 'lib/main.dart')).toBe('dart');
    expect(resolveHighlightLanguage(null, 'Makefile')).toBe('makefile');
  });

  it('registers aliases on markdownLowlight directly for ```kt fenced code blocks', () => {
    const tree = markdownLowlight.highlight('kt', 'fun main() { val x = 42 }');
    const classes = collectClasses(tree.children as HastChildNode[]);
    expect(classes).toContain('hljs-keyword');
    expect(classes).toContain('hljs-number');
  });

  it('highlights Kotlin, Dart, Rust, and auto-detected Gist code safely into HAST tokens', () => {
    const kt = highlightCodeTokens('data class User(val name: String)', 'kt');
    expect(kt.language).toBe('kotlin');
    expect(collectClasses(kt.children)).toContain('hljs-keyword');

    const dart = highlightCodeTokens('void main() { final list = <int>[1, 2]; }', null, 'app.dart');
    expect(dart.language).toBe('dart');
    expect(collectClasses(dart.children)).toContain('hljs-keyword');

    const rust = highlightCodeTokens('fn main() { println!("hi"); }', 'rs');
    expect(rust.language).toBe('rust');
    expect(collectClasses(rust.children)).toContain('hljs-keyword');

    const plain = highlightCodeTokens('just plain text', 'plaintext');
    expect(plain.children).toEqual([{ type: 'text', value: 'just plain text' }]);
  });

  it('lazy-loads secondary highlight.js grammars on demand via ensureHighlightLanguage', async () => {
    expect(resolveHighlightLanguage('ex')).toBe('elixir');
    expect(markdownLowlight.registered('elixir')).toBe(false);

    // Before the lazy grammar finishes loading, highlightCodeTokens degrades safely to plaintext
    const before = highlightCodeTokens('defmodule Demo do\n  def hi, do: :ok\nend', 'elixir');
    expect(before.language).toBe('elixir');
    expect(before.children).toEqual([
      { type: 'text', value: 'defmodule Demo do\n  def hi, do: :ok\nend' },
    ]);

    // After on-demand registration, real highlight.js tokens are emitted
    const loaded = await ensureHighlightLanguage('ex');
    expect(loaded).toBe(true);
    expect(markdownLowlight.registered('elixir')).toBe(true);

    const after = highlightCodeTokens('defmodule Demo do\n  def hi, do: :ok\nend', 'elixir');
    expect(collectClasses(after.children)).toContain('hljs-keyword');

    // Second call is an idempotent no-op
    expect(await ensureHighlightLanguage('elixir')).toBe(false);
  });

  it('resolves runnable Markdown code block languages while excluding non-runnable tags', () => {
    expect(resolveRunnableCodeBlockLanguage('js')).toBe('javascript');
    expect(resolveRunnableCodeBlockLanguage('JavaScript')).toBe('javascript');
    expect(resolveRunnableCodeBlockLanguage('mjs')).toBe('javascript');
    expect(resolveRunnableCodeBlockLanguage('ts')).toBe('typescript');
    expect(resolveRunnableCodeBlockLanguage('typescript')).toBe('typescript');
    expect(resolveRunnableCodeBlockLanguage('py')).toBe('python');
    expect(resolveRunnableCodeBlockLanguage('python')).toBe('python');
    expect(resolveRunnableCodeBlockLanguage('go')).toBe('go');
    expect(resolveRunnableCodeBlockLanguage('golang')).toBe('go');
    expect(resolveRunnableCodeBlockLanguage('rs')).toBe('rust');
    expect(resolveRunnableCodeBlockLanguage('rust')).toBe('rust');
    expect(resolveRunnableCodeBlockLanguage('cpp')).toBe('cpp');
    expect(resolveRunnableCodeBlockLanguage('c++')).toBe('cpp');
    expect(resolveRunnableCodeBlockLanguage('kt')).toBe('kotlin');
    expect(resolveRunnableCodeBlockLanguage('kotlin')).toBe('kotlin');
    expect(resolveRunnableCodeBlockLanguage('dart')).toBe('dart');
    expect(resolveRunnableCodeBlockLanguage('flutter')).toBe('flutter');
    expect(resolveRunnableCodeBlockLanguage('Flutter')).toBe('flutter');
    expect(resolveHighlightLanguage('flutter')).toBe('dart');
    expect(resolveRunnableCodeBlockLanguage('swift')).toBe('swift');

    expect(resolveRunnableCodeBlockLanguage('jsx')).toBeNull();
    expect(resolveRunnableCodeBlockLanguage('tsx')).toBeNull();
    expect(resolveRunnableCodeBlockLanguage('hpp')).toBeNull();
    expect(resolveRunnableCodeBlockLanguage('mermaid')).toBeNull();
    expect(resolveRunnableCodeBlockLanguage('bash')).toBeNull();
    expect(resolveRunnableCodeBlockLanguage('json')).toBeNull();
    expect(resolveRunnableCodeBlockLanguage('plaintext')).toBeNull();
    expect(resolveRunnableCodeBlockLanguage('')).toBeNull();
    expect(resolveRunnableCodeBlockLanguage(null)).toBeNull();
  });
});
