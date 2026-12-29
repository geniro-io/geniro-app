/**
 * What a page read last, held for the daemon it read it from, so that the next
 * visit opens on it instead of on nothing while it is read again.
 */
export function lastRead<Value>(): {
  get: (source: object | null) => Value | null;
  keep: (source: object | null, value: Value) => void;
} {
  const held = new WeakMap<object, Value>();
  return {
    get: (source) => (source === null ? null : (held.get(source) ?? null)),
    keep: (source, value) => {
      if (source !== null) {
        held.set(source, value);
      }
    },
  };
}
