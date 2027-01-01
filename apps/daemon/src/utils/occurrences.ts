/** How many times `part` occurs in `text`, without overlapping. */
export function occurrences(text: string, part: string): number {
  let count = 0;
  for (
    let at = text.indexOf(part);
    at !== -1;
    at = text.indexOf(part, at + part.length)
  ) {
    count += 1;
  }
  return count;
}
