import type { EntityManager } from '@mikro-orm/sqlite';

import type { AgentAdapter } from '../adapters/agent-adapter';
import type { SendMessageImage } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { AttachmentStoreService } from '../services/attachment-store.service';
import { asArray, asRecord, asString, parseJsonColumn } from './json-util';
import { storedImages } from './message-to-resend';

/** How far back the message a cut-off turn opened with is looked for. */
const USER_MESSAGES_READ = 50;

export interface UntakenMessage {
  text: string;
  images: SendMessageImage[];
  /** The agent had worked on it, in a session its CLI did not keep it in. */
  begun: boolean;
}

/**
 * The user's message a cut-off turn opened with, when its agent does not have
 * it. The CLI's own store decides: a session holding it never gets it again, one
 * without it does. Where the store gives no answer, an agent that said and did
 * nothing after it gets it again. Null when a turn since has ended, whose outcome
 * the user saw. A message sent into a running turn (`deliveryId`) is left to
 * its own "not sent" mark, as is one a stop left shown so beside it, and
 * Geniro's own command to the user.
 */
export async function untakenMessage(
  {
    itemDao,
    attachments,
    adapter,
  }: {
    itemDao: Pick<
      ItemDao,
      'newestUserMessages' | 'rowsOfKinds' | 'agentWorkedAfter'
    >;
    attachments: Pick<AttachmentStoreService, 'read'>;
    adapter: Pick<AgentAdapter, 'geniroCommandFor' | 'sessionResumable'>;
  },
  { runId, memberId }: { runId: string; memberId: string | null },
  session: {
    sessionId: string | null;
    configDir: string | null;
    cwd: string | null;
  },
  em: EntityManager,
): Promise<UntakenMessage | null> {
  const sent = (
    await itemDao.newestUserMessages(runId, USER_MESSAGES_READ, em)
  ).map(({ seq, payload }) => {
    const fields = asRecord(parseJsonColumn(payload));
    return {
      seq,
      text: asString(fields?.text) ?? '',
      images: asArray(fields?.images),
      deliveryId: asString(fields?.deliveryId),
    };
  });
  const at = sent.findIndex(({ deliveryId }) => deliveryId === null);
  const opening = sent[at];
  if (
    opening === undefined ||
    (opening.text.trim() === '' && opening.images.length === 0) ||
    adapter.geniroCommandFor(opening.text) !== null
  ) {
    return null;
  }
  const since = await itemDao.rowsOfKinds(
    runId,
    ['turn_complete', 'turn_cancelled', 'error', 'system'],
    { after: opening.seq },
    em,
  );
  const dropped = new Set(
    since.flatMap((row) =>
      asArray(asRecord(parseJsonColumn(row.payload))?.unsentMessages),
    ),
  );
  const shownNotSent = sent
    .slice(0, at)
    .some(
      ({ deliveryId, text }) =>
        dropped.has(deliveryId) &&
        text.trim() !== '' &&
        paragraphs(opening.text).includes(paragraphs(text)),
    );
  const ended = since.some((row) => {
    const fields = asRecord(parseJsonColumn(row.payload));
    return (
      row.kind !== 'system' &&
      (row.memberId === memberId || row.memberId === null) &&
      asString(fields?.callId) === null &&
      fields?.interrupted !== true &&
      fields?.continues !== true &&
      fields?.insideTurn !== true
    );
  });
  if (ended || shownNotSent) {
    return null;
  }
  const { sessionId } = session;
  const kept =
    sessionId === null
      ? 'unknown'
      : await adapter.sessionResumable({
          ...session,
          sessionId,
          prompts: sent
            .slice(at)
            .reverse()
            .map(({ text }) => text),
        });
  if (kept === 'resumable' && opening.text.trim() !== '') {
    return null;
  }
  const begun = await itemDao.agentWorkedAfter(
    runId,
    memberId,
    opening.seq,
    em,
  );
  if (begun && (kept === 'unknown' || kept === 'resumable')) {
    return null;
  }
  return {
    text: opening.text,
    images: storedImages({ attachments }, runId, opening.images),
    begun,
  };
}

/** Several answers go out as one message, a paragraph each: bounds to find one of them whole. */
function paragraphs(text: string): string {
  return `\n\n${text.trim()}\n\n`;
}
