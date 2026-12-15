import { readCsv } from './csv.js';
import { readJson, readJsonLines } from './json.js';
import { readYaml } from './yaml.js';
import { DataError, titleColumnOf } from './values.js';

export { DataError, columnKey, dateOf, numberOf } from './values.js';
export { scanCsv, separatorOf } from './csv.js';

const READERS = {
  csv: readCsv, tsv: readCsv, tab: readCsv,
  json: readJson, jsonc: readJson, jsonl: readJsonLines, ndjson: readJsonLines,
  yaml: readYaml, yml: readYaml,
};

/** The endings of the files that can be read as a table. */
export const DATA_EXTENSIONS = Object.keys(READERS);
const extOf = (file) => /\.([^./\\]+)$/.exec(file)?.[1].toLowerCase() ?? '';
export const isDataFile = (file) => Object.hasOwn(READERS, extOf(file));

/**
 * Read the text of a data file as a table (see the README).
 * @param {string} text
 * @param {{ file: string, records?: string, title?: string }} options `file` says what kind it is by its ending
 */
export function readData(text, { file, records, title }) {
  const reader = READERS[extOf(file)];
  if (!reader) throw new DataError(`“${file}” is not a kind of file that can be shown as records. Use ${DATA_EXTENSIONS.filter((e) => e !== 'tab').map((e) => `.${e}`).join(', ')}.`);
  const table = reader(text, { file, records });
  const check = (row) => {
    if (!Number.isInteger(row) || row < 0 || row >= table.rows.length) throw new DataError('That record is not in the file any more.');
  };
  const known = (name) => {
    if (!table.columns.some((c) => c.name === name)) throw new DataError(`The file has no column “${name}”.`);
  };
  return {
    columns: table.columns,
    rows: table.rows,
    titleColumn: titleColumnOf(table.columns, title),
    /** Each gives the whole new text of the file; the table itself does not change. `null` empties a cell. */
    setCell: (row, name, value) => (check(row), known(name), table.setCell(row, name, value)),
    addRow: (values) => {
      if (table.columns.length === 0) throw new DataError('The file has no columns yet, so there is nothing to fill in. Write a first record in the file.');
      Object.keys(values).forEach(known);
      return table.addRow(values);
    },
    deleteRow: (row) => (check(row), table.deleteRow(row)),
  };
}
