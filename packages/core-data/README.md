# core-data

Reads a data file as a table, and edits it in place.

```js
import { readData } from '@cave-notes/core-data';

const t = readData(text, { file: 'books.csv' });
t.columns;              // [{ name: 'Title', type: 'string', list: false }, { name: 'Year', type: 'number', … }]
t.rows[0].cells.Year;   // [{ type: 'number', text: '1667', num: 1667 }]
t.setCell(0, 'Year', 1674); // the whole new text of the file: only that cell differs
t.addRow({ Title: 'Comus' });
t.deleteRow(3);
```

`readData` throws a `DataError` with a message a person can read. Editing never changes `t`; read the new text to go on.

- **CSV, TSV**: the separator (`,` `;` tab `|`) is found from the first line, which holds the names of the columns. An edit replaces the characters of one cell; quotes, line endings, blank lines and everything else stay.
- **JSON**: a list of objects, or an object of objects (each key becomes a `key` column). `records: 'library.books'` says where the list is when it is not at the top. Edits keep the file's formatting and comments.
- **JSON Lines**: one object to a line.
- **YAML**: as JSON. Comments are kept; the spacing may be tidied.

Nothing here reads or writes files.
