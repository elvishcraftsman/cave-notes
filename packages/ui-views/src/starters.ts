/**
 * Starter pages: working examples a person can put into a page from the `/` menu and then change, instead of a tour. Each is
 * the text of a view (or views), the properties it needs declared in the workspace's schema, and a few sample sub-pages
 * so that it shows something at once. Pure data and text; the app inserts them (see Controller.insertStarter).
 */
export type Scalar = string | number | boolean;

export interface Starter {
  id: string;
  label: string;
  /** shown beside the entry of the `/` menu */
  detail: string;
  /** what the page gets above the view: a sentence on what to do next */
  intro: string;
  /** the text between the fences of the view block */
  view: string;
  /** properties to declare (schema entries), by name */
  schema: Record<string, Record<string, unknown>>;
  /** the properties of a sample page are written in this order */
  order: string[];
  samples: Array<{ title: string; attrs: Record<string, Scalar> }>;
}

export const STARTERS: Starter[] = [
  {
    id: 'task-board',
    label: 'Task board',
    detail: 'a board and a table of tasks',
    intro: 'Drag a card to another column to change its status. Each card is a page under this one; + New adds a task.',
    view: [
      'views:',
      '  - name: Board',
      '    type: kanban',
      '    query: under:$this',
      '    group: status',
      '    columns: [due, priority]',
      '  - name: Table',
      '    type: table',
      '    query: under:$this',
      '    columns: [title, status, due, priority]',
      '    sort: due',
      '    footer: { title: count }',
    ].join('\n'),
    schema: { status: { type: 'enum', values: ['todo', 'doing', 'done'] }, due: { type: 'date' }, priority: { type: 'enum', values: ['low', 'medium', 'high'] } },
    order: ['status', 'due', 'priority'],
    samples: [
      { title: 'Write the outline', attrs: { status: 'doing', due: '2026-12-15', priority: 'high' } },
      { title: 'Collect the sources', attrs: { status: 'todo', due: '2026-12-20', priority: 'medium' } },
      { title: 'Send for review', attrs: { status: 'todo', due: '2027-01-05', priority: 'low' } },
      { title: 'Choose a title', attrs: { status: 'done', due: '2026-12-01', priority: 'low' } },
    ],
  },
  {
    id: 'reading-list',
    label: 'Reading list',
    detail: 'books with status and rating',
    intro: 'Click a rating or a shelf to change it. Each book is a page under this one, so it can hold your notes.',
    view: [
      'type: table',
      'query: under:$this',
      'columns: [title, author, shelf, rating, pages]',
      'group: shelf',
      'formats: { rating: rating }',
      'footer: { pages: sum, title: count }',
    ].join('\n'),
    schema: { author: { type: 'string' }, shelf: { type: 'enum', values: ['want to read', 'reading', 'read'] }, rating: { type: 'number' }, pages: { type: 'number' } },
    order: ['author', 'shelf', 'rating', 'pages'],
    samples: [
      { title: 'The Hobbit', attrs: { author: 'J. R. R. Tolkien', shelf: 'read', rating: 5, pages: 310 } },
      { title: 'Confessions', attrs: { author: 'Augustine', shelf: 'reading', rating: 4, pages: 400 } },
      { title: 'The City of God', attrs: { author: 'Augustine', shelf: 'want to read', pages: 1090 } },
    ],
  },
  {
    id: 'budget',
    label: 'Budget with totals',
    detail: 'amounts with a total and shares',
    intro: 'Each line is a page under this one. The total is worked out live: ${commas(sum("under:$this", "amount"), 2)}',
    view: [
      'type: table',
      'query: under:$this',
      'columns: [title, category, amount, Share, paid]',
      'group: category',
      'formats: { amount: currency }',
      'footer: { amount: sum, title: count }',
      'computed:',
      '  Share: ${percent(this.amount, sum("under:$parent", "amount"))}',
    ].join('\n'),
    schema: { category: { type: 'string' }, amount: { type: 'number' }, paid: { type: 'bool' } },
    order: ['category', 'amount', 'paid'],
    samples: [
      { title: 'Rent', attrs: { category: 'Home', amount: 900, paid: true } },
      { title: 'Electricity', attrs: { category: 'Home', amount: 85, paid: false } },
      { title: 'Groceries', attrs: { category: 'Food', amount: 320, paid: true } },
      { title: 'Train pass', attrs: { category: 'Travel', amount: 60, paid: false } },
    ],
  },
];

// Properties are shared by the whole workspace, so the starters use names of their own (the reading list has a `shelf`, the
// task board a `status`): putting in two of them never gives one property two sets of choices.

/** The text a starter puts into a page: the sentence, then the view block. */
export function starterMarkdown(s: Starter): string {
  return `${s.intro}\n\n\`\`\`view\n${s.view}\n\`\`\`\n`;
}

const yamlScalar = (v: Scalar): string => (typeof v === 'string' ? (/^[\w ./-]+$/.test(v) && !/^(true|false|null|yes|no|\d.*)$/i.test(v) ? v : JSON.stringify(v)) : String(v));

/** The text of a sample page: its properties in the starter's order, then its title. */
export function starterPageText(s: Starter, sample: Starter['samples'][number]): string {
  const lines = s.order.filter((k) => sample.attrs[k] !== undefined).map((k) => `${k}: ${yamlScalar(sample.attrs[k]!)}`);
  return `---\n${lines.join('\n')}\n---\n# ${sample.title}\n`;
}
