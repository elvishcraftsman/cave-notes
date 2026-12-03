import { describe, expect, it } from 'vitest';
import { bracketedDiagram, explainMermaidError } from '../src/renderer/diagrams/mermaidErrors';

/** An error shaped like the ones Mermaid's flowchart and sequence parsers throw. */
const parseError = (message: string, hash: object): Error => Object.assign(new Error(message), { hash });
class UnknownDiagramError extends Error {}

describe('Mermaid errors in plain words', () => {
  it('boxes written as words with spaces: how to write them', () => {
    const src = 'flowchart LR\n      Definitely Scripture --- Maybe??';
    const e = parseError("Parse error on line 2:\n...LR      Definitely Scripture --- Maybe?\n----------------------^\nExpecting 'SEMI', 'NEWLINE', 'EOF', 'AMP', 'START_LINK', 'LINK', 'LINK_ID', got 'NODE_STRING'", { text: 'Scripture', token: 'NODE_STRING', loc: { first_line: 2, first_column: 16 }, expected: ["'SEMI'", "'NEWLINE'", "'EOF'", "'AMP'", "'START_LINK'", "'LINK'", "'LINK_ID'"] });
    const r = explainMermaidError(src, e);
    expect(r.line).toBe(2);
    expect(r.fixLines).toEqual(['A[Definitely Scripture] --- B[Maybe??]']);
    expect(r.fix).toBe('flowchart LR\n      A[Definitely Scripture] --- B[Maybe??]');
    expect(r.detail).toContain("got 'NODE_STRING'");
  });
  it('a word out of place', () => {
    const e = parseError('Parse error on line 2', { text: 'C', token: 'NODE_STRING', loc: { first_line: 2 }, expected: ["'SEMI'", "'LINK'"] });
    expect(explainMermaidError('flowchart TD\n  A --> B C', e).message).toBe('Line 2 (“A --> B C”): “C” is out of place. After a box Mermaid expects an arrow (such as -->) or the end of the line.');
  });
  it('an arrow to nothing, and a bracket left open', () => {
    const eof = parseError('Parse error on line 3', { text: '', token: 'EOF', loc: { first_line: 2 }, expected: [] });
    expect(explainMermaidError('flowchart TD\n  A --> ', eof).message).toBe('Line 2 (“A -->”) ends with an arrow that points to nothing: put a box after it.');
    const open = parseError('Parse error on line 3', { text: '', token: 1, loc: { first_line: 2 }, expected: ["'SQE'"] });
    expect(explainMermaidError('flowchart TD\n  A[Start --> B', open).message).toBe('Line 2 (“A[Start --> B”) opens a bracket that is not closed.');
  });
  it('an unknown kind of diagram, with the nearest one', () => {
    const r = explainMermaidError('flowchar TD\n  A --> B', new UnknownDiagramError('No diagram type detected matching given configuration for text: flowchar TD'));
    expect(r.message).toContain('Did you mean “flowchart”?');
    expect(r.line).toBe(1);
  });
  it('a sequence message without its colon', () => {
    const e = parseError('Parse error on line 2', { text: '\n', token: 'NEWLINE', loc: { first_line: 2 }, expected: ["'TXT'"] });
    expect(explainMermaidError('sequenceDiagram\n  Alice -> Bob hi', e).message).toContain('after a colon');
  });
  it('the newer parsers’ messages', () => {
    const e = new Error("Parsing failed: Lexer error on line 2, column 8: unexpected character: ->x<- at offset: 11, skipped 1 characters. Parse error on line 2, column 9: Expecting token of type 'NUMBER_PIE' but found `\n`.");
    expect(explainMermaidError('pie\n  "a": x', e).message).toBe('Mermaid could not read line 2 (“"a": x”): it expected a number but found the end of the line.');
  });
  it('rewrites only lines that need it, with ids not used yet', () => {
    expect(bracketedDiagram('flowchart TD\nA --> B')).toBeNull();
    expect(bracketedDiagram('flowchart TD\n  A --> B\n  one two -->|yes| three four')!.text).toBe('flowchart TD\n  A --> B\n  C[one two] -->|yes| D[three four]');
  });
  it('the same words are the same box', () => {
    const src = 'flowchart LR\n  Definitely Scripture --- Definitely not Scripture\n  Definitely not Scripture --- Maybe Scripture';
    expect(bracketedDiagram(src)).toEqual({
      text: 'flowchart LR\n  A[Definitely Scripture] --- B[Definitely not Scripture]\n  B --- C[Maybe Scripture]',
      lines: [2, 3],
    });
    // half done already: the box written with an id keeps it
    expect(bracketedDiagram('flowchart LR\n  X[Definitely not Scripture] --- Y\n  Definitely not Scripture --- Maybe Scripture')!.text)
      .toBe('flowchart LR\n  X[Definitely not Scripture] --- Y\n  X --- A[Maybe Scripture]');
  });
});
