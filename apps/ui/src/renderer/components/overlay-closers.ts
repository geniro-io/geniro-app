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

/** Calls `watcher` each time an overlay closes; the result stops it. */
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
  return () => {
    dismissible.delete(entry);
    changed();
  };
}

/**
 * Marks a field or a card that takes words to send, by whether it holds any
 * now. What was typed there stops counting as held by its window once it says
 * so or leaves the page.
 */
export function holdsWords(held: boolean): { 'data-holds-words': boolean } {
  return { 'data-holds-words': held };
}

/** What a typed field's words are held by: its marked card or itself, else the whole window. */
export function wordsHolderOf(field: Element, window: Element): Element {
  return field.closest('[data-holds-words]') ?? window;
}

export function stillHoldsWords(holder: Element): boolean {
  return (
    holder.isConnected && holder.getAttribute('data-holds-words') !== 'false'
  );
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
