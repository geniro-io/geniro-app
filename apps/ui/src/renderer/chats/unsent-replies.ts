import { randomId } from '../random-id';
import {
  dropTabRecord,
  ownRecordKey,
  tabRecordsOnDevice,
} from '../tab-records';
import type { StagedAttachment } from './use-attachments';

/** A card's Reply pressed and not yet in its thread, kept on this device so a reload loses neither it nor why. */
export interface UnsentReply {
  clientMessageId: string;
  /** What the box holds for this reply; its pictures are `pictures`. */
  text: string;
  /** What went out under the id: only the same content goes again under it. */
  sentText: string;
  pictureKeys: readonly string[];
  /** Why its card lists it; null while a first send is out, and once dismissed. */
  reason: string | null;
  /** A send is on its way. */
  out: boolean;
  pictures: StagedAttachment[];
  /** How many pictures storage had no room for, known only after a reload. */
  picturesNotKept: number;
  /** The box's picture keys, known even when storage had no room for the pictures. */
  boxKeys: readonly string[];
  /** When it was pressed: the newest of a thread's replies is listed. */
  at: number;
  /** Versions of replies this one was rewritten from, which go when it goes. */
  replaces: readonly string[];
  /** What this device had no room for, so a reload loses it. */
  unsaved: 'pictures' | 'reply' | null;
}

export const REPLY_CUT_OFF =
  'The page reloaded before this reply was confirmed. Retry sends it once, even if it already got through.';
const REPLY_UNCONFIRMED =
  'This reply has not been confirmed as sent. Retry sends it once, even if it already got through.';
const EDIT_UNSENT = 'This edit has not been sent.';

const STORE_PREFIX = 'geniro.threadUnsentReply:';
/** Dismissed replies keep only their id, so the oldest of them may go. */
const DISMISSED_KEPT = 20;
/** Base64 characters one reply may put into storage, which every draft and queue shares. */
const PICTURES_KEPT_CHARS = 2_000_000;

type StoredPicture = Pick<
  StagedAttachment,
  'key' | 'mediaType' | 'data' | 'name'
>;
type StoredReply = Omit<UnsentReply, 'pictures' | 'unsaved'> & {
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
    typeof reply.sentText === 'string' &&
    Array.isArray(reply.pictureKeys) &&
    (reply.reason === null || typeof reply.reason === 'string') &&
    typeof reply.out === 'boolean' &&
    Array.isArray(reply.pictures) &&
    typeof reply.picturesNotKept === 'number' &&
    Array.isArray(reply.boxKeys) &&
    typeof reply.at === 'number' &&
    Array.isArray(reply.replaces)
  );
}

function parsed(raw: string | null): StoredReply | null {
  try {
    const value: unknown = JSON.parse(raw ?? 'null');
    return isStoredReply(value) ? value : null;
  } catch {
    return null;
  }
}

/** A send this page made is cut off by its reload; another tab's may still be on its way. */
function restored(reply: StoredReply, mine: boolean): UnsentReply {
  return {
    ...reply,
    reason: reply.out
      ? mine
        ? REPLY_CUT_OFF
        : REPLY_UNCONFIRMED
      : reply.reason,
    out: reply.out && !mine,
    unsaved: null,
    pictures: reply.pictures.map((picture) => ({
      ...picture,
      preview: `data:${picture.mediaType};base64,${picture.data}`,
      owner: null,
    })),
  };
}

function stored(
  { unsaved: _unsaved, ...reply }: UnsentReply,
  withPictures: boolean,
): StoredReply {
  return {
    ...reply,
    pictures: withPictures
      ? reply.pictures.map(({ key, mediaType, data, name }) => ({
          key,
          mediaType,
          data,
          name,
        }))
      : [],
    picturesNotKept:
      reply.picturesNotKept + (withPictures ? 0 : reply.pictures.length),
  };
}

