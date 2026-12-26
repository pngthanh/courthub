/**
 * `%text%` for LIKE/ILIKE with the wildcards of the text escaped: a search for "C_1" finds the
 * literal "C_1", not "CA1". The pattern is always passed as a query parameter, never spliced
 * into SQL text.
 */
export function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}
