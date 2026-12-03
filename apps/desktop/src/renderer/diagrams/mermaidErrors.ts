/**
 * Mermaid's errors are written for its own parser ("Expecting 'SEMI', 'NEWLINE', … got 'NODE_STRING'"). These turn them into
 * what went wrong in the writer's terms, with the line it is on and, for the common mistakes, how to write it instead.
 */

export interface DiagramError {
  /** What went wrong, in plain words */
  message: string;
  /** The line of the diagram's text it is on, from 1, when known */
  line?: number;
  /** Mermaid's own message, for whoever wants it */
  detail: string;
  /** The whole diagram written the way Mermaid reads it, when the mistake is one that can be put right for the writer */
  fix?: string;
  /** The lines of `fix` that changed, to show */
  fixLines?: string[];
}

/** The kinds of diagram Mermaid knows, as their first line starts. */
const KINDS = [
  'flowchart', 'graph', 'sequenceDiagram', 'classDiagram', 'stateDiagram-v2', 'stateDiagram', 'erDiagram', 'gantt', 'pie',
  'journey', 'gitGraph', 'mindmap', 'timeline', 'quadrantChart', 'xychart-beta', 'sankey-beta', 'block-beta', 'packet-beta',
  'requirementDiagram', 'C4Context', 'architecture-beta', 'kanban', 'radar-beta',
];

const TOKENS: Readonly<Record<string, string>> = {
  SEMI: '“;”', NEWLINE: 'a new line', EOF: 'the end of the diagram', AMP: '“&”', START_LINK: 'an arrow', LINK: 'an arrow',
  LINK_ID: 'an arrow', NODE_STRING: 'a word', COLON: '“:”', PIPE: '“|”', TXT: 'some text', TEXT: 'some text',
  UNICODE_TEXT: 'some text', STR: 'text in quotes', TESTSTR: 'text in quotes', NUM: 'a number', NUMBER_PIE: 'a number',
  SQE: '“]”', PE: '“)”', TAGEND: '“>”', DIAMOND_STOP: '“}”', STADIUMEND: '“])”', SUBROUTINEEND: '“]]”', CYLINDEREND: '“)]”',
  DOUBLECIRCLEEND: '“)))”', TRAPEND: '“/]”', INVTRAPEND: '“\\]”', MINUS: '“-”', COMMA: '“,”', SPACE: 'a space',
};

const tokenName = (t: unknown): string => {
  const s = String(t).replace(/^'|'$/g, '');
  return TOKENS[s] ?? (/^[A-Z_]+$/.test(s) ? s.toLowerCase().replace(/_/g, ' ') : `“${s}”`);
};

/** “a, b or c”, the same thing named once. */
const either = (names: string[]): string => {
  const u = [...new Set(names)];
  const shown = u.length > 4 ? [...u.slice(0, 3), 'something else'] : u;
  return shown.length <= 1 ? (shown[0] ?? '') : `${shown.slice(0, -1).join(', ')} or ${shown[shown.length - 1]}`;
};

/** How many single-letter edits make `a` into `b`. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length]![b.length]!;
}

/** A link between two boxes in a flowchart line: `-->`, `---`, `-.->`, `==>`, `<-->`, `--o`, with a `|label|` or not. */
const LINK = /\s*(<?(?:-{2,}|={2,}|-\.+-)[->ox]?(?:\|[^|]*\|)?)\s*/;

/** Lines of a flowchart that are not boxes and links, left as they are. */
const KEYWORD_LINE = /^\s*(?:flowchart|graph|subgraph|end|classDef|class|style|linkStyle|click|direction|%%)\b/i;

/**
 * A flowchart whose boxes are written as plain words with spaces (`Definitely Scripture --- Maybe??`), written the way Mermaid
 * reads it: each box gets a short id, its words go in brackets the first time it appears (`A[Definitely Scripture]`), and the
 * same words later are the same box, so they are just its id (`A`). Boxes already written with an id and brackets keep theirs.
 * Null when there is nothing to change.
 */
