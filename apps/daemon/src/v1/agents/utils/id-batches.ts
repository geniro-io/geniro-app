/** Ids per `IN (…)` query — far inside SQLite's bound-variable cap. */
export const ID_BATCH = 500;

/** `ids` cut into windows of `size`, one `IN` query each. */
export function idBatches<T>(ids: readonly T[], size = ID_BATCH): T[][] {
  const batches: T[][] = [];
  for (let at = 0; at < ids.length; at += size) {
    batches.push(ids.slice(at, at + size));
  }
  return batches;
}
