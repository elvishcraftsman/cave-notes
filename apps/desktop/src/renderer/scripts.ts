/**
 * The shell script blocks of a page's text (```sh, bash, zsh, shell), as their Run button hands them to the main process:
 * the lines between the fences, without the last line break (see codeText in the editor). Used to tell the main process
 * which scripts the person wrote, so that Run does not ask about them (see permission-center.ts).
 */
const SHELL = new Set(['sh', 'bash', 'zsh', 'shell']);

export function shellBlocks(text: string): string[] {
  return fencedBlocks(text, SHELL);
}

/** The ```html blocks of a page's text, as the editor hands them to the frame that draws them. */
export function htmlBlocks(text: string): string[] {
  return fencedBlocks(text, HTML);
}
const HTML = new Set(['html']);

function fencedBlocks(text: string, langs: ReadonlySet<string>): string[] {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)/.exec(lines[i]!);
    if (!open) continue;
    const fence = open[2]!;
    const lang = open[3]!.toLowerCase();
    let j = i + 1;
    while (j < lines.length && !new RegExp(`^\\s*${fence[0] === '`' ? '`' : '~'}{${fence.length},}\\s*$`).test(lines[j]!)) j++;
    if (j >= lines.length) break; // not closed: the rest is the block, and it is not finished being written
    if (langs.has(lang)) out.push(lines.slice(i + 1, j).join('\n'));
    i = j;
  }
  return out;
}
