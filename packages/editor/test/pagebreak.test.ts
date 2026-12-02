import { describe, expect, it } from 'vitest';
import { markdownSupport } from '../src/markdown';

const names = (doc: string): string[] => {
  const tree = (markdownSupport() as unknown as { language: { parser: { parse(s: string): { iterate(o: { enter(n: { name: string }): void }): void } } } }).language.parser.parse(doc);
  const out: string[] = [];
  tree.iterate({ enter: (n) => void out.push(n.name) });
  return out;
};

describe('+++ and --- under blocks', () => {
  it('+++ ends a list item, and what follows is a paragraph of its own', () => {
    const n = names('iv. **Anyone** can do it.\nv. A prompt injection can come.\n+++\nBut we\'re safe, right?\n');
    expect(n).toContain('PageBreak');
    const i = n.indexOf('PageBreak');
    expect(n.slice(i + 1)).toContain('Paragraph');
    expect(n.slice(i + 1)).not.toContain('ListItem');
  });
  it('+++ under a table is not a row of it', () => {
    const n = names('| a | b |\n| - | - |\n| 1 | 2 |\n+++\n');
    expect(n.filter((x) => x === 'TableRow')).toHaveLength(1);
    expect(n).toContain('PageBreak');
  });
  it('--- under a table is a rule, not a heading', () => {
    const n = names('| a | b |\n| - | - |\n| 1 | 2 |\n---\n');
    expect(n).toContain('Table');
    expect(n).toContain('HorizontalRule');
    expect(n).not.toContain('SetextHeading2');
  });
  it('--- under a paragraph is still a heading', () => {
    expect(names('Title\n---\n')).toContain('SetextHeading2');
  });
});
