/** Whether two plain values read the same, field for field. */
export function sameJson<T>(next: T, kept: T): boolean {
  return JSON.stringify(next) === JSON.stringify(kept);
}
