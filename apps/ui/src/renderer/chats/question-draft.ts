import { useEffect, useMemo } from 'react';

import {
  readRunRecords,
  withRunRecord,
  writeRunRecords,
} from '../command-center/run-records';
import {
  createLiveValue,
  type LiveValue,
  useLiveValue,
  useOwnLiveValue,
} from '../components/live-value';
import {
  forgetDraftImages,
  readDraftImages,
  writeDraftImages,
} from './draft-images';
import type { StagedAttachment } from './use-attachments';

/** What the user has answered on a question card and not sent yet, by question index. */
export interface QuestionDraft {
  picked: Record<number, string[]>;
  texts: Record<number, string>;
  images: StagedAttachment[];
  activeTab: number;
  /** Pictures a reload could not bring back, since they were too large to store. */
  lostImages: number;
}

interface StoredDraft {
  requestIds: string[];
  picked: Record<number, string[]>;
  texts: Record<number, string>;
  activeTab: number;
  imageCount: number;
}

interface OpenDraft {
  store: LiveValue<QuestionDraft>;
  requestIds: Set<string>;
  stored: boolean;
  /** The answers pressed for the newest request. */
  pressed: PressedAnswer | null;
}

interface PressedAnswer {
  /** The content of the first press, which may have arrived though its reply was lost. */
  first: string;
  last: string;
  /** The last press as it was sent. */
  lastAnswer: string;
}

const DRAFTS_KEY = 'geniro.questionDrafts';
const DRAFTS_KEPT = 30;

const EMPTY_DRAFT: QuestionDraft = {
  picked: {},
  texts: {},
  images: [],
  activeTab: 0,
  lostImages: 0,
};

const openDrafts = new Map<string, OpenDraft>();

// A draft another window of the app answered or cleared is gone here too, or
// its card would offer the same answer a second time.
function followOtherWindows({ key, oldValue, newValue }: StorageEvent): void {
  if (key !== DRAFTS_KEY) {
    return;
  }
  const before = storedKeys(oldValue);
  const after = storedKeys(newValue);
  for (const [id, open] of openDrafts) {
    if (
      open.stored &&
      before.has(id) &&
      !after.has(id) &&
      !changedSincePressed(open)
    ) {
      dropDraft(open);
    }
  }
}

function storedKeys(value: string | null): ReadonlySet<string> {
  try {
    return new Set(Object.keys(JSON.parse(value ?? '{}') as object));
  } catch {
    return new Set();
  }
}

function dropDraft(open: OpenDraft): void {
  open.pressed = null;
  open.requestIds.clear();
  open.store.set(EMPTY_DRAFT);
}

function isRecordOf(value: unknown, holds: (entry: unknown) => boolean) {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(holds)
  );
}

const isText = (value: unknown): value is string => typeof value === 'string';

const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isText);

function isStoredDraft(value: unknown): value is StoredDraft {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const draft = value as Record<string, unknown>;
  return (
    isTexts(draft.requestIds) &&
    isRecordOf(draft.picked, isTexts) &&
    isRecordOf(draft.texts, isText) &&
    Number.isInteger(draft.activeTab) &&
    Number.isInteger(draft.imageCount)
  );
}

function isEmpty(draft: QuestionDraft): boolean {
  return (
    draft.images.length === 0 &&
    draft.lostImages === 0 &&
    Object.values(draft.texts).every((text) => text === '') &&
    Object.values(draft.picked).every((labels) => labels.length === 0)
  );
}

function withoutRecord<T>(
  records: Readonly<Record<string, T>>,
  dropped: (key: string) => boolean,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(records).filter(([key]) => !dropped(key)),
  );
}

function persist(key: string, open: OpenDraft): void {
  if (!open.stored) {
    return;
  }
  const draft = open.store.get();
  const records = readRunRecords(DRAFTS_KEY, isStoredDraft);
  if (isEmpty(draft)) {
    if (key in records) {
      writeRunRecords(
        DRAFTS_KEY,
        withoutRecord(records, (id) => id === key),
      );
    }
    return;
  }
  writeRunRecords(
    DRAFTS_KEY,
    withRunRecord(
      records,
      key,
      {
        requestIds: [...open.requestIds],
        picked: draft.picked,
        texts: draft.texts,
        activeTab: draft.activeTab,
        imageCount: draft.images.length || draft.lostImages,
      },
      DRAFTS_KEPT,
    ),
  );
}

