import { useEffect } from 'react';

import {
  readRunRecords,
  withRunRecord,
  writeRunRecords,
} from '../command-center/run-records';
import {
  createLiveValue,
  type LiveValue,
  useOwnLiveValue,
} from '../components/live-value';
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
}

const DRAFTS_KEY = 'geniro.questionDrafts';
const IMAGES_KEY = 'geniro.questionDraftImages';
const DRAFTS_KEPT = 30;
const IMAGE_CHARS_KEPT = 2_000_000;

const EMPTY_DRAFT: QuestionDraft = {
  picked: {},
  texts: {},
  images: [],
  activeTab: 0,
  lostImages: 0,
};

const openDrafts = new Map<string, OpenDraft>();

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

const isImages = (value: unknown): value is StagedAttachment[] =>
  Array.isArray(value) &&
  value.every(
    (image) =>
      typeof image === 'object' &&
      image !== null &&
      isText((image as StagedAttachment).key) &&
      isText((image as StagedAttachment).data),
  );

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

const imageChars = (images: readonly StagedAttachment[]): number =>
  images.reduce((total, image) => total + JSON.stringify(image).length, 0);

function writeImages(key: string, images: StagedAttachment[]): void {
  const others = withoutRecord(
    readRunRecords(IMAGES_KEY, isImages),
    (id) => id === key,
  );
  const newestFirst = Object.entries(others).reverse();
  if (images.length > 0) {
    newestFirst.unshift([key, images]);
  }
  let left = IMAGE_CHARS_KEPT;
  const kept = newestFirst.filter(([, entry]) => {
    const chars = imageChars(entry);
    if (chars > left) {
      return false;
    }
    left -= chars;
    return true;
  });
  writeRunRecords(IMAGES_KEY, Object.fromEntries(kept.reverse()));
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
    saved === undefined || saved.imageCount === 0
      ? []
      : (readRunRecords(IMAGES_KEY, isImages)[key] ?? []);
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
  };
  let writtenImages = images;
  open.store.subscribe(() => {
    const { images: current } = open.store.get();
    if (stored && current !== writtenImages) {
      writtenImages = current;
      writeImages(key, current);
    }
    persist(key, open);
  });
  openDrafts.set(key, open);
  return open;
}

function noteRequest(key: string, open: OpenDraft, requestId: string): void {
  if (!open.requestIds.has(requestId)) {
    open.requestIds.add(requestId);
    persist(key, open);
  }
}

function settleRequest(key: string, stored: boolean, requestId: string): void {
  if (
    !openDrafts.has(key) &&
    !(key in readRunRecords(DRAFTS_KEY, isStoredDraft))
  ) {
    return;
  }
  const open = openDraftOf(key, stored);
  if (open.requestIds.has(requestId)) {
    open.requestIds.clear();
    open.store.set(EMPTY_DRAFT);
  }
}

/** Drop every unsent answer of a thread that no longer exists. */
export function forgetQuestionDrafts(runId: string): void {
  const ofThread = (key: string): boolean => key.startsWith(`${runId}:`);
  for (const key of [...openDrafts.keys()].filter(ofThread)) {
    openDrafts.delete(key);
  }
  for (const storageKey of [DRAFTS_KEY, IMAGES_KEY]) {
    const records = readRunRecords(
      storageKey,
      (value): value is unknown => value !== undefined,
    );
    if (Object.keys(records).some(ofThread)) {
      writeRunRecords(storageKey, withoutRecord(records, ofThread));
    }
  }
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
  expired,
}: {
  runId: string | null;
  requestId: string | null;
  questions: readonly { secret: boolean }[];
  verdict: boolean | null;
  expired: boolean;
}): LiveValue<QuestionDraft> {
  const own = useOwnLiveValue<QuestionDraft>(EMPTY_DRAFT);
  const key =
    runId === null || requestId === null
      ? null
      : `${runId}:${JSON.stringify(questions)}`;
  const stored = !questions.some((question) => question.secret);
  useEffect(() => {
    if (key === null || requestId === null) {
      return;
    }
    if (verdict !== null) {
      settleRequest(key, stored, requestId);
    } else if (!expired) {
      noteRequest(key, openDraftOf(key, stored), requestId);
    }
  }, [key, stored, requestId, verdict, expired]);
  return key === null || verdict !== null || expired
    ? own
    : openDraftOf(key, stored).store;
}