/** Write this tab's record of a thread, and answer what found no room. */
function persist(runId: string, reply: UnsentReply): UnsentReply['unsaved'] {
  const size = reply.pictures.reduce((sum, { data }) => sum + data.length, 0);
  const attempts = size <= PICTURES_KEPT_CHARS ? [true, false] : [false];
  for (const withPictures of attempts) {
    try {
      localStorage.setItem(
        ownRecordKey(STORE_PREFIX, runId),
        JSON.stringify(stored(reply, withPictures)),
      );
      return withPictures || reply.pictures.length === 0 ? null : 'pictures';
    } catch {
      // No room: the next pass leaves the pictures out; the page keeps them.
    }
  }
  return 'reply';
}

/** This tab's own records; memory holds what storage had no room for. */
const own = new Map<string, UnsentReply>();
for (const record of tabRecordsOnDevice(STORE_PREFIX)) {
  const reply = record.own ? parsed(record.raw) : null;
  if (reply !== null) {
    const mine = restored(reply, true);
    own.set(record.runId, { ...mine, unsaved: persist(record.runId, mine) });
  }
}

const listed = (reply: UnsentReply): boolean => reply.reason !== null;

/** This tab's own pending reply first, then any listed one, then the rest. */
function rank(reply: UnsentReply, mine: boolean): number {
  if (mine) {
    return reply.out || listed(reply) ? 3 : 1;
  }
  return listed(reply) ? 2 : 0;
}

/** The one reply each thread's card shows, out of every tab's. */
function shownReplies(): Map<string, UnsentReply> {
  const found = [...own].map(([runId, reply]) => ({
    runId,
    reply,
    rank: rank(reply, true),
  }));
  for (const record of tabRecordsOnDevice(STORE_PREFIX)) {
    const reply = record.own ? null : parsed(record.raw);
    if (reply !== null) {
      const other = restored(reply, false);
      found.push({
        runId: record.runId,
        reply: other,
        rank: rank(other, false),
      });
    }
  }
  found.sort((a, b) => b.rank - a.rank || b.reply.at - a.reply.at);
  const first = new Map<string, UnsentReply>();
  for (const { runId, reply } of found) {
    if (!first.has(runId)) {
      first.set(runId, reply);
    }
  }
  return new Map([...first].sort(([, a], [, b]) => a.at - b.at));
}

let shown = shownReplies();
let reasons: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();

function publish(): void {
  shown = shownReplies();
  const next = new Map(
    [...shown].flatMap(([runId, { reason }]) =>
      reason === null ? [] : [[runId, reason] as const],
    ),
  );
  const same =
    next.size === reasons.size &&
    [...next].every(([runId, reason]) => reasons.get(runId) === reason);
  if (!same) {
    reasons = next;
  }
  for (const listener of [...listeners]) {
    listener();
  }
}

publish();

/** Keep this tab's record of a thread. */
function save(runId: string, reply: UnsentReply): void {
  own.set(runId, { ...reply, unsaved: persist(runId, reply) });
  const dismissed = [...own]
    .filter(([, record]) => !record.out && !listed(record))
    .sort(([, a], [, b]) => b.at - a.at);
  for (const [oldRunId] of dismissed.slice(DISMISSED_KEPT)) {
    own.delete(oldRunId);
    dropTabRecord(ownRecordKey(STORE_PREFIX, oldRunId));
  }
  publish();
}

/** A reply as a box held it: its message id, words and pictures. */
export const versionOf = ({
  clientMessageId,
  text,
  boxKeys,
}: Pick<UnsentReply, 'clientMessageId' | 'text' | 'boxKeys'>): string =>
  JSON.stringify([clientMessageId, text, [...boxKeys].sort()]);

const versionsOf = (reply: UnsentReply): string[] => [
  versionOf(reply),
  ...reply.replaces,
];

/**
 * Remove a thread's records: all of them, or this tab's own and every other
 * still holding one of these versions, so an unsent edit made elsewhere stays.
 */
function discard(runId: string, versions?: ReadonlySet<string>): void {
  own.delete(runId);
  dropTabRecord(ownRecordKey(STORE_PREFIX, runId));
  for (const record of tabRecordsOnDevice(STORE_PREFIX, runId)) {
    const reply = parsed(record.raw);
    if (
      versions === undefined ||
      (reply !== null && versions.has(versionOf(reply)))
    ) {
      dropTabRecord(record.key);
    }
  }
}

