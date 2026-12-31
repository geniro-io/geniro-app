type Close = () => void;

/** What closing now does with the words typed into it; null where there are none. */
export type TypedWords = 'kept' | 'partly-kept' | 'lost' | null;

interface OpenOverlay {
  close: Close;
  typed: () => TypedWords;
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
 * unregisters it. `typed` says what closing it now would do with what the
 * user typed there.
 */
export function registerOverlayCloser(
  close: Close,
  typed: () => TypedWords = () => null,
): () => void {
  const entry = { close, typed };
  dismissible.add(entry);
  return () => {
    dismissible.delete(entry);
    changed();
  };
}

/**
 * Marks a field or a card that takes words, by whether it holds any now and
 * whether they are still there once its window closes. What was typed there
 * stops counting as held by its window once it says so or leaves the page.
 */
export function holdsWords(
  held: boolean,
  { kept = false }: { kept?: boolean } = {},
): { 'data-holds-words': boolean; 'data-words-kept': boolean } {
  return { 'data-holds-words': held, 'data-words-kept': kept };
}

/** What a typed field's words are held by: its marked card or itself, else the whole window. */
export function wordsHolderOf(field: Element, window: Element): Element {
  return field.closest('[data-holds-words]') ?? window;
}

function wordsOf(holder: Element): TypedWords {
  if (
    !holder.isConnected ||
    holder.getAttribute('data-holds-words') === 'false'
  ) {
    return null;
  }
  return holder.getAttribute('data-words-kept') === 'true' ? 'kept' : 'lost';
}

function together(all: readonly TypedWords[]): TypedWords {
  const some = new Set(all.filter((words) => words !== null));
  return some.size > 1 ? 'partly-kept' : (some.values().next().value ?? null);
}

/** What closing a window would do with the words typed into these holders of it. */
export function typedWordsIn(holders: Iterable<Element>): TypedWords {
  return together([...holders].map(wordsOf));
}

/** The same across every open overlay a tab press would close. */
export function overlaysTypedWords(): TypedWords {
  return together([...dismissible].map((overlay) => overlay.typed()));
}

const backQuestions = new Set<() => void>();

/** Registers a leave question a window raised over a platform Back, for as long as it is up. */
export function registerBackQuestion(withdraw: () => void): () => void {
  backQuestions.add(withdraw);
  return () => {
    backQuestions.delete(withdraw);
  };
}

/** A leave question steps aside, for a tab press that asks itself or a Back that keeps editing; true where one was up. */
export function withdrawBackQuestions(): boolean {
  const asked = [...backQuestions];
  for (const withdraw of asked) {
    withdraw();
  }
  return asked.length > 0;
}

/** Closes every open overlay a tab press dismisses, each through its own close. */
export function closeOverlays(): void {
  for (const overlay of [...dismissible]) {
    overlay.close();
  }
}
