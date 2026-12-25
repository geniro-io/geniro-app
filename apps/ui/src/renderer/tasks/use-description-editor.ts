import { useEffect, useRef, useState } from 'react';

import { type LiveValue, useOwnLiveValue } from '../components/live-value';
import { useLatestCallback } from '../components/use-latest-callback';
import { KeptMap } from '../kept-map';

/** TWIN: TASK_TITLE_MAX and TASK_DESCRIPTION_MAX in apps/daemon/src/v1/tasks/tasks.types.ts. */
export const TASK_TITLE_MAX = 200;
export const TASK_DESCRIPTION_MAX = 20_000;

/** How many characters a description is over what the daemon stores; 0 while it fits. */
export function descriptionOverLimit(text: string): number {
  return Math.max(0, text.length - TASK_DESCRIPTION_MAX);
}

/** Why typed text is not on the card: the write was refused, or someone else changed the card meanwhile. */
export type DescriptionTrouble = 'refused' | 'changed';

/** How a card's edit ended; `changed` when the text it was typed over is no longer the card's. */
export type EditAnswer = 'saved' | DescriptionTrouble;

interface DescriptionDraft {
  text: string;
  /** The saved text the typing started from. */
  base: string;
  trouble: DescriptionTrouble;
}

const isDraft = (value: unknown): value is DescriptionDraft =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as DescriptionDraft).text === 'string' &&
  typeof (value as DescriptionDraft).base === 'string' &&
  ['refused', 'changed'].includes((value as DescriptionDraft).trouble);

/** Titles the daemon refused, by card, kept as the description drafts are. */
export const titleDrafts = new KeptMap(
  'geniro.titleDrafts',
  (value: unknown): value is string => typeof value === 'string',
);

/** Typed descriptions the daemon has not taken, by card: a closed card opens on its own again. */
export const descriptionDrafts = new KeptMap(
  'geniro.descriptionDrafts',
  isDraft,
);

export interface DescriptionEditor {
  editing: boolean;
  text: LiveValue<string>;
  trouble: DescriptionTrouble | null;
  start: () => void;
  cancel: () => void;
  /** The user's own press: writes the text, over someone else's change once they were told of it. */
  save: () => void;
  /** Focus left the field: writes what was typed, unless it waits for the user's press. */
  leave: () => void;
  /** Puts the card's present text in the field in place of what was typed. */
  takeSaved: () => void;
  /** Writes in a reference that was ready only after its field was gone; `before` is the text it follows. */
  placeLate: (reference: string, before: string) => Promise<void>;
}

function withReference(
  text: string,
  reference: string,
  before: string,
): string {
  if (text.startsWith(before)) {
    return before + reference + text.slice(before.length);
  }
  return text === '' ? reference : `${text}\n\n${reference}`;
}

/**
 * A card's description while it is edited. What was typed is let go only once
 * the daemon has it: a refused write opens the editor again with the text, and
 * a card closed first keeps it in {@link descriptionDrafts}.
 */
