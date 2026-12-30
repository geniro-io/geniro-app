import { createLiveValue, type LiveValue } from '../components/live-value';
import {
  type ComposerDraftStore,
  createComposerDraftStore,
} from './composer-draft-store';

/** A queued message as its editor needs it. */
interface EditedMessage {
  id: string;
  text: string;
}

/** The open editors of queued messages, by box: the words each one holds. */
type OpenEditors = ReadonlyMap<string, LiveValue<string>>;

interface QueuedEdits {
  store: ComposerDraftStore;
  open: LiveValue<OpenEditors>;
}

let held: QueuedEdits | null = null;

const boxOf = (owner: string, id: string): string => `${owner}:${id}`;

function wordsOf(
  store: ComposerDraftStore,
  box: string,
  text: string,
): LiveValue<string> {
  const words = createLiveValue(text);
  words.subscribe(() => {
    if (openEditors().get().get(box) === words) {
      store.drafts.set(box, { text: words.get(), images: [] });
    }
  });
  return words;
}

function edits(): QueuedEdits {
  if (held === null) {
    const store = createComposerDraftStore('queue-edits');
    held = {
      store,
      open: createLiveValue<OpenEditors>(
        new Map(
          [...store.drafts].map(([box, { text }]) => [
            box,
            wordsOf(store, box, text),
          ]),
        ),
      ),
    };
  }
  return held;
}

/**
 * Which queued messages are being edited, one value for every reader. An editor
 * with changed words stays open past its row, its thread and a reload, and its
 * message waits for as long. `owner` is the queue's: a thread's id, or
 * `<run id>:<call block id>`.
 */
export const openEditors = (): LiveValue<OpenEditors> => edits().open;

export const editorOf = (owner: string, id: string): LiveValue<string> | null =>
  openEditors().get().get(boxOf(owner, id)) ?? null;

export function openEditor(owner: string, { id, text }: EditedMessage): void {
  const { store, open } = edits();
  const box = boxOf(owner, id);
  if (!open.get().has(box)) {
    open.set((now) => new Map(now).set(box, wordsOf(store, box, text)));
  }
}

function closeBoxes(closes: (box: string) => boolean): void {
  const { store, open } = edits();
  const closed = [...open.get().keys()].filter(closes);
  if (closed.length === 0) {
    return;
  }
  for (const box of closed) {
    store.drafts.delete(box);
  }
  open.set((now) => new Map([...now].filter(([box]) => !closed.includes(box))));
}

/** Closes the editors of these messages and forgets their words. */
export function closeEditors(owner: string, ids: readonly string[]): void {
  const boxes = new Set(ids.map((id) => boxOf(owner, id)));
  closeBoxes((box) => boxes.has(box));
}

/** Closes the editors that hold nothing to lose: no words, or the message's own. */
export function closeUnchangedEditors(
  owner: string,
  messages: readonly EditedMessage[],
): void {
  closeEditors(
    owner,
    messages
      .filter(({ id, text }) => {
        const words = editorOf(owner, id)?.get();
        return words === text || words?.trim() === '';
      })
      .map(({ id }) => id),
  );
}

/** Closes the editors of the messages that left their queue. */
export function closeEditorsOfGone(
  owner: string,
  before: readonly { id: string }[],
  after: readonly { id: string }[],
): void {
  const kept = new Set(after.map(({ id }) => id));
  closeEditors(
    owner,
    before.map(({ id }) => id).filter((id) => !kept.has(id)),
  );
}

/** A deleted thread's editors go with it, its calls' included. */
export function forgetQueuedEdits(runId: string): void {
  closeBoxes((box) => box.startsWith(`${runId}:`));
}

/** Drops what is held in memory, as a reload does. */
export function dropQueuedEdits(): void {
  held = null;
}
