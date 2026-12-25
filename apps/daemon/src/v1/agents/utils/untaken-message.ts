import type { EntityManager } from '@mikro-orm/sqlite';

import type { SessionHoldsMessageInput } from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import type { SendMessageImage } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { AttachmentStoreService } from '../services/attachment-store.service';
import { asArray, asRecord, asString, parseJsonColumn } from './json-util';
import { literalAnswer } from './literal-answer';
import { storedImages } from './message-to-resend';

/** How far back the message a cut-off turn opened with is looked for. */
const USER_MESSAGES_READ = 50;

export interface UntakenMessage {
  /** The user's row, for `AgentTurnInput.messageId` when it is given again. */
  id: string;
  text: string;
  images: SendMessageImage[];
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
    itemDao: Pick<ItemDao, 'newestUserMessages' | 'rowsOfKinds'>;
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
  ).map(({ id, seq, payload }) => {
    const fields = asRecord(parseJsonColumn(payload));
    const text = asString(fields?.text) ?? '';
    return {
      id,
      seq,
      text: fields?.literal === true ? literalAnswer(text).text : text,
      images: asArray(fields?.images),
      deliveryId: asString(fields?.deliveryId),
      cardIds: asArray(fields?.cardIds),
    };
  });
  const at = sent.findIndex(({ deliveryId }) => deliveryId === null);
  const opening = sent[at];
  if (
    opening === undefined ||
    sent
      .slice(0, at)
      .some(({ cardIds }) =>
        cardIds.some((cardId) => opening.cardIds.includes(cardId)),
      ) ||
    (opening.text.trim() === '' && opening.images.length === 0) ||
    adapter.geniroCommandFor(opening.text) !== null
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
  const { id, text } = opening;
  const { sessionId } = session;
  if (
    ended ||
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
    text,
    images: storedImages({ attachments }, runId, opening.images),
  };
}
