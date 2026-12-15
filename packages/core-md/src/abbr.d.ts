export interface AbbreviationMatcher {
  terms: ReadonlyMap<string, string>;
  re: RegExp;
}
export function abbreviationLine(line: string): { term: string; meaning: string } | null;
export function abbreviationsOf(text: string): { terms: Map<string, string>; lines: number[] };
export function abbreviationMatcher(terms: ReadonlyMap<string, string>): AbbreviationMatcher | null;
export function splitAbbreviations(text: string, matcher: AbbreviationMatcher | null): Array<{ text: string; from: number; meaning?: string }>;
