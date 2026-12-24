import type { EntityManager } from '@mikro-orm/sqlite';
import { ConflictException } from '@packages/common';

import type { Item } from '../../runs/entity/item.entity';
import { UI_OBSCURED_MASK, type WithheldPress } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import { asArray, asRecord, asString, parseJsonColumn } from './json-util';

export type FailedTurnRow = Pick<Item, 'seq' | 'payload'>;

export interface FailedTurn {
  /** The error row the retry answers. */
  errorSeq: number;
  /** The user rows the turn was asked with, the opening one first. */
  asked: FailedTurnRow[];
  /** The seq of the row opening a turn geniro started itself, else null. */
  hostSeq: number | null;
}

export function retryStale(why: 'finished' | 'retried'): ConflictException {
  return new ConflictException(
    'RETRY_STALE',
    why === 'retried'
      ? 'this was already tried again — look further down the conversation'
      : 'that turn finished after this error — there is nothing to run again',
  );
}

/** A press read back from a row that says nothing of what it hid. */
export interface UnmarkedPress extends WithheldPress {
  /** The words ahead of the envelope. */
  said: string;
  /** What the button sent, null when the envelope no longer reads. */
  context: Record<string, unknown> | null;
}

/**
 * The `withheld` key of a user row. Its presence says the row knows: null is a
 * mask the user wrote themselves. A resent copy cannot know what its original
 * hid.
 */
export function withheldMark(
  storedText: string,
  press: WithheldPress | undefined,
  resends: readonly string[] | undefined,
): { withheld?: WithheldPress | null } {
  return press === undefined &&
    (resends !== undefined || !storedText.includes(UI_OBSCURED_MASK))
    ? {}
    : { withheld: press ?? null };
}

/** The card press whose hidden value this user row does not keep. */
export function withheldPress(
  row: FailedTurnRow,
): WithheldPress | UnmarkedPress | null {
  const payload = payloadOf(row);
  return 'withheld' in payload
    ? pressNamedBy(payload.withheld, 'componentId')
    : unmarkedPress(asString(payload.text) ?? '');
}

function pressNamedBy(
  value: unknown,
  componentKey: 'componentId' | 'sourceComponentId',
): WithheldPress | null {
  const press = asRecord(value);
  const surfaceId = asString(press?.surfaceId);
  const componentId = asString(press?.[componentKey]);
  return surfaceId === null || componentId === null
    ? null
    : { surfaceId, componentId };
}

/**
 * A row without the mark whose card envelope holds the mask: only the card can
 * say whether the user typed it. An envelope that no longer reads names no
 * card, so the mask is never sent. TWIN PARSER: `SurfaceService.pressText`.
 */
function unmarkedPress(text: string): UnmarkedPress | null {
  if (!text.includes(UI_OBSCURED_MASK) || !text.includes('\n<card-action-')) {
    return null;
  }
  const envelope = /\n<card-action-[^\n]*>\n(.*)\n<\/card-action-[^\n]*>$/.exec(
    text,
  );
  const action = asRecord(asRecord(parseJsonColumn(envelope?.[1]))?.action);
  return {
    ...(pressNamedBy(action, 'sourceComponentId') ?? {
      surfaceId: '',
      componentId: '',
    }),
    said: text.slice(0, envelope?.index),
    context: asRecord(action?.context),
  };
}

function ownFlow(row: { inCall?: string | null; memberId?: string | null }) {
  return !row.inCall && !row.memberId;
}

function payloadOf(row: { payload: string }) {
  return asRecord(parseJsonColumn(row.payload)) ?? {};
}

/**
 * What the turn that failed at the error row `seq` was asked, or, with no seq,
 * the newest turn that ended in an error. Null when that failure belongs to no
 * request: a CLI that died between turns, or a chat with nothing failed.
 */
export async function failedTurn(
  itemDao: Pick<
    ItemDao,
    'rowAtSeq' | 'turnEndingsAfter' | 'rowsOfKindsBetween' | 'hasRetryOf'
  >,
  runId: string,
  seq: number | null,
  em: EntityManager,
): Promise<FailedTurn | null> {
  // A row geniro carries on by itself ends nothing: the turn goes on.
  const endings = (await itemDao.turnEndingsAfter(runId, -1, em)).filter(
    (row) => ownFlow(row) && payloadOf(row).continues !== true,
  );
  const errorSeq =
    seq ?? (endings.at(-1)?.kind === 'error' ? endings.at(-1)!.seq : null);
  if (errorSeq === null) {
    return null;
  }
  const row = await itemDao.rowAtSeq(runId, errorSeq, em);
  if (row?.kind !== 'error' || !ownFlow(row)) {
    return null;
  }
  const end = endings.find((ending) => ending.seq >= errorSeq);
  if (payloadOf(row).continues === true || end?.kind === 'turn_complete') {
    throw retryStale('finished');
  }
  if (await itemDao.hasRetryOf(runId, errorSeq, em)) {
    throw retryStale('retried');
  }
  const previous = endings.findLast((ending) => ending.seq < errorSeq);
  const rows = (
    await itemDao.rowsOfKindsBetween(
      runId,
      ['message', 'system'],
      previous?.seq ?? -1,
      end?.seq ?? errorSeq,
      em,
    )
  ).filter(ownFlow);
  const dropped = new Set(
    rows.flatMap((each) =>
      asArray(payloadOf(each).unsentMessages).map((id) => asString(id)),
    ),
  );
  const users = rows.filter((each) => {
    const payload = payloadOf(each);
    return (
      each.kind === 'message' &&
      each.role === 'user' &&
      asRecord(payload.apply)?.action !== 'report'
    );
  });
  const opener = rows.findLast(
    (each) =>
      (users.includes(each) && asString(payloadOf(each).deliveryId) === null) ||
      (each.kind === 'system' && payloadOf(each).woke === true),
  );
  // A message delivered into the turn joined it; one the CLI dropped never did.
  const joined = users.filter((each) => {
    const id = asString(payloadOf(each).deliveryId);
    return id !== null && each.seq > (opener?.seq ?? -1) && !dropped.has(id);
  });
  if (opener?.kind === 'system') {
    return { errorSeq, asked: joined, hostSeq: opener.seq };
  }
  const asked = opener === undefined ? joined : [opener, ...joined];
  return asked.length === 0 ? null : { errorSeq, asked, hostSeq: null };
}
