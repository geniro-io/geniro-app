/** A reason of the daemon's as a sentence of the page's: a capital first, a stop last. */
export function sentence(words: string): string {
  const whole = `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
  return /[.!?]$/.test(whole) ? whole : `${whole}.`;
}