export function useDescriptionEditor({
  taskId,
  saved,
  onSave,
  onLetGo,
  readSaved,
}: {
  taskId: string;
  /** The card's description as the board shows it. */
  saved: string;
  /** `expected` is the saved text the typing started from. */
  onSave: (description: string, expected: string) => Promise<EditAnswer> | void;
  /** Text that could not be saved was given up: what was said about it is stale. */
  onLetGo: () => void;
  /** The description as the daemon holds it now. */
  readSaved: () => Promise<string>;
}): DescriptionEditor {
  const [left] = useState(() => descriptionDrafts.get(taskId) ?? null);
  const [editing, setEditing] = useState(left !== null);
  const editingRef = useRef(editing);
  const setOpen = (open: boolean): void => {
    editingRef.current = open;
    setEditing(open);
  };
  const [trouble, setTrouble] = useState<DescriptionTrouble | null>(
    left?.trouble ?? null,
  );
  const text = useOwnLiveValue(left?.text ?? saved);
  const base = useRef(left?.base ?? saved);
  const mounted = useRef(true);
  const cancelled = useRef(false);
  const lastWrite = useRef<{ id: number; done: Promise<void> }>({
    id: 0,
    done: Promise.resolve(),
  });

  const close = (): void => {
    descriptionDrafts.delete(taskId);
    setOpen(false);
    setTrouble(null);
  };

  const settle = useLatestCallback(
    (id: number, draft: DescriptionDraft, answer: EditAnswer): void => {
      if (id !== lastWrite.current.id) {
        return;
      }
      if (answer === 'saved') {
        descriptionDrafts.delete(taskId);
        return;
      }
      descriptionDrafts.set(taskId, { ...draft, trouble: answer });
      base.current = draft.base;
      setTrouble(answer);
      if (!editingRef.current) {
        text.set(draft.text);
        setOpen(true);
      }
    },
    [],
  );

  const write = (typed: string): void => {
    const draft: DescriptionDraft = {
      text: typed,
      base: base.current,
      trouble: 'refused',
    };
    const id = lastWrite.current.id + 1;
    close();
    const answer = onSave(typed, draft.base);
    lastWrite.current = {
      id,
      done: Promise.resolve(answer).then((ended) =>
        settle(id, draft, ended ?? 'saved'),
      ),
    };
  };

  const nothingToSave = (): boolean =>
    text.get() === base.current || text.get() === saved;

  const start = (): void => {
    const draft = descriptionDrafts.get(taskId);
    cancelled.current = false;
    text.set(draft?.text ?? saved);
    base.current = draft?.base ?? saved;
    setTrouble(draft?.trouble ?? null);
    setOpen(true);
  };

  const cancel = (): void => {
    cancelled.current = true;
    if (trouble !== null) {
      onLetGo();
    }
    text.set(saved);
    close();
  };

  const takeSaved = (): void => {
    descriptionDrafts.delete(taskId);
    base.current = saved;
    text.set(saved);
    setTrouble(null);
    onLetGo();
  };

  const save = (): void => {
    if (nothingToSave()) {
      close();
      return;
    }
    if (saved !== base.current && trouble !== 'changed') {
      setTrouble('changed');
      return;
    }
    base.current = saved;
    write(text.get());
  };

  const leave = (): void => {
    if (!editingRef.current) {
      return;
    }
    if (nothingToSave()) {
      close();
    } else if (trouble === null && descriptionOverLimit(text.get()) === 0) {
      save();
    }
  };

  const leaveForGood = useLatestCallback((): void => {
    if (!editingRef.current) {
      return;
    }
    const typed = text.get();
    if (nothingToSave()) {
      close();
    } else if (descriptionOverLimit(typed) === 0) {
      write(typed);
    } else {
      descriptionDrafts.set(taskId, {
        text: typed,
        base: base.current,
        trouble: trouble ?? 'refused',
      });
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      leaveForGood();
    };
  }, [leaveForGood]);

  // A reload or a quit unmounts nothing, so what is being typed is kept here.
  const keepTyped = useLatestCallback((): void => {
    if (editingRef.current && !nothingToSave()) {
      descriptionDrafts.set(taskId, {
        text: text.get(),
        base: base.current,
        trouble: trouble ?? 'refused',
      });
    }
  }, []);
  useEffect(() => {
    window.addEventListener('pagehide', keepTyped);
    return () => window.removeEventListener('pagehide', keepTyped);
  }, [keepTyped]);

  const landLate = useLatestCallback(
    (reference: string, before: string, stored: string | null): void => {
      if (mounted.current && editingRef.current) {
        text.set((typed) => withReference(typed, reference, before));
        return;
      }
      const draft = descriptionDrafts.get(taskId);
      if (draft !== undefined) {
        descriptionDrafts.set(taskId, {
          ...draft,
          text: withReference(draft.text, reference, before),
        });
        return;
      }
      base.current = stored ?? text.get();
      write(withReference(base.current, reference, before));
    },
    [],
  );
  const placeLate = useLatestCallback(
    async (reference: string, before: string): Promise<void> => {
      if (cancelled.current) {
        return;
      }
      if (mounted.current && editingRef.current) {
        landLate(reference, before, null);
        return;
      }
      await lastWrite.current.done;
      landLate(reference, before, await readSaved().catch(() => null));
    },
    [landLate],
  );

  return {
    editing,
    text,
    trouble,
    start,
    cancel,
    save,
    leave,
    takeSaved,
    placeLate,
  };
}
