/** An effort level as a screen writes it: the CLI's own word with a capital letter. */
export function effortWords(effort: string): string {
  return effort.charAt(0).toUpperCase() + effort.slice(1);
}
