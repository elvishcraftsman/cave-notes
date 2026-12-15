import { applyEdits, findNodeAtLocation, modify, parse, parseTree, printParseErrorCode } from 'jsonc-parser';
import { DataError } from './values.js';
import { findRecords, treeTable } from './tree.js';

const lineAt = (text, offset) => text.slice(0, offset).split('\n').length;

export function readJson(text, { records } = {}) {
  const errors = [];
  const root = text.trim() === '' ? [] : parse(text, errors, { allowTrailingComma: true });
  if (errors.length > 0) throw new DataError(`This is not valid JSON: ${printParseErrorCode(errors[0].error).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} on line ${lineAt(text, errors[0].offset)}.`);
  const found = findRecords(root, records);
  const base = found.path;
  const body = text.trim() === '' ? '[]\n' : text;
  const indent = /\n([ \t]+)\S/.exec(body)?.[1] ?? '  ';
  const formattingOptions = { insertSpaces: !indent.startsWith('\t'), tabSize: indent.startsWith('\t') ? 4 : indent.length, eol: body.includes('\r\n') ? '\r\n' : '\n' };
  // new text is laid out over several lines only where what it goes into is (a file or record on one line stays on one line)
  const spread = (path) => {
    const node = findNodeAtLocation(parseTree(body, [], { allowTrailingComma: true }), path);
    return !!node && body.slice(node.offset, node.offset + node.length).includes('\n');
  };
  const change = (path, value, into, options = {}) => applyEdits(body, modify(body, path, value, { ...(value !== undefined && spread(into) ? { formattingOptions } : {}), ...options }));
  /** A record put after the last one, laid out as that one is. */
  const after = (record) => {
    const last = findNodeAtLocation(parseTree(body, [], { allowTrailingComma: true }), base).children.at(-1);
    if (!last) return change([...base, 0], record, base, { isArrayInsertion: true });
    const own = body.slice(last.offset, last.offset + last.length);
    const lead = /(?:\r?\n)?[ \t]*$/.exec(body.slice(0, last.offset))[0];
    const margin = lead.replace(/^\r?\n/, '');
    const line = own.includes('\n')
      ? JSON.stringify(record, null, indent).replace(/\n/g, `${formattingOptions.eol}${margin}`)
      : /":\s/.test(own) ? `{${Object.entries(record).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')}}` : JSON.stringify(record);
    const at = last.offset + last.length;
    return `${body.slice(0, at)},${lead}${line}${body.slice(at)}`;
  };
  return treeTable(found, {
    write: (path, value, nothing) => (nothing ? text : change([...base, ...path], value, [...base, path[0]])),
    append: (record, key) => (key === null ? after(record) : change([...base, key], record, base)),
  });
}

/** One JSON object to a line (`.jsonl`, `.ndjson`). */
export function readJsonLines(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const at = []; // the line each record is on
  const value = [];
  lines.forEach((line, i) => {
    if (line.trim() === '') return;
    let v;
    try {
      v = JSON.parse(line);
    } catch {
      throw new DataError(`Line ${i + 1} is not valid JSON.`);
    }
    if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new DataError(`Line ${i + 1} is not a record with named fields.`);
    at.push(i);
    value.push(v);
  });
  const put = (i, line) => lines.map((l, k) => (k === i ? line : l)).join(eol);
  return treeTable({ value }, {
    write([row, ...path], v, nothing) {
      if (nothing) return text;
      if (path.length === 0) return lines.filter((_l, k) => k !== at[row]).join(eol);
      return put(at[row], applyEdits(lines[at[row]], modify(lines[at[row]], path, v, {})));
    },
    append: (record) => `${text}${text === '' || /\n$/.test(text) ? '' : eol}${JSON.stringify(record)}${eol}`,
  });
}