// Another tab removes this one's record only once that version is sent or dismissed there, or its thread is deleted.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', ({ key, newValue }) => {
    if (key !== null && !key.startsWith(STORE_PREFIX)) {
      return;
    }
    if (newValue === null) {
      for (const runId of [...own.keys()]) {
        if (ownRecordKey(STORE_PREFIX, runId) === key) {
          own.delete(runId);
        }
      }
    }
    publish();
  });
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
  return shown.get(runId) ?? null;
}

/** This tab's own record of a thread, whatever its card shows. */
export function ownUnsentReplyOf(runId: string): UnsentReply | null {
  return own.get(runId) ?? null;
}

/** The reply a thread's box shows: the listed one, or this tab's own on its way. */
export function unsentAttemptOf(runId: string): UnsentReply | null {
  const reply = shown.get(runId);
  return reply !== undefined && (listed(reply) || reply.out) ? reply : null;
}

/** Every thread this device keeps a reply of, listed or not. */
export function unsentRunIds(): string[] {
  return [...shown.keys()];
}

/** Record a press, under the last one's id when it sends the same thing again. */
export function pressUnsentReply(
  runId: string,
  text: string,
  pictures: StagedAttachment[],
): string {
  const last = shown.get(runId);
  const pictureKeys = pictures.map(({ key }) => key);
  // The daemon answers a repeated id with the row it already has, so pictures a reload lost never make a second message.
  const again =
    last?.sentText === text &&
    (last.picturesNotKept > 0 ||
      (last.pictureKeys.length === pictureKeys.length &&
        pictureKeys.every((key) => last.pictureKeys.includes(key))));
  const clientMessageId = again ? last.clientMessageId : randomId();
  // A listed reply is what the box showed, so this press rewrites it; one still on another tab's way never is.
  const rewrites = last !== undefined && listed(last) && !last.out;
  // This tab's own record is overwritten; another's goes only if this is the same message or a rewrite of it.
  const superseded = [own.get(runId), again || rewrites ? last : undefined];
  const replaces = superseded.flatMap((reply) =>
    reply === undefined ? [] : versionsOf(reply),
  );
  save(runId, {
    clientMessageId,
    text,
    sentText: text,
    pictureKeys,
    reason: last?.reason ?? null,
    out: true,
    pictures,
    picturesNotKept: 0,
    boxKeys: pictureKeys,
    at: Date.now(),
    replaces: [...new Set(replaces)],
    unsaved: null,
  });
  return clientMessageId;
}

export function failUnsentReply(runId: string, reason: string): void {
  const reply = own.get(runId);
  if (reply !== undefined) {
    save(runId, { ...reply, reason, out: false });
  }
}

/** The reply went out. */
export function forgetUnsentReply(runId: string): void {
  const reply = own.get(runId);
  if (reply !== undefined) {
    const sent = versionOf({
      clientMessageId: reply.clientMessageId,
      text: reply.sentText,
      boxKeys: reply.pictureKeys,
    });
    discard(runId, new Set([sent, ...reply.replaces]));
    publish();
  }
}

export function forgetThreadUnsentReplies(runId: string): void {
  discard(runId);
  publish();
}

/** Stop listing it; its id is kept, so sending the same text again cannot double it. */
export function dismissUnsentReply(runId: string): void {
  const reply = shown.get(runId);
  if (reply === undefined) {
    return;
  }
  discard(runId, new Set(versionsOf(reply)));
  save(runId, {
    ...reply,
    reason: null,
    out: false,
    pictures: [],
    picturesNotKept: 0,
  });
}

/**
 * The box changed while it shows a reply: kept in this tab's record. Another
 * tab's reply is copied, as a rewrite of the version that was shown.
 */
export function keepUnsentContent(
  runId: string,
  content: { text?: string; pictures?: StagedAttachment[] },
): void {
  const reply = unsentAttemptOf(runId);
  if (reply === null) {
    return;
  }
  save(runId, {
    ...reply,
    ...content,
    ...(content.pictures === undefined
      ? {}
      : {
          boxKeys: content.pictures.map(({ key }) => key),
          picturesNotKept: 0,
        }),
    ...(own.get(runId) === reply
      ? {}
      : {
          replaces: versionsOf(reply),
          out: false,
          reason: EDIT_UNSENT,
        }),
  });
}
