import type { EntityManager } from '@mikro-orm/sqlite';
import { BaseException, ConflictException } from '@packages/common';

import type { Item } from '../../runs/entity/item.entity';
import { UI_OBSCURED_MASK } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import { asArray, asRecord, asString, parseJsonColumn } from './json-util';

export type FailedTurnRow = Pick<Item, 'id' | 'seq' | 'payload'>;

export interface FailedTurn {
  /** The error row the retry answers. */
  errorSeq: number;
  /** The user rows the turn was asked with, the opening one first. */
  asked: FailedTurnRow[];
  /** The seq of the row opening a turn geniro started itself, else null. */
  hostSeq: number | null;
}

function retryStale(why: 'finished' | 'retried'): ConflictException {
  return new ConflictException(
    'RETRY_STALE',
    why === 'retried'
      ? 'this was already tried again — look further down the conversation'
      : 'that turn finished after this error — there is nothing to run again',
  );
}

/**
 * The `withheld` key of a user row: true for a press on a card with a hidden
 * field, false for a mask the user wrote anywhere else.
 */
export function withheldMark(
  storedText: string,
  withheld = false,
): { withheld?: boolean } {
  return withheld || storedText.includes(UI_OBSCURED_MASK) ? { withheld } : {};
}

/**
 * Whether a user row came from a card with a hidden field. A press without the
 * key counts once it holds the mask: nothing proves the user wrote it.
 */
export function hidesCardValue(row: Pick<FailedTurnRow, 'payload'>): boolean {
  const payload = payloadOf(row);
  const text = asString(payload.text) ?? '';
  return 'withheld' in payload
    ? Boolean(payload.withheld)
    : text.includes(UI_OBSCURED_MASK) && text.includes('\n<card-action-');
}

/** Refuse to send messages again when one of them came from a card with a hidden field. */
export function assertNothingWithheld(
  rows: readonly Pick<FailedTurnRow, 'payload'>[],
): void {
  if (rows.some(hidesCardValue)) {
    throw new BaseException('RETRY_NEEDS_SECRET', 409, {
      description:
        'that message came from a card with a hidden field, which Geniro does not keep, so it cannot be sent again — ask the agent to show the card again',
    });
  }
}

function ownFlow(
  row: { inCall?: string | null; memberId?: string | null },
  lead: string | null = null,
) {
  return !row.inCall && (!row.memberId || row.memberId === lead);
}

function payloadOf(row: { payload: string }) {
  return asRecord(parseJsonColumn(row.payload)) ?? {};
}

/** A turn of the chat from before it became a team: what it answered is no later turn's request. */
function endsPlainTurn(row: { memberId?: string | null; payload: string }) {
  return (
    !row.memberId &&
    !String(payloadOf(row).stopReason ?? '').startsWith('team_')
  );
}

/**
 * What the turn that failed at the error row `seq` was asked, or, with no seq,
 * the newest turn that ended in an error. Null when that failure belongs to no
 * request: a CLI that died between turns, or a chat with nothing failed.
 * `lead` names the member whose turns are the chat's own in a chat an agent
 * leads, where a turn may leave several errors, one for each pool member tried.
 */
export async function failedTurn(
  itemDao: Pick<
    ItemDao,
    'rowAtSeq' | 'turnEndingsAfter' | 'rowsOfKindsBetween' | 'hasRetryOf'
  >,
  runId: string,
  seq: number | null,
  em: EntityManager,
  lead: string | null = null,
): Promise<FailedTurn | null> {
  // A row geniro carries on by itself ends nothing: the turn goes on.
  const endings = (await itemDao.turnEndingsAfter(runId, -1, em)).filter(
    (row) =>
      ownFlow(row, lead) &&
      payloadOf(row).continues !== true &&
      (lead === null ||
        row.memberId === lead ||
        row.kind === 'error' ||
        endsPlainTurn(row)),
  );
  const errorSeq =
    seq ?? (endings.at(-1)?.kind === 'error' ? endings.at(-1)!.seq : null);
  if (errorSeq === null) {
    return null;
  }
  const row = await itemDao.rowAtSeq(runId, errorSeq, em);
  if (row?.kind !== 'error' || !ownFlow(row, lead)) {
    return null;
  }
  const end = endings.find((ending) => ending.seq >= errorSeq);
  if (
    payloadOf(row).continues === true ||
    end?.kind === 'turn_complete' ||
    (lead !== null &&
      (await answeredAfter(itemDao, runId, errorSeq, endings, em)))
  ) {
    throw retryStale('finished');
  }
  if (await itemDao.hasRetryOf(runId, errorSeq, em)) {
    throw retryStale('retried');
  }
  const previous = endings.findLast(
    (ending) =>
      ending.seq < errorSeq && (lead === null || ending.kind !== 'error'),
  );
  const rows = (
    await itemDao.rowsOfKindsBetween(
      runId,
      ['message', 'system'],
      previous?.seq ?? -1,
      end?.seq ?? errorSeq,
      em,
    )
  ).filter((each) => ownFlow(each, lead));
  const dropped = new Set(
    [
      ...rows.map((each) => payloadOf(each).unsentMessages),
      end && payloadOf(end).untakenMessages,
    ].flatMap((ids) => asArray(ids).map((id) => asString(id))),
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
  // A message delivered into the turn joined it; one the CLI dropped, or had yet
  // to take when the turn failed, never did.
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

/** Whether another pool member finished the turn that failed at `errorSeq`. */
async function answeredAfter(
  itemDao: Pick<ItemDao, 'rowsOfKindsBetween'>,
  runId: string,
  errorSeq: number,
  endings: readonly { seq: number; kind: string }[],
  em: EntityManager,
): Promise<boolean> {
  const next = endings.find(
    ({ seq, kind }) => seq > errorSeq && kind !== 'error',
  );
  if (next?.kind !== 'turn_complete') {
    return false;
  }
  const between = await itemDao.rowsOfKindsBetween(
    runId,
    ['message', 'system'],
    errorSeq,
    next.seq,
    em,
  );
  return !between.some(
    (row) =>
      ownFlow(row) &&
      ((row.kind === 'message' && row.role === 'user') ||
        payloadOf(row).woke === true),
  );
}
