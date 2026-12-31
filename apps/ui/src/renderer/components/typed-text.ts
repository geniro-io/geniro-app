/** Whether a field holds words of the user's: something there, and not what the window offered. */
export function isTypedText(value: string, offered = ''): boolean {
  const words = value.trim();
  return words !== '' && words !== offered.trim();
}

/** A form that keeps its own words, asked by its window for `Dialog`'s `holdsText`. */
export interface HeldText {
  holdsText: () => boolean;
}
