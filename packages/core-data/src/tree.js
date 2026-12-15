import { DataError, columnNames, dateOf, typeOfAll, typed } from './values.js';

/**
 * JSON and YAML as a table: a list of objects is a list of records; so is an object whose values are all objects (each
 * record then has its key in a `key` column). Objects inside a record become columns with a dot in their name
 * (`author.name`), a list of plain values is a cell with several values, and anything deeper is shown as its JSON.
 */

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isPlain = (v) => v === null || typeof v !== 'object';
const isRecords = (v) => Array.isArray(v) && v.length > 0 && v.every(isMap);
const DEPTH = 3;

/** Where the records are in a file: the place asked for, else the top, else the only list of objects in it. */
export function findRecords(root, wanted) {
  if (wanted) {
    const path = [];
    let at = root;
    for (const part of String(wanted).split('.').map((s) => s.trim()).filter(Boolean)) {
      const key = Array.isArray(at) ? Number(part) : part;
      if (at === null || typeof at !== 'object' || !Object.hasOwn(at, key)) throw new DataError(`There is no “${path.concat(part).join('.')}” in this file.`);
      path.push(key);
      at = at[key];
    }
    if (Array.isArray(at) ? at.every(isMap) : isMap(at) && Object.values(at).every(isMap)) return { path, value: at };
    throw new DataError(`“${wanted}” is not a list of records.`);
  }
  if (root === null || root === undefined) return { path: [], value: [] };
  if (Array.isArray(root)) {
    if (root.every(isMap)) return { path: [], value: root };
    throw new DataError('The list in this file holds plain values, not records with named fields.');
  }
  if (!isMap(root)) throw new DataError('This file holds a single value, not a list of records.');
  const lists = [];
  const look = (v, path) => {
    for (const [k, x] of Object.entries(v)) {
      if (isRecords(x)) lists.push({ path: [...path, k], value: x });
      else if (isMap(x) && path.length < DEPTH) look(x, [...path, k]);
    }
  };
  look(root, []);
  if (lists.length === 1) return lists[0];
  if (lists.length > 1) throw new DataError(`This file holds more than one list of records. Say which one to show, for example  records: ${lists[0].path.join('.')}  (there are ${lists.map((l) => l.path.join('.')).join(', ')}).`);
  if (Object.keys(root).length > 0 && Object.values(root).every(isMap)) return { path: [], value: root };
  throw new DataError('No list of records was found in this file.');
}

/**
 * The table of some records. `write(path, value)` gives the file's new text with the value at that place (`undefined` takes it
 * away); `append(record)` the text with a record added.
 */
export function treeTable({ value }, { write, append }) {
  const keyed = !Array.isArray(value);
  const entries = keyed ? Object.entries(value) : value.map((v, i) => [i, v]);
  // the fields of every record, in the order they are first met: name -> path inside the record
  const fields = new Map();
  const collect = (obj, path) => {
    for (const [k, v] of Object.entries(obj)) {
      const p = [...path, k];
      if (isMap(v) && Object.keys(v).length > 0 && p.length < DEPTH) collect(v, p);
      else if (!fields.has(p.join('\u0000'))) fields.set(p.join('\u0000'), p);
    }
  };
  for (const [, rec] of entries) collect(rec, []);
  const paths = [...fields.values()];
  const names = columnNames([...(keyed ? ['key'] : []), ...paths.map((p) => p.join('.'))]);
  const get = (rec, path) => path.reduce((at, k) => (isMap(at) && Object.hasOwn(at, k) ? at[k] : undefined), rec);

  const columns = names.map((name, c) => {
    if (keyed && c === 0) return { name, type: typeOfAll([]), list: false, fixed: 'This column is the name each record has in the file. Change it there.' };
    const path = paths[c - (keyed ? 1 : 0)];
    const all = entries.map(([, rec]) => get(rec, path)).filter((v) => v !== undefined && v !== null && v !== '');
    const list = all.some(Array.isArray);
    const flat = all.flat();
    const deep = !flat.every(isPlain);
    const kind = deep || flat.length === 0 ? 'string' : flat.every((v) => typeof v === 'number') ? 'number' : flat.every((v) => typeof v === 'boolean') ? 'bool' : flat.every((v) => typeof v === 'string' && dateOf(v) !== null) ? 'date' : 'string';
    return { name, type: kind, list: list && !deep, path, ...(deep ? { fixed: 'This value has parts of its own. Change it in the file.' } : {}) };
  });
  const entry = (v, type) => (isPlain(v) ? (typeof v === 'number' ? { type: type === 'number' ? 'number' : 'string', text: String(v), num: type === 'number' ? v : null } : typed(String(v), type)) : { type: 'string', text: JSON.stringify(v), num: null });
  const rows = entries.map(([key, rec]) => ({
    cells: Object.fromEntries(columns.map((col, c) => {
      const v = keyed && c === 0 ? key : get(rec, col.path);
      if (v === undefined || v === null || v === '') return [col.name, []];
      return [col.name, (Array.isArray(v) && !col.fixed ? v.filter((x) => x !== null && x !== '') : [v]).map((x) => entry(x, col.type))];
    })),
  }));

  /** What to write for a value typed in a cell: a number where the column holds numbers, and so on. */
  const convert = (col, v) => {
    if (v === null || v === undefined || v === '') return undefined;
    const one = (x) => {
      if (col.type === 'number' && typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x))) return Number(x);
      if (col.type === 'bool' && /^(true|false)$/i.test(String(x))) return /^true$/i.test(String(x));
      return x;
    };
    if (col.list) return (Array.isArray(v) ? v : String(v).split(',').map((s) => s.trim()).filter(Boolean)).map(one);
    return Array.isArray(v) ? v.map(one) : one(v);
  };
  const editable = (name) => {
    const col = columns.find((c) => c.name === name);
    if (col.fixed) throw new DataError(col.fixed);
    return col;
  };
  return {
    columns: columns.map(({ path: _p, ...c }) => c),
    rows,
    setCell(row, name, v) {
      const col = editable(name);
      // the objects on the way to it are made when this record does not have them yet
      const rec = entries[row][1];
      const next = convert(col, v);
      for (let d = 1; d < col.path.length; d++) {
        if (isMap(get(rec, col.path.slice(0, d)))) continue;
        if (next === undefined) return write([entries[row][0]], undefined, true);
        return write([entries[row][0], ...col.path.slice(0, d)], col.path.slice(d).reduceRight((acc, k) => ({ [k]: acc }), next));
      }
      // the last value of a column is emptied, not taken away: the column would go with it
      const only = next === undefined && !entries.some(([, r], i) => i !== row && get(r, col.path) !== undefined);
      return write([entries[row][0], ...col.path], only ? null : next);
    },
    addRow(values) {
      const rec = {};
      for (const col of columns) {
        if (!col.path || col.fixed) continue;
        const v = convert(col, values[col.name]);
        if (v === undefined) continue;
        let at = rec;
        for (const k of col.path.slice(0, -1)) at = isMap(at[k]) ? at[k] : (at[k] = {});
        at[col.path[col.path.length - 1]] = v;
      }
      if (!keyed) return append(rec, null);
      const key = String(values[names[0]] ?? '').trim();
      if (key === '') throw new DataError('A new record needs a key.');
      if (Object.hasOwn(value, key)) throw new DataError(`There is a record called “${key}” already.`);
      return append(rec, key);
    },
    deleteRow(row) {
      return write([entries[row][0]], undefined);
    },
  };
}
