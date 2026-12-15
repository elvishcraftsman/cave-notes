import YAML from 'yaml';
import { DataError } from './values.js';
import { findRecords, treeTable } from './tree.js';

export function readYaml(text, { records } = {}) {
  const docs = YAML.parseAllDocuments(text);
  if (docs.length > 1) throw new DataError('This file holds several YAML documents (separated by ---). Only a file with one can be shown.');
  const load = () => YAML.parseDocument(text);
  const doc = load();
  if (doc.errors.length > 0) {
    const e = doc.errors[0];
    throw new DataError(`This is not valid YAML: ${e.message.split('\n')[0].replace(/ at line \d+, column \d+:?$/, '')}${e.linePos ? ` (line ${e.linePos[0].line})` : ''}.`);
  }
  let root;
  try {
    root = doc.toJS({ maxAliasCount: 100 });
  } catch (e) {
    throw new DataError(`This YAML file could not be read: ${e.message.split('\n')[0]}`);
  }
  const found = findRecords(root, records);
  const base = found.path;
  // lists under a key are written as the file writes them: indented, or in line with the key
  const indentSeq = !/^([ \t]*)[^\s#-][^\n]*:[ \t]*(?:#[^\n]*)?\r?\n\1- /m.test(text);
  const indent = /^( +)\S/m.exec(text)?.[1].length ?? 2;
  const out = (d) => {
    const s = d.toString({ lineWidth: 0, indentSeq, indent: Math.max(2, Math.min(8, indent)), flowCollectionPadding: /[{[] /.test(text) });
    return text.includes('\r\n') ? s.replace(/\r?\n/g, '\r\n') : s;
  };
  const edit = (change) => {
    const d = load();
    try {
      change(d);
    } catch {
      throw new DataError('This record is written with a YAML alias, so it cannot be changed here. Change it in the file.');
    }
    return out(d);
  };
  return treeTable(found, {
    write: (path, value, nothing) => (nothing ? text : edit((d) => {
      const at = [...base, ...path];
      if (value === undefined) return void d.deleteIn(at);
      // a plain value put in place of a plain value keeps the comment beside it
      const node = d.getIn(at, true);
      if (YAML.isScalar(node) && (value === null || typeof value !== 'object')) {
        if (typeof value !== typeof node.value) node.type = undefined;
        node.value = value;
      } else d.setIn(at, d.createNode(value, { flow: YAML.isCollection(node) && node.flow === true }));
    })),
    append: (record, key) => edit((d) => {
      if (d.contents === null || (base.length === 0 && !YAML.isCollection(d.contents))) d.contents = d.createNode([]);
      const list = base.length === 0 ? d.contents : d.getIn(base, true);
      if (key === null) {
        if (list.items.length === 0) list.flow = false;
        list.add(d.createNode(record));
      } else list.set(key, d.createNode(record));
    }),
  });
}
