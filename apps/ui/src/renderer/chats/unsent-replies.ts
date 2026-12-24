import {
  readRunRecords,
  type RunRecords,
  withRunRecord,
} from '../command-center/run-records';
import { randomId } from '../random-id';
import type { StagedAttachment } from './use-attachments';

/** A card's Reply pressed and not yet in its thread, kept on this device so a reload loses neither it nor why. */
export interface UnsentReply {
  clientMessageId: string;
  /** What went out: the same content goes again under the same id. */
  text: string;
  pictureKeys: readonly string[];
  /** Why its card lists it; null while a first send is out, and once dismissed. */
  reason: string | null;
  /** A send is on its way, so a reload cuts it off. */
  out: boolean;
  pictures: StagedAttachment[];
  /** How many pictures storage had no room for, known only after a reload. */
  picturesNotKept: number;
}

export const REPLY_CUT_OFF =
  'The page reloaded before this reply was confirmed. Retry sends it once, even if it already got through.';

const STORE_KEY = 'geniro.threadUnsentReplies';
const REPLIES_KEPT = 20;
/** Base64 characters one reply may put into storage, which every draft and queue shares. */
const PICTURES_KEPT_CHARS = 2_000_000;

type StoredPicture = Pick<
  StagedAttachment,
  'key' | 'mediaType' | 'data' | 'name'
>;
type StoredReply = Omit<UnsentReply, 'pictures'> & {
  pictures: StoredPicture[];
};

function isStoredReply(value: unknown): value is StoredReply {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const reply = value as Partial<StoredReply>;
  return (
    typeof reply.clientMessageId === 'string' &&
    typeof reply.text === 'string' &&
    Array.isArray(reply.pictureKeys) &&
    (reply.reason === null || typeof reply.reason === 'string') &&
    typeof reply.out === 'boolean' &&
    Array.isArray(reply.pictures) &&
    typeof reply.picturesNotKept === 'number'
  );
}

function restored(reply: StoredReply): UnsentReply {
  return {
    ...reply,
    reason: reply.out ? REPLY_CUT_OFF : reply.reason,
    out: false,
    pictures: reply.pictures.map((picture) => ({
      ...picture,
      preview: `data:${picture.mediaType};base64,${picture.data}`,
      owner: null,
    })),
  };
}

function stored(reply: UnsentReply, withPictures: boolean): StoredReply {
  const size = reply.pictures.reduce((sum, { data }) => sum + data.length, 0);
  const fits = withPictures && size <= PICTURES_KEPT_CHARS;
  return {
    ...reply,
    pictures: fits
      ? reply.pictures.map(({ key, mediaType, data, name }) => ({
          key,
          mediaType,
          data,
          name,
        }))
      : [],
    picturesNotKept: reply.picturesNotKept + (fits ? 0 : reply.pictures.length),
  };
}

let replies: RunRecords<UnsentReply> = Object.fromEntries(
  Object.entries(readRunRecords(STORE_KEY, isStoredReply)).map(
    ([runId, reply]) => [runId, restored(reply)],
  ),
);

function reasonsOf(
  records: RunRecords<UnsentReply>,
): ReadonlyMap<string, string> {
  return new Map(
    Object.entries(records).flatMap(([runId, { reason }]) =>
      reason === null ? [] : [[runId, reason]],
    ),
  );
}

let reasons = reasonsOf(replies);
const listeners = new Set<() => void>();

function persist(): void {
  for (const withPictures of [true, false]) {
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify(
          Object.fromEntries(
            Object.entries(replies).map(([runId, reply]) => [
              runId,
              stored(reply, withPictures),
            ]),
          ),
        ),
      );
      return;
    } catch {
      // No room: the next pass leaves the pictures out; the page keeps them.
    }
  }
}

function save(next: RunRecords<UnsentReply>): void {
  replies = next;
  persist();
  const nextReasons = reasonsOf(next);
  const same =
    nextReasons.size === reasons.size &&
    [...nextReasons].every(([runId, reason]) => reasons.get(runId) === reason);
  if (!same) {
    reasons = nextReasons;
  }
  for (const listener of [...listeners]) {
    listener();
  }
}

function change(runId: string, fields: Partial<UnsentReply>): void {
  const reply = replies[runId];
  if (reply !== undefined) {
    save({ ...replies, [runId]: { ...reply, ...fields } });
  }
}

export function onUnsentReplies(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Why each listed thread's Reply did not go out; the same map until that changes. */
export function unsentReasons(): ReadonlyMap<string, string> {
  return reasons;
}

export function unsentReplyOf(runId: string): UnsentReply | null {
  return replies[runId] ?? null;
}

/** Record a press, under the last one's id when it sends the same thing again. */
export function pressUnsentReply(
  runId: string,
  text: string,
  pictures: StagedAttachment[],
): string {
  const last = replies[runId];
  const pictureKeys = pictures.map(({ key }) => key);
  // The daemon answers a repeated id with the row it already has, so pictures a reload lost never make a second message.
  const again =
    last?.text === text &&
    (last.picturesNotKept > 0 ||
      (last.pictureKeys.length === pictureKeys.length &&
        pictureKeys.every((key) => last.pictureKeys.includes(key))));
  const clientMessageId = again ? last.clientMessageId : randomId();
  save(
    withRunRecord(
      replies,
      runId,
      {
        clientMessageId,
        text,
        pictureKeys,
        reason: last?.reason ?? null,
        out: true,
        pictures,
        picturesNotKept: 0,
      },
      REPLIES_KEPT,
    ),
  );
  return clientMessageId;
}

export function failUnsentReply(runId: string, reason: string): void {
  change(runId, { reason, out: false });
}

/** The reply went out, or its thread is gone. */
export function forgetUnsentReply(runId: string): void {
  if (replies[runId] === undefined) {
    return;
  }
  const { [runId]: _sent, ...rest } = replies;
  save(rest);
}

/** Stop listing it; its id is kept, so sending the same text again cannot double it. */
export function dismissUnsentReply(runId: string): void {
  change(runId, {
    reason: null,
    out: false,
    pictures: [],
    picturesNotKept: 0,
  });
}

/** The box's staged pictures changed while its reply is still unsent. */
export function keepUnsentPictures(
  runId: string,
  pictures: StagedAttachment[],
): void {
  const reply = replies[runId];
  if (reply !== undefined && (reply.out || reply.reason !== null)) {
    change(runId, { pictures, picturesNotKept: 0 });
  }
}
