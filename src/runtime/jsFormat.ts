import { transform } from 'sucrase';

export function formatValue(value: unknown, seen = new WeakSet<object>(), depth = 0): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return depth === 0 ? value : JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'symbol') {
    return String(value);
  }
  if (typeof value === 'bigint') return `${value.toString()}n`;
  if (typeof value === 'function') {
    return `[Function${value.name ? `: ${value.name}` : ' (anonymous)'}]`;
  }
  if (value instanceof Error) {
    return value.stack || `${value.name}: ${value.message}`;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof RegExp) {
    return value.toString();
  }
  if (typeof value === 'object') {
    if (seen.has(value)) return '[Circular]';
    if (depth > 4) return Array.isArray(value) ? '[Array]' : '[Object]';
    seen.add(value);

    if (value instanceof Map) {
      const entries = Array.from(value.entries())
        .map(
          ([k, v]) => `${formatValue(k, seen, depth + 1)} => ${formatValue(v, seen, depth + 1)}`,
        )
        .join(', ');
      return `Map(${value.size}) { ${entries} }`;
    }
    if (value instanceof Set) {
      const items = Array.from(value.values())
        .map((v) => formatValue(v, seen, depth + 1))
        .join(', ');
      return `Set(${value.size}) { ${items} }`;
    }
    if (Array.isArray(value)) {
      const items = value.map((item) => formatValue(item, seen, depth + 1));
      const inline = `[ ${items.join(', ')} ]`;
      if (inline.length <= 80) return inline;
      const indent = '  '.repeat(depth + 1);
      const closing = '  '.repeat(depth);
      return `[\n${items.map((item) => `${indent}${item}`).join(',\n')}\n${closing}]`;
    }

    const keys = Object.keys(value as Record<string, unknown>);
    if (keys.length === 0) return '{}';
    const pairs = keys.map(
      (key) => `${key}: ${formatValue((value as Record<string, unknown>)[key], seen, depth + 1)}`,
    );
    const inline = `{ ${pairs.join(', ')} }`;
    if (inline.length <= 80) return inline;
    const indent = '  '.repeat(depth + 1);
    const closing = '  '.repeat(depth);
    return `{\n${pairs.map((p) => `${indent}${p}`).join(',\n')}\n${closing}}`;
  }
  return String(value);
}

export function formatArgs(args: unknown[]): string {
  return args.map((arg) => formatValue(arg)).join(' ');
}

export function formatTable(data: unknown): string {
  if (!Array.isArray(data) || data.length === 0) {
    return formatValue(data);
  }
  const rows: Array<Record<string, string>> = data.map((row, index): Record<string, string> => {
    if (row && typeof row === 'object' && !Array.isArray(row)) {
      return {
        '(idx)': String(index),
        ...Object.fromEntries(
          Object.entries(row as Record<string, unknown>).map(([k, v]) => [
            k,
            formatValue(v, new WeakSet(), 1),
          ]),
        ),
      };
    }
    return { '(idx)': String(index), value: formatValue(row, new WeakSet(), 1) };
  });

  const columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const widths = columns.map((col) =>
    Math.max(col.length, ...rows.map((r) => (r[col] ?? '').length)),
  );

  const line = (left: string, mid: string, right: string, fill = '─') =>
    left + widths.map((w) => fill.repeat(w + 2)).join(mid) + right;
  const formatRow = (vals: string[]) =>
    '│ ' + vals.map((v, i) => v.padEnd(widths[i])).join(' │ ') + ' │';

  return [
    line('┌', '┬', '┐'),
    formatRow(columns),
    line('├', '┼', '┤'),
    ...rows.map((r) => formatRow(columns.map((c) => r[c] ?? ''))),
    line('└', '┴', '┘'),
  ].join('\n');
}

export function transpileJavaScript(code: string): string {
  return transform(code, {
    transforms: ['imports'],
    disableESTransforms: true,
    preserveDynamicImport: true,
  }).code;
}

export function transpileTypeScript(code: string): string {
  return transform(code, {
    transforms: ['typescript', 'imports'],
    disableESTransforms: true,
    preserveDynamicImport: true,
  }).code;
}
