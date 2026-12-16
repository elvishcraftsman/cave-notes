export function isTocLine(line: string): boolean;
export function tocLevels(line: string): number | null;
export function hasTocLine(text: string): boolean;
export function tocEntries<T extends { level: number }>(headings: readonly T[], own?: T | null, levels?: number | null): Array<{ heading: T; depth: number }>;
