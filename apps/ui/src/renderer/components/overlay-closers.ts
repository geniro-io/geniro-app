type Close = () => void;

interface OpenOverlay {
  close: Close;
  holdsInput: () => boolean;
}

const dismissible = new Set<OpenOverlay>();
const watchers = new Set<() => void>();

function changed(): void {
  for (const watcher of [...watchers]) {
    watcher();
  }
}

/** Calls `watcher` each time an overlay opens or closes; the result stops it. */
export function watchOverlays(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

/**
 * Registers an overlay's own close for as long as it is open; the result
 * unregisters it. `holdsInput` says whether closing it now would lose what
 * the user typed there.
 */
export function registerOverlayCloser(
  close: Close,
  holdsInput: () => boolean = () => false,
): () => void {
  const entry = { close, holdsInput };
  dismissible.add(entry);
  changed();
  return () => {
    dismissible.delete(entry);
    changed();
  };
}

/** Whether an open overlay a tab press would close holds text the user typed. */
export function overlaysHoldInput(): boolean {
  return [...dismissible].some((overlay) => overlay.holdsInput());
}

/** Closes every open overlay a tab press dismisses, each through its own close. */
export function closeOverlays(): void {
  for (const overlay of [...dismissible]) {
    overlay.close();
  }
}
