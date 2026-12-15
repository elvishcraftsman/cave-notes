export function isTocLine(line: string): boolean;
export function tocEntries<T extends { level: number }>(headings: readonly T[], own?: T | null): Array<{ heading: T; depth: number }>;
