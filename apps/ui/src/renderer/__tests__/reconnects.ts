/** The daemon client's reconnect events, raised by a spec: `back()` is the daemon answering again. */
export function stubReconnects(): {
  onReconnect: (listener: () => void) => () => void;
  back: () => void;
} {
  const listeners = new Set<() => void>();
  return {
    onReconnect: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    back: () => {
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}
