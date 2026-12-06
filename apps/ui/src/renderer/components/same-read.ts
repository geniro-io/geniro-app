/** The held value when a fresh read holds the same data, else the fresh read. */
export function keepIfSame<T>(held: T, next: T): T {
  return JSON.stringify(held) === JSON.stringify(next) ? held : next;
}
