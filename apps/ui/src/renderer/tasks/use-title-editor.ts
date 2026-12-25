import { useRef, useState } from 'react';

import { type LiveValue, useOwnLiveValue } from '../components/live-value';
import { KeptMap } from '../kept-map';
import { usePageLeaving } from '../use-page-leaving';
import type { EditAnswer } from './use-description-editor';

/** Typed titles the daemon has not taken, by card: a card opens on its own again. */
export const titleDrafts = new KeptMap(
  'geniro.titleDrafts',
  (value: unknown): value is string => typeof value === 'string',
);

/** `unsaved`: the typed title is not on the card, and waits in its field for the user. */
type TitleField = 'closed' | 'typing' | 'unsaved';

export interface TitleEditor {
  field: TitleField;
  text: LiveValue<string>;
  start: () => void;
  /** Focus left the field: writes what was typed, unless it was refused as it stands. */
  leave: () => void;
  /** The user's own press: writes the text, a refused one again too. */
  save: () => void;
  cancel: () => void;
}

export function useTitleEditor({
  taskId,
  saved,
  onSave,
  onLetGo,
}: {
  taskId: string;
  /** The card's title as the board shows it. */
  saved: string;
  onSave: (title: string) => Promise<EditAnswer> | void;
  /** A title that could not be saved was given up: what was said about it is stale. */
  onLetGo: () => void;
}): TitleEditor {
  const [left] = useState(() => titleDrafts.get(taskId) ?? null);
  const fieldRef = useRef<TitleField>(left === null ? 'closed' : 'unsaved');
  const [field, setField] = useState(fieldRef.current);
  const show = (next: TitleField): void => {
    fieldRef.current = next;
    setField(next);
  };
  const text = useOwnLiveValue(left ?? saved);
  const before = useRef(saved);
  const lastWrite = useRef(0);

  const typed = (): string => text.get().trim();
  const nothingToSave = (): boolean =>
    ['', before.current, saved].includes(typed());

  const cancel = (): void => {
    show('closed');
    if (titleDrafts.delete(taskId)) {
      onLetGo();
    }
  };

  const save = (): void => {
    if (fieldRef.current === 'closed') {
      return;
    }
    if (nothingToSave()) {
      cancel();
      return;
    }
    const title = typed();
    const from = before.current;
    lastWrite.current += 1;
    const id = lastWrite.current;
    titleDrafts.delete(taskId);
    show('closed');
    void Promise.resolve(onSave(title)).then((answer) => {
      if (
        id !== lastWrite.current ||
        answer === undefined ||
        answer === 'saved'
      ) {
        return;
      }
      titleDrafts.set(taskId, title);
      before.current = from;
      if (fieldRef.current === 'closed') {
        text.set(title);
        show('unsaved');
      }
    });
  };

  const start = (): void => {
    before.current = saved;
    text.set(saved);
    show('typing');
  };

  const leave = (): void => {
    if (
      fieldRef.current === 'unsaved' &&
      !nothingToSave() &&
      typed() === titleDrafts.get(taskId)
    ) {
      return;
    }
    save();
  };

  usePageLeaving(() => {
    if (fieldRef.current !== 'closed' && !nothingToSave()) {
      titleDrafts.set(taskId, typed());
    }
  });

  return { field, text, start, leave, save, cancel };
}
