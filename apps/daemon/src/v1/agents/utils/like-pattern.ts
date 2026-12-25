/** A `LIKE … ESCAPE '\'` pattern that finds `text` as typed, never as wildcards. */
export function likeContainsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`;
}
