/**
 * How far a size is over its limit, so the next try cuts enough the first
 * time: `7 entries, 1 over the 6 limit`. `length` is counted the way the check
 * that refused it counts.
 */
export function overLimitBy(
  length: number,
  limit: number,
  unit = 'characters',
): string {
  return `${length} ${unit}, ${length - limit} over the ${limit} limit`;
}

/** A length refusal that names the value: `title is 134 characters, 14 over the 120 limit`. */
export function overLimit(
  label: string,
  length: number,
  limit: number,
): string {
  return `${label} is ${overLimitBy(length, limit)}`;
}
