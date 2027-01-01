/**
 * Drop the oldest entries of an insertion-ordered collection past `max`: the
 * bound of every per-session and per-delegate record.
 */
export function trimOldest<K>(
  collection: Map<K, unknown> | Set<K>,
  max: number,
): void {
  while (collection.size > max) {
    const oldest = collection.keys().next();
    if (oldest.done === true) {
      break;
    }
    collection.delete(oldest.value);
  }
}