export function bracketedDiagram(source: string): { text: string; lines: number[] } | null {
  const lines = source.split('\n');
  const used = new Set(source.match(/\b[A-Za-z]\w*\b/g) ?? []);
  // words that already have a box: `B[Definitely not Scripture]`, `C("Maybe")`
  const known = new Map<string, string>();
  for (const m of source.matchAll(/\b([A-Za-z]\w*)\s*[[({]+"?([^\])}"]+)"?[\])}]+/g)) if (!known.has(m[2]!.trim())) known.set(m[2]!.trim(), m[1]!);
  let next = 0;
  const id = (): string => {
    for (;;) {
      const n = next++;
      const name = n < 26 ? String.fromCharCode(65 + n) : `N${n - 25}`;
      if (!used.has(name)) {
        used.add(name);
        return name;
      }
    }
  };
  const header = lines.findIndex((l) => l.trim() && !/^\s*%%/.test(l));
  const changed: number[] = [];
  const out = lines.map((line, k) => {
    if (k <= header || !line.trim() || KEYWORD_LINE.test(line)) return line;
    const indent = /^\s*/.exec(line)![0];
    // box, link, box, link, box, …
    const parts = line.trim().split(LINK);
    let did = false;
    const rewritten = parts.map((p, i) => {
      if (i % 2 === 1) return ` ${p.trim()} `;
      const box = p.trim();
      // an id as it is (`A`, `step_2`), and a box already written with its shape
      if (/^[\w-]*$/.test(box) || /[[\](){}>"]/.test(box)) return box;
      // words with a space only when they read as words, not as ids written by mistake side by side (`B C`)
      if (/\s/.test(box) && !box.split(/\s+/).some((w) => w.length > 2)) return box;
      did = true;
      const have = known.get(box);
      if (have) return have;
      const name = id();
      known.set(box, name);
      // brackets, quotes and the like inside the words need the words in quotes
      return `${name}[${/[|#;&]/.test(box) ? `"${box}"` : box}]`;
    });
    if (!did) return line;
    changed.push(k + 1);
    return indent + rewritten.join('');
  });
  return changed.length ? { text: out.join('\n'), lines: changed } : null;
}

/** What went wrong with a diagram, from what Mermaid threw while reading `source`. */
export function explainMermaidError(source: string, e: unknown): DiagramError {
  const raw = e instanceof Error ? e.message : String(e);
  const detail = raw.split('\n').filter((l) => l.trim() && !/^-+\^$/.test(l.trim())).join('\n') || 'The diagram has an error.';
  const lines = source.split('\n');
  const first = lines.find((l) => l.trim() && !/^\s*%%/.test(l))?.trim() ?? '';
  const kind = first.split(/\s+/)[0] ?? '';
  const quote = (n: number): string => `“${(lines[n - 1] ?? '').trim()}”`;

  // the first line names no kind of diagram Mermaid knows
  if ((e as { constructor?: { name?: string } })?.constructor?.name === 'UnknownDiagramError' || /No diagram type detected/i.test(raw)) {
    if (!first) return { message: 'The diagram is empty: its first line says what kind it is, such as “flowchart LR”.', detail };
    const near = KINDS.map((k) => ({ k, d: distance(kind.toLowerCase(), k.toLowerCase()) })).sort((a, b) => a.d - b.d)[0]!;
    const hint = near.d <= 3 ? ` Did you mean “${near.k}”?` : ' It could be “flowchart LR”, “sequenceDiagram”, “pie” or another kind Mermaid knows.';
    return { message: `The first line says what kind of diagram this is, and Mermaid does not know “${kind}”.${hint}`, line: lines.indexOf(lines.find((l) => l.trim() === first)!) + 1, detail };
  }

  const hash = (e as { hash?: { token?: unknown; text?: string; expected?: string[]; loc?: { first_line?: number; first_column?: number } } })?.hash;
  if (hash && hash.loc?.first_line) {
    const token = String(hash.token);
    const expected = (hash.expected ?? []).map((x) => x.replace(/^'|'$/g, ''));
    let n = Math.min(hash.loc.first_line, lines.length);
    // the end of the text: say which line was left unfinished (the last one with something on it)
    if (token === 'EOF' || token === '1') while (n > 1 && !(lines[n - 1] ?? '').trim()) n--;
    const text = (lines[n - 1] ?? '').trim();
    const isFlow = /^(flowchart|graph)\b/i.test(kind);

    if (token === 'EOF' || token === '1') {
      const open = (text.match(/[[({]/g) ?? []).length > (text.match(/[\])}]/g) ?? []).length;
      if (open) return { message: `Line ${n} (${quote(n)}) opens a bracket that is not closed.`, line: n, detail };
      if (isFlow && new RegExp(`${LINK.source}$`).test(text)) return { message: `Line ${n} (${quote(n)}) ends with an arrow that points to nothing: put a box after it.`, line: n, detail };
      return { message: `The diagram stops in the middle of line ${n} (${quote(n)}): something is missing at its end.`, line: n, detail };
    }

    if (isFlow && token === 'NODE_STRING' && expected.some((x) => /LINK/.test(x))) {
      const fixed = bracketedDiagram(source);
      if (fixed && fixed.lines.includes(n)) {
        const many = fixed.lines.length > 1;
        return {
          message: `Line ${n}: a box’s words can’t stand on their own when they have spaces or marks in them. Give each box a short id, put its words in brackets the first time, and use just the id after that${many ? ` (${fixed.lines.length} lines need it)` : ''}:`,
          line: n,
          detail,
          fix: fixed.text,
          fixLines: fixed.lines.map((l) => (fixed.text.split('\n')[l - 1] ?? '').trim()),
        };
      }
      return { message: `Line ${n} (${quote(n)}): “${hash.text}” is out of place. After a box Mermaid expects an arrow (such as -->) or the end of the line.`, line: n, detail };
    }

    if (/^sequenceDiagram/i.test(kind) && expected.includes('TXT')) {
      return { message: `Line ${n} (${quote(n)}) is missing its message: in a sequence diagram it goes after a colon, as in “Alice->>Bob: Hello”.`, line: n, detail };
    }

    return {
      message: `Mermaid could not read line ${n} (${quote(n)}): it expected ${either(expected.map(tokenName))} but found ${tokenName(token === 'NODE_STRING' && hash.text ? hash.text : token)}.`,
      line: n,
      detail,
    };
  }

  // the newer diagrams (pie, and others) have a parser of their own, and say it in their own way
  const m = /line (\d+), column \d+: Expecting token of type '([^']+)' but found `([^`]*)`/.exec(raw);
  if (m) {
    const n = Number(m[1]);
    const found = m[3] === '\n' || m[3] === '' ? 'the end of the line' : `“${m[3]}”`;
    return { message: `Mermaid could not read line ${n} (${quote(n)}): it expected ${tokenName(m[2])} but found ${found}.`, line: n, detail };
  }
  const lineOnly = /line (\d+)/i.exec(raw);
  const firstLine = detail.split('\n')[0]!;
  return lineOnly ? { message: `Mermaid could not read line ${lineOnly[1]} (${quote(Number(lineOnly[1]))}): ${firstLine}`, line: Number(lineOnly[1]), detail } : { message: firstLine, detail };
}