function openDraftOf(key: string, stored: boolean): OpenDraft {
  const known = openDrafts.get(key);
  if (known !== undefined) {
    return known;
  }
  const saved = stored
    ? readRunRecords(DRAFTS_KEY, isStoredDraft)[key]
    : undefined;
  const images =
    saved === undefined || saved.imageCount === 0 ? [] : readDraftImages(key);
  const open: OpenDraft = {
    store: createLiveValue<QuestionDraft>(
      saved === undefined
        ? EMPTY_DRAFT
        : {
            picked: saved.picked,
            texts: saved.texts,
            images,
            activeTab: saved.activeTab,
            lostImages: saved.imageCount - images.length,
          },
    ),
    requestIds: new Set(saved?.requestIds),
    stored,
    pressed: null,
  };
  let writtenImages = images;
  open.store.subscribe(() => {
    const { images: current } = open.store.get();
    if (stored && current !== writtenImages) {
      writtenImages = current;
      writeDraftImages(key, current);
    }
    persist(key, open);
  });
  openDrafts.set(key, open);
  window.addEventListener('storage', followOtherWindows);
  return open;
}

function noteRequest(open: OpenDraft, requestId: string): void {
  if (!open.requestIds.has(requestId)) {
    open.requestIds.add(requestId);
    open.pressed = null;
    // A new value, so a closed card that held this answer hears it has moved.
    open.store.set((draft) => ({ ...draft }));
  }
}

const contentOf = ({ picked, texts, images }: QuestionDraft): string =>
  JSON.stringify([picked, texts, images.map((image) => image.key)]);

function changedSincePressed({ stored, store, pressed }: OpenDraft): boolean {
  return (
    stored &&
    pressed !== null &&
    !isEmpty(store.get()) &&
    contentOf(store.get()) !== pressed.first
  );
}

/** Whether `recorded` is this answer, on its own or with the note about pictures sent beside it. */
const isRecordOfAnswer = (recorded: string, answer: string): boolean =>
  recorded.trim() === answer.trim() || recorded.startsWith(`${answer}\n(`);

/** Whether the draft was changed into another answer than the one its thread recorded; null, it recorded no words. */
function outlives(open: OpenDraft, recorded: string | null): boolean {
  const { pressed } = open;
  return (
    recorded !== null &&
    pressed !== null &&
    changedSincePressed(open) &&
    !(
      contentOf(open.store.get()) === pressed.last &&
      isRecordOfAnswer(recorded, pressed.lastAnswer)
    )
  );
}

const openDraftFor = (
  runId: string,
  requestId: string,
): OpenDraft | undefined =>
  [...openDrafts].find(
    ([key, open]) =>
      key.startsWith(`${runId}:`) && open.requestIds.has(requestId),
  )?.[1];

/** The card's answer is on its way as `answer`; null when the user skips the question and drops it. */
export function notePressedAnswer(
  runId: string,
  requestId: string,
  answer: string | null,
): void {
  const open = openDraftFor(runId, requestId);
  if (open === undefined) {
    return;
  }
  const last = contentOf(open.store.get());
  open.pressed =
    answer === null
      ? null
      : { first: open.pressed?.first ?? last, last, lastAnswer: answer };
}

/** Whether a card holds an answer the user changed after pressing it, and `recorded` is not that one. */
export function holdsChangedAnswer(
  runId: string,
  requestId: string,
  recorded: string | null,
): boolean {
  const open = openDraftFor(runId, requestId);
  return open !== undefined && outlives(open, recorded);
}

function settleRequest(
  key: string,
  stored: boolean,
  requestId: string,
  recorded: string | null,
): void {
  if (
    !openDrafts.has(key) &&
    !(key in readRunRecords(DRAFTS_KEY, isStoredDraft))
  ) {
    return;
  }
  const open = openDraftOf(key, stored);
  if (open.requestIds.has(requestId) && !outlives(open, recorded)) {
    dropDraft(open);
  }
}

/** Drops the answer to `requestId` once the daemon has it, for a surface whose card leaves before it could show the verdict, or once the user is done with it. */
export function settleQuestionDraft(runId: string, requestId: string): void {
  const open = openDraftFor(runId, requestId);
  if (open !== undefined) {
    dropDraft(open);
  }
}

/** One question's answer as it is sent: the labels picked, then the words typed. */
export function joinParts(parts: string[]): string {
  return parts.filter((part) => part.length > 0).join(', ');
}

/** The pictures pasted into one question of a card. */
export function imagesOfQuestion(
  images: readonly StagedAttachment[],
  questionCount: number,
  index: number,
): StagedAttachment[] {
  return images.filter(
    (image) => (image.owner ?? 0) === (questionCount > 1 ? index : 0),
  );
}

