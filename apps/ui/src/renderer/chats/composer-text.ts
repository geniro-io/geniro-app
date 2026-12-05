import {
  createLiveValue,
  type LiveValue,
  useLiveValue,
  useLiveValueFact,
} from './live-value';

/**
 * The chat screen's composer text, held outside React state.
 *
 * As state on the screen, every keystroke re-rendered the header, the
 * transcript list and the agents panel to draw one character — on a phone, a
 * visible lag per key on a long thread. The textarea subscribes to the whole
 * text; the screen subscribes only to the facts it draws from it
 * ({@link useComposerTextFact}), which change a few times per message.
 */
export type ComposerText = LiveValue<string>;

export function createComposerText(initial = ''): ComposerText {
  return createLiveValue(initial);
}

/** The whole text, for the field that edits it. */
export function useComposerTextValue(store: ComposerText): string {
  return useLiveValue(store);
}

/**
 * One fact read off the text: the caller re-renders only when it changes, so
 * `read` must answer a primitive (or a value it keeps stable).
 */
export function useComposerTextFact<T>(
  store: ComposerText,
  read: (text: string) => T,
): T {
  return useLiveValueFact(store, read);
}
