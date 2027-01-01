import { daemonAnswerLost, describeDaemonError } from './daemon-api';
import { randomId } from './random-id';
import { sameJson } from './same-json';
import { failureCause } from './strip-failure';

/** A press of Create that no answer has come to: it may have made its record. */
export interface UnansweredPress<Sent> {
  id: string;
  sent: Sent;
}

/** What one Create repeats: the draft's unanswered presses, kept here, and what the user chose for the record one of them made. */
export interface RepeatedCreate<Sent, Made> {
  lost: UnansweredPress<Sent>[];
  choice: { made: Made; as: MadeChoiceAs } | null;
}

export type MadeChoiceAs = 'update' | 'new';

/** The ids a create goes out under. */
export interface PressIds {
  id: string;
  earlierIds?: string[];
}

/** An earlier press made this record and the draft has changed since: what becomes of it is the user's to say. */
export class DraftAlreadyCreated<Sent, Made> extends Error {
  constructor(
    readonly made: Made,
    readonly madeBy: Sent,
    /** Somebody has rewritten the record since it was made. */
    readonly rewritten: boolean,
  ) {
    super('this draft was already created');
  }
}

/**
 * Send a create so that pressing it again makes nothing twice: the same content
 * keeps its id while no answer has come, so the daemon answers with the record
 * it made. `madeBy` is the earlier content whose record the answer is, where
 * `create` passes `earlierIds` on.
 */
export async function sendOnce<Sent, Made extends { id: string }>(
  sent: Sent,
  lost: UnansweredPress<Sent>[],
  create: (ids: PressIds) => Promise<Made>,
): Promise<{ made: Made; madeBy: Sent | undefined }> {
  const same = lost.find((press) => sameJson(press.sent, sent));
  const press = same ?? { id: randomId(), sent };
  const earlier = lost.filter((other) => other !== press);
  if (same === undefined) {
    lost.push(press);
  }
  const forget = (): void => {
    const at = lost.indexOf(press);
    if (at !== -1) {
      lost.splice(at, 1);
    }
  };
  let made: Made;
  try {
    made = await create({
      id: press.id,
      ...(earlier.length === 0
        ? {}
        : { earlierIds: earlier.map(({ id }) => id) }),
    });
  } catch (err: unknown) {
    if (same === undefined && !daemonAnswerLost(err)) {
      forget();
    }
    throw err;
  }
  const madeBy = earlier.find(({ id }) => id === made.id)?.sent;
  if (madeBy === undefined || same === undefined) {
    forget();
  }
  return { made, madeBy };
}

/**
 * Create the record a draft describes. A draft changed since an unanswered
 * press goes out under another id and names the earlier ones: no record is
 * written to unless the user chose that ({@link DraftAlreadyCreated}).
 */
export async function createOnce<Sent, Made extends { id: string }>(
  sent: Sent,
  { lost, choice }: RepeatedCreate<Sent, Made>,
  {
    create,
    update,
    rewritten,
  }: {
    create: (ids: PressIds) => Promise<Made>;
    /** Writes onto the record what the draft says otherwise than the press that made it did. */
    update: (made: Made, madeBy: Sent | undefined) => Promise<Made>;
    rewritten: (made: Made, madeBy: Sent) => boolean;
  },
): Promise<Made> {
  if (choice !== null) {
    const at = lost.findIndex((press) => press.id === choice.made.id);
    if (choice.as === 'update') {
      return update(choice.made, lost[at]?.sent);
    }
    if (at !== -1) {
      lost.splice(at, 1);
    }
  }
  const { made, madeBy } = await sendOnce(sent, lost, create);
  if (madeBy !== undefined) {
    throw new DraftAlreadyCreated(made, madeBy, rewritten(made, madeBy));
  }
  return made;
}

/** The fields `now` holds otherwise than `before`; one it no longer names is null. */
export function changedFields(
  before: object | undefined,
  now: object,
): Record<string, unknown> {
  const was = new Map(Object.entries(before ?? {}));
  const is = new Map(Object.entries(now));
  return Object.fromEntries(
    [...new Set([...is.keys(), ...was.keys()])]
      .filter((field) => !sameJson(was.get(field), is.get(field)))
      .map((field) => [field, is.get(field) ?? null]),
  );
}

/** `updated` names the record the press was to change; null for one that was to make a record. */
export function createFailureOf(
  err: unknown,
  noun: string,
  updated: string | null = null,
): string {
  const { kind } = failureCause(err);
  const why =
    kind === 'timeout'
      ? "Geniro didn't answer in time"
      : kind === 'unreachable'
        ? 'The connection to Geniro was lost'
        : null;
  if (why === null) {
    return describeDaemonError(err);
  }
  return updated === null
    ? `${why}, so the ${noun} may have been created. Press again; it won't be created twice.`
    : `${why}, so ${updated} may have been updated. Press again to be sure.`;
}
