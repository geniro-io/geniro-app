import type { EntityManager } from '@mikro-orm/sqlite';

import type { SessionHoldsMessageInput } from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import type { SendMessageImage } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { AttachmentStoreService } from '../services/attachment-store.service';
import { cardIdsOf } from './answered-cards';
import { hidesCardValue } from './failed-turn';
import { asRecord, asString, parseJsonColumn } from './json-util';
import { resendContent } from './message-to-resend';

/** How far back the message a cut-off turn opened with is looked for. */
const USER_MESSAGES_READ = 50;

/** Stands for a message whose stored text masks a value: the agent would take the mask for it. */
const HIDDEN_FIELD =
  '(a press on a card with a hidden field, whose value Geniro does not keep, so it is not repeated here: show the card again if you do not have it)';

export interface UntakenMessage {
  /** The user's row, for `AgentTurnInput.messageId` when it is given again. */
  id: string;
  seq: number;
  /** What a "not sent" row names it by, where its own row says; else its id. */
  deliveryId: string | null;
  text: string;
  images: SendMessageImage[];
}

/** A user's row as its agent is given it once more; null when it holds neither words nor pictures. */
export function messageGivenAgain(
  attachments: Pick<AttachmentStoreService, 'read'>,
  runId: string,
  row: { id: string; seq: number; payload: string },
): UntakenMessage | null {
  const content = resendContent(attachments, runId, [row]);
  return content === null
    ? null
    : {
        id: row.id,
        seq: row.seq,
        deliveryId: asString(
          asRecord(parseJsonColumn(row.payload))?.deliveryId,
        ),
        text: hidesCardValue(row) ? HIDDEN_FIELD : content.text,
        images: content.images,
      };
}

/**
 * The user's message a cut-off turn opened with, unless its CLI's own store
 * proves by the message's id that the session holds it. Nothing else counts as
 * proof, neither the same words nor work the agent did since: it is then given
 * again, and the agent told so. Null when a turn since has ended, whose outcome
 * the user saw. A message sent into a running turn (`deliveryId`) is left to
 * its own "not sent" mark, as is a card's answer a stop during its hand-over
 * left shown so beside it (the same `cardIds`), and Geniro's own command to
 * the user.
 */
export async function untakenMessage(
  {
    itemDao,
    attachments,
    adapter,
  }: {
    itemDao: Pick<
      ItemDao,
      'newestUserMessages' | 'rowsOfKinds' | 'rowsByPayloadId'
    >;
    attachments: Pick<AttachmentStoreService, 'read'>;
    adapter: Pick<AgentAdapter, 'geniroCommandFor' | 'sessionHoldsMessage'>;
  },
  { runId, memberId }: { runId: string; memberId: string | null },
  session: Omit<SessionHoldsMessageInput, 'sessionId' | 'messageId'> & {
    sessionId: string | null;
  },
  em: EntityManager,
): Promise<UntakenMessage | null> {
  const sent = (
    await itemDao.newestUserMessages(runId, USER_MESSAGES_READ, em)
  ).flatMap(({ id, seq, payload }) => {
    const fields = asRecord(parseJsonColumn(payload));
    const answerFor = asString(fields?.answerFor);
    // An answer to another member's question, which only that member was woken with.
    if (answerFor !== null && memberId !== null && answerFor !== memberId) {
      return [];
    }
    return {
      id,
      seq,
      payload,
      deliveryId: asString(fields?.deliveryId),
      clientMessageId: asString(fields?.clientMessageId),
      cardIds: cardIdsOf(fields),
    };
  });
  const at = sent.findIndex(({ deliveryId }) => deliveryId === null);
  const opening = sent[at];
  const content =
    opening === undefined ? null : resendContent(attachments, runId, [opening]);
  if (
    opening === undefined ||
    content === null ||
    adapter.geniroCommandFor(content.text) !== null
  ) {
    return null;
  }
  const since = await itemDao.rowsOfKinds(
    runId,
    ['turn_complete', 'turn_cancelled', 'error'],
    { after: opening.seq },
    em,
  );
  const ended = since.some((row) => {
    const fields = asRecord(parseJsonColumn(row.payload));
    return (
      (row.memberId === memberId || row.memberId === null) &&
      asString(fields?.callId) === null &&
      fields?.interrupted !== true &&
      fields?.continues !== true &&
      fields?.insideTurn !== true
    );
  });
  const { id } = opening;
  const { sessionId } = session;
  const leftOver = sent.slice(0, at).flatMap(({ cardIds }) => cardIds);
  if (
    ended ||
    (await handedOver(itemDao, runId, opening, leftOver, em)) ||
    (sessionId !== null &&
      (await adapter.sessionHoldsMessage({
        ...session,
        sessionId,
        messageId: id,
      })))
  ) {
    return null;
  }
  return {
    id,
    seq: opening.seq,
    deliveryId: null,
    text: hidesCardValue(opening) ? HIDDEN_FIELD : content.text,
    images: content.images,
  };
}

/**
 * Whether `opening` handed over the answers a stop left shown as not sent, by
 * their cards. Those betas named no card on a row of several answers: it is
 * known by two or more of them answered before it, in a row no client sent.
 */
async function handedOver(
  itemDao: Pick<ItemDao, 'rowsByPayloadId'>,
  runId: string,
  opening: { seq: number; clientMessageId: string | null; cardIds: string[] },
  leftOver: readonly string[],
  em: EntityManager,
): Promise<boolean> {
  if (opening.cardIds.length > 0 || opening.clientMessageId !== null) {
    return leftOver.some((cardId) => opening.cardIds.includes(cardId));
  }
  if (leftOver.length < 2) {
    return false;
  }
  const verdicts = await itemDao.rowsByPayloadId(
    runId,
    ['approval_verdict'],
    leftOver,
    { before: opening.seq },
    em,
  );
  return verdicts.length > 1;
}
