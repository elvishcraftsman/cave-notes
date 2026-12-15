import { DataError, columnNames, typeOfAll, typed } from './values.js';

/** The separator of a file: the one that comes up most in its first line, outside quotes. */
export function separatorOf(text, file = '') {
  if (/\.(tsv|tab)$/i.test(file)) return '\t';
  const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let q = false;
  for (const c of text) {
    if (c === '"') q = !q;
    else if (!q && (c === '\n' || c === '\r')) break;
    else if (!q && c in counts) counts[c]++;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0 ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : ',';
}

/**
 * The records of a CSV text with where each field stands, so that one can be changed without touching the rest.
 * @returns {Array<{ from: number, end: number, to: number, fields: Array<{ from: number, to: number, value: string, quoted: boolean }> }>}
 *   `end` is where the record's last field ends, `to` where the next record starts. Blank lines are left out.
 */
export function scanCsv(text, sep) {
  const out = [];
  const n = text.length;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (i < n) {
    const from = i;
    const fields = [];
    for (;;) {
      const start = i;
      let value = '';
      let quoted = false;
      if (text[i] === '"') {
        quoted = true;
        i++;
        for (;;) {
          const close = text.indexOf('"', i);
          if (close < 0) {
            const line = text.slice(0, start).split(/\r\n|\r|\n/).length;
            throw new DataError(`A quotation mark that opens on line ${line} is never closed.`);
          }
          value += text.slice(i, close);
          i = close + 1;
          if (text[i] !== '"') break;
          value += '"';
          i++;
        }
      }
      // what follows a closing quote up to the separator is kept as part of the value, as spreadsheets do
      const rest = i;
      while (i < n && text[i] !== sep && text[i] !== '\n' && text[i] !== '\r') i++;
      value += text.slice(rest, i);
      fields.push({ from: start, to: i, value, quoted });
      if (text[i] !== sep) break;
      i++;
    }
    const end = i;
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    if (fields.length === 1 && fields[0].value.trim() === '' && !fields[0].quoted) continue; // a blank line
    out.push({ from, end, to: i, fields });
  }
  return out;
}

const write = (value, sep, quoted = false) => (quoted || value.includes(sep) || /["\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

export function readCsv(text, { file = '' } = {}) {
  const sep = separatorOf(text, file);
  const records = scanCsv(text, sep);
  const header = records[0];
  const eol = /\r\n|\n|\r/.exec(text)?.[0] ?? '\n';
  const body = records.slice(1);
  const width = Math.max(header?.fields.length ?? 0, ...body.map((r) => r.fields.length));
  const names = columnNames(Array.from({ length: width }, (_, i) => header?.fields[i]?.value ?? ''));
  const textAt = (r, c) => r.fields[c]?.value.trim() ?? '';
  const columns = names.map((name, c) => ({ name, list: false, type: typeOfAll(body.map((r) => textAt(r, c)).filter((t) => t !== '')) }));
  const rows = body.map((r) => ({ cells: Object.fromEntries(columns.map((col, c) => [col.name, textAt(r, c) === '' ? [] : [typed(textAt(r, c), col.type)]])) }));

  /** A value as this column writes it: True and TRUE as the column has them. */
  const plain = (value, c) => {
    if (value === null || value === undefined) return '';
    if (Array.isArray(value)) return value.join(', ');
    if (typeof value !== 'boolean') return String(value);
    const like = body.map((r) => textAt(r, c)).find((t) => /^(true|false)$/i.test(t)) ?? '';
    const word = String(value);
    return like !== '' && like === like.toUpperCase() ? word.toUpperCase() : /^[TF]/.test(like) ? word[0].toUpperCase() + word.slice(1) : word;
  };
  const splice = (from, to, insert) => text.slice(0, from) + insert + text.slice(to);
  return {
    columns,
    rows,
    setCell(row, name, value) {
      const r = body[row];
      const c = names.indexOf(name);
      const v = plain(value, c);
      const f = r.fields[c];
      // a line that would be left with nothing on it is a blank line, not a record: a pair of quotes keeps it one
      const alone = v === '' && width === 1;
      if (f) return splice(f.from, f.to, alone ? '""' : write(v, sep, f.quoted));
      return v === '' ? text : splice(r.end, r.end, sep.repeat(c - r.fields.length + 1) + write(v, sep));
    },
    addRow(values) {
      const line = names.map((name, c) => write(plain(values[name], c), sep)).join(sep);
      const open = text !== '' && !/[\r\n]$/.test(text);
      return `${text}${open ? eol : ''}${line === '' ? '""' : line}${open ? '' : eol}`;
    },
    deleteRow(row) {
      return splice(body[row].from, body[row].to, '');
    },
  };
}
