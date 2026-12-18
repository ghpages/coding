import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  computeYMarkdownBlockAttributions,
  computeYTextLineAttributions,
  formatAuthorAttributionTooltip,
  resolveAuthorBarsVisible,
  type AuthorDirectoryEntry,
} from './authorAttribution';

describe('multi-author per-line & per-block CRDT attribution', () => {
  it('attributes single-author and multi-author co-edited lines in Y.Text (most + last editor)', () => {
    const docA = new Y.Doc();
    docA.clientID = 101;
    const docB = new Y.Doc();
    docB.clientID = 202;

    const textA = docA.getText('codemirror');
    const textB = docB.getText('codemirror');

    // Alice writes lines 1 and 2
    textA.insert(0, 'const greeting = "hello";\nconsole.log(greeting);');
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    // Bob edits line 1 (adds a short comment -> Alice still wrote most chars, Bob is last editor)
    // and adds line 3 exclusively
    textB.insert(25, ' // hi');
    textB.insert(textB.length, '\nexport default greeting;');
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB));

    const directory = new Map<number, AuthorDirectoryEntry>([
      [101, { name: 'Alice', color: '#2f81f7', updatedAt: 1000 }],
      [202, { name: 'Bob', color: '#3fb950', updatedAt: 2000 }],
    ]);

    const { lines, distinctAuthors } = computeYTextLineAttributions(
      textA,
      (cid) => directory.get(cid) ?? null,
      (cid, clock) => (cid === 202 ? 10_000 + clock : clock),
    );

    expect(distinctAuthors).toBe(2);

    // Line 1: co-edited -> Alice has most chars (primary), Bob is lastEditor (secondary)
    const line1 = lines.get(1);
    expect(line1).toBeDefined();
    expect(line1?.authorCount).toBe(2);
    expect(line1?.primary.name).toBe('Alice');
    expect(line1?.lastEditor.name).toBe('Bob');
    expect(line1?.secondary?.name).toBe('Bob');
    expect(formatAuthorAttributionTooltip(line1!, 'en')).toContain('Alice');
    expect(formatAuthorAttributionTooltip(line1!, 'en')).toContain('Bob');
    expect(formatAuthorAttributionTooltip(line1!, 'zh-TW')).toContain('最多');

    // Line 2: Alice only
    const line2 = lines.get(2);
    expect(line2?.authorCount).toBe(1);
    expect(line2?.primary.name).toBe('Alice');
    expect(line2?.secondary).toBeNull();

    // Line 3: Bob only
    const line3 = lines.get(3);
    expect(line3?.authorCount).toBe(1);
    expect(line3?.primary.name).toBe('Bob');
    expect(line3?.secondary).toBeNull();
  });

  it('attributes Markdown Y.XmlFragment blocks across multiple collaborators', () => {
    const docA = new Y.Doc();
    docA.clientID = 11;
    const docB = new Y.Doc();
    docB.clientID = 22;

    const fragA = docA.getXmlFragment('markdown');
    const fragB = docB.getXmlFragment('markdown');

    const p1 = new Y.XmlElement('paragraph');
    const p1Text = new Y.XmlText();
    p1Text.insert(0, 'Architecture overview for collaborative editing');
    p1.insert(0, [p1Text]);
    fragA.insert(0, [p1]);
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    // Bob appends to paragraph 0 and inserts paragraph 1
    const p1Remote = fragB.get(0) as Y.XmlElement;
    const p1RemoteText = p1Remote.get(0) as Y.XmlText;
    p1RemoteText.insert(p1RemoteText.length, ' v2');

    const p2 = new Y.XmlElement('paragraph');
    const p2Text = new Y.XmlText();
    p2Text.insert(0, 'Added by Bob');
    p2.insert(0, [p2Text]);
    fragB.insert(1, [p2]);
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB));

    const directory = new Map<number, AuthorDirectoryEntry>([
      [11, { name: 'Alice', color: '#2f81f7', updatedAt: 1000 }],
      [22, { name: 'Bob', color: '#3fb950', updatedAt: 2000 }],
    ]);

    const { blocks, distinctAuthors } = computeYMarkdownBlockAttributions(
      fragA,
      (cid) => directory.get(cid) ?? null,
      (cid, clock) => (cid === 22 ? 5000 + clock : clock),
    );

    expect(distinctAuthors).toBe(2);
    expect(blocks.get(0)?.authorCount).toBe(2);
    expect(blocks.get(0)?.primary.name).toBe('Alice');
    expect(blocks.get(0)?.lastEditor.name).toBe('Bob');
    expect(blocks.get(0)?.secondary?.color).toBe('#3fb950');

    expect(blocks.get(1)?.authorCount).toBe(1);
    expect(blocks.get(1)?.primary.name).toBe('Bob');
    expect(blocks.get(1)?.secondary).toBeNull();
    expect(blocks.get(0)?.contributors.map((c) => c.name)).toEqual(['Alice', 'Bob']);
    expect(blocks.get(1)?.contributors.map((c) => c.name)).toEqual(['Bob']);
  });

  it('lists all co-authors on a line and resolves visibility preference cleanly', () => {
    const docA = new Y.Doc();
    docA.clientID = 1;
    const docB = new Y.Doc();
    docB.clientID = 2;
    const docC = new Y.Doc();
    docC.clientID = 3;

    docA.getText('codemirror').insert(0, 'function collaborativeEdit()');
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    docB.getText('codemirror').insert(docB.getText('codemirror').length, ' { return true; }');
    Y.applyUpdate(docC, Y.encodeStateAsUpdate(docB));
    docC.getText('codemirror').insert(docC.getText('codemirror').length, ' // ok');
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docC));

    const directory = new Map<number, AuthorDirectoryEntry>([
      [1, { name: 'Alice', color: '#2f81f7', updatedAt: 1000 }],
      [2, { name: 'Bob', color: '#3fb950', updatedAt: 2000 }],
      [3, { name: 'Carol', color: '#d29922', updatedAt: 3000 }],
    ]);

    const { lines, distinctAuthors } = computeYTextLineAttributions(
      docA.getText('codemirror'),
      (cid) => directory.get(cid) ?? null,
      (cid, clock) => cid * 1000 + clock,
    );

    expect(distinctAuthors).toBe(3);
    const line1 = lines.get(1);
    expect(line1?.authorCount).toBe(3);
    expect(line1?.contributors.map((c) => c.name)).toEqual(['Alice', 'Bob', 'Carol']);
    expect(line1?.primary.name).toBe('Alice');
    expect(line1?.lastEditor.name).toBe('Carol');
    expect(line1?.secondary?.name).toBe('Carol');

    expect(resolveAuthorBarsVisible('auto', 1, 1)).toBe(false);
    expect(resolveAuthorBarsVisible('auto', 2, 1)).toBe(true);
    expect(resolveAuthorBarsVisible('auto', 1, 2)).toBe(true);
    expect(resolveAuthorBarsVisible('on', 1, 1)).toBe(true);
    expect(resolveAuthorBarsVisible('off', 3, 4)).toBe(false);
  });
});
