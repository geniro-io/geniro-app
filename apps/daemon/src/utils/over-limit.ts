/**
 * A length refusal that says how long the value is and how far over its limit,
 * so the next try cuts enough the first time. `length` is counted the way the
 * check that refused it counts.
 */
export function overLimit(
  label: string,
  length: number,
  limit: number,
): string {
  return `${label} is ${length} characters, ${length - limit} over the ${limit} limit`;
}
