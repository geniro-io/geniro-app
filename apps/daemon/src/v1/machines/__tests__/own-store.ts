/** A fake of memory or knowledge on a computer that keeps no other Geniro's. */
export function ownStore<T extends object>(store: T) {
  return Object.assign(store, {
    at: () => store,
    ofRun: () => store,
    isOnFor: () => (store as { enabled?: boolean }).enabled !== false,
  });
}
