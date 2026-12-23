/**
 * Snippets: pieces of text kept once and shown in many pages. Each is one Markdown file in the workspace's
 * `.cave-notes/snippets/` folder (which syncs with the workspace), named after the file: `![[@greeting]]` shows
 * `snippets/greeting.md`. A snippet is looked for before a template of the same name.
 */
import { fs, path } from '@cave-notes/platform';
import { noteExtensions } from '@cave-notes/core-tree';
import { stripFrontmatter } from '@cave-notes/core-md';

export const SNIPPETS_DIR = '.cave-notes/snippets';

export interface SnippetInfo {
  name: string;
  /** its file, from the top of the workspace */
  rel: string;
  /** the start of its text, on one line */
  preview: string;
}

const extOf = (f: string): string | undefined => [...noteExtensions(), '.md'].find((e) => f.toLowerCase().endsWith(e));

/** The snippets of the workspace at `root`, by name. */
export async function listSnippets(root: string): Promise<SnippetInfo[]> {
  let names: string[];
  try {
    names = await fs.readdir(path.join(root, ...SNIPPETS_DIR.split('/')));
  } catch {
    return [];
  }
  const out: SnippetInfo[] = [];
  const seen = new Set<string>();
  for (const f of names.sort((a, b) => a.localeCompare(b))) {
    const ext = extOf(f);
    if (!ext || f.startsWith('.')) continue;
    const name = f.slice(0, -ext.length);
    if (seen.has(name.toLowerCase())) continue;
    const rel = `${SNIPPETS_DIR}/${f}`;
    let text: string;
    try {
      const abs = path.join(root, ...rel.split('/'));
      if (!(await fs.stat(abs)).isFile()) continue;
      text = await fs.readFile(abs, 'utf8');
    } catch {
      continue;
    }
    seen.add(name.toLowerCase());
    const plain = stripFrontmatter(text).replace(/\s+/g, ' ').trim();
    out.push({ name, rel, preview: plain.length > 160 ? `${plain.slice(0, 159)}…` : plain });
  }
  return out;
}

/** The snippet called `name` (any case), or null. */
export async function findSnippet(root: string, name: string): Promise<SnippetInfo | null> {
  const want = name.trim().toLowerCase();
  return (await listSnippets(root)).find((s) => s.name.toLowerCase() === want) ?? null;
}

/** A name as a snippet's file can carry it (null: nothing usable is left). `#`, `|` and brackets would break `![[@name]]`. */
export function snippetStem(name: string): string | null {
  const stem = name
    .replace(/[\/\\\u0000-\u001f:*?"<>|#^[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s@]+|[.\s]+$/g, '')
    .slice(0, 80)
    .trim();
  return stem || null;
}
