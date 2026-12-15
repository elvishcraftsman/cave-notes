export class DataError extends Error {}
export type DataType = 'string' | 'number' | 'date' | 'bool';
export interface DataColumn {
  name: string;
  type: DataType;
  list: boolean;
  /** why this column cannot be changed, when it cannot */
  fixed?: string;
}
export interface DataCell { type: DataType; text: string; num: number | null }
export type DataValue = string | number | boolean | string[] | null;
export interface DataTable {
  columns: DataColumn[];
  rows: Array<{ cells: Record<string, DataCell[]> }>;
  titleColumn: string | null;
  setCell(row: number, column: string, value: DataValue): string;
  addRow(values: Record<string, DataValue>): string;
  deleteRow(row: number): string;
}
export const DATA_EXTENSIONS: string[];
export function isDataFile(file: string): boolean;
export function readData(text: string, options: { file: string; records?: string; title?: string }): DataTable;
export function columnKey(name: string): string;
export function dateOf(text: string): number | null;
export function numberOf(text: string): number | null;
export function separatorOf(text: string, file?: string): string;
export function scanCsv(text: string, sep: string): Array<{ from: number; end: number; to: number; fields: Array<{ from: number; to: number; value: string; quoted: boolean }> }>;
