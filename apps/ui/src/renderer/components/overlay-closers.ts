type Close = () => void;

const dismissible = new Set<Close>();

/** Registers an overlay's own close for as long as it is open; the result unregisters it. */
export function registerOverlayCloser(close: Close): () => void {
  dismissible.add(close);
  return () => {
    dismissible.delete(close);
  };
}

/** Closes every open overlay a tab press dismisses, each through its own close. */
export function closeOverlays(): void {
  for (const close of [...dismissible]) {
    close();
  }
}