/** Drop every unsent answer of a thread that no longer exists. */
export function forgetQuestionDrafts(runId: string): void {
  const ofThread = (key: string): boolean => key.startsWith(`${runId}:`);
  for (const key of [...openDrafts.keys()].filter(ofThread)) {
    openDrafts.delete(key);
  }
  const records = readRunRecords(
    DRAFTS_KEY,
    (value): value is unknown => value !== undefined,
  );
  if (Object.keys(records).some(ofThread)) {
    writeRunRecords(DRAFTS_KEY, withoutRecord(records, ofThread));
  }
  forgetDraftImages(ofThread);
}

function draftKeyOf(runId: string, questions: readonly unknown[]): string {
  return `${runId}:${JSON.stringify(questions)}`;
}

/**
 * Moves pictures that went out with a refused answer from outside its card onto
 * the answer the card still holds, under its last question. False when no answer
 * is held for this request, or one is never sent on (a secret question): the
 * pictures then stay where they were.
 */
export function addToHeldAnswer({
  runId,
  requestId,
  questions,
  images,
}: {
  runId: string;
  requestId: string;
  questions: readonly { secret: boolean }[];
  images: readonly StagedAttachment[];
}): boolean {
  const open = questions.some((question) => question.secret)
    ? undefined
    : openDrafts.get(draftKeyOf(runId, questions));
  if (open === undefined || [...open.requestIds].at(-1) !== requestId) {
    return false;
  }
  const owner = questions.length - 1;
  open.store.set((draft) => ({
    ...draft,
    images: [...draft.images, ...images.map((image) => ({ ...image, owner }))],
  }));
  return true;
}

/** Marks `label` as the pick of a thread's one question, unless an answer to it was already begun. */
export function markOption(
  runId: string,
  questions: readonly { secret: boolean }[],
  label: string,
): void {
  const { store } = openDraftOf(
    draftKeyOf(runId, questions),
    !questions.some((question) => question.secret),
  );
  if (isEmpty(store.get())) {
    store.set((draft) => ({ ...draft, picked: { 0: [label] } }));
  }
}

/**
 * The answer a closed question left unsent, or null once it holds none. The same
 * questions asked again take it along, so only the newest request shown for it
 * still has it. A card with a secret question has none: it would be written into
 * the thread.
 */
export function useHeldAnswer({
  runId,
  requestId,
  questions,
}: {
  runId: string | null;
  requestId: string | null;
  questions: readonly { secret: boolean }[];
}): {
  draft: QuestionDraft;
  /** The answer as it stands at a press; null once it was sent or dropped. */
  current: () => QuestionDraft | null;
  drop: () => void;
} | null {
  const none = useOwnLiveValue<QuestionDraft>(EMPTY_DRAFT);
  const key =
    runId === null || questions.some((question) => question.secret)
      ? null
      : draftKeyOf(runId, questions);
  const open = useMemo(
    () =>
      key !== null &&
      (openDrafts.has(key) || key in readRunRecords(DRAFTS_KEY, isStoredDraft))
        ? openDraftOf(key, true)
        : null,
    [key],
  );
  useLiveValue(open?.store ?? none);
  if (open === null) {
    return null;
  }
  const current = (): QuestionDraft | null =>
    [...open.requestIds].at(-1) === requestId && !isEmpty(open.store.get())
      ? open.store.get()
      : null;
  const draft = current();
  return draft === null
    ? null
    : {
        draft,
        current,
        drop: () => {
          if (current() !== null) {
            dropDraft(open);
          }
        },
      };
}

/**
 * The unsent answer to these questions in this thread. Keyed by what is asked
 * rather than by the request, so every surface drawing the card, and the same
 * questions asked again after a restart, hold one answer. Only a verdict on a
 * request it was shown for ends it; a request that merely expired does not.
 */
export function useQuestionDraft({
  runId,
  requestId,
  questions,
  verdict,
  answer,
  expired,
}: {
  runId: string | null;
  requestId: string | null;
  questions: readonly { secret: boolean }[];
  verdict: boolean | null;
  /** The words the verdict recorded. */
  answer: string | null;
  expired: boolean;
}): LiveValue<QuestionDraft> {
  const own = useOwnLiveValue<QuestionDraft>(EMPTY_DRAFT);
  const key =
    runId === null || requestId === null ? null : draftKeyOf(runId, questions);
  const stored = !questions.some((question) => question.secret);
  useEffect(() => {
    if (key === null || requestId === null) {
      return;
    }
    if (verdict !== null) {
      settleRequest(key, stored, requestId, answer);
    } else if (!expired) {
      noteRequest(openDraftOf(key, stored), requestId);
    }
  }, [key, stored, requestId, verdict, answer, expired]);
  return key === null || verdict !== null || expired
    ? own
    : openDraftOf(key, stored).store;
}
