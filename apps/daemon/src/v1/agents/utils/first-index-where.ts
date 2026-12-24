/**
 * The first index below `length` that passes, or `length` when none does. The
 * indexes that pass must follow every one that does not.
 */
export function firstIndexWhere(
  length: number,
  passes: (index: number) => boolean,
): number {
  let low = 0;
  let high = length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (passes(mid)) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }
  return low;
}
