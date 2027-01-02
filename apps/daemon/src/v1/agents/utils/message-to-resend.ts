import type { EntityManager } from '@mikro-orm/sqlite';

import { PickedElementSchema, type SendMessageImage } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { AttachmentStoreService } from '../services/attachment-store.service';
import { asArray, asRecord, asString, parseJsonColumn } from './json-util';
import { literalAnswer, type SentWords } from './literal-answer';
import { managerReplyKeyOf, withReplyNotes } from './manager-reply';

/**
 * The user message a retry re-sends, with its attachments read back as bytes.
 *
 * The images are re-read from the attachment store rather than referenced,
 * because a send takes them the way the HTTP edge delivers them — as base64 to
 * be SAVED — and saves its own copies. So a retried message keeps the
 * screenshot the first one carried instead of silently becoming a text-only
 * version of itself, which the agent would answer differently.
 *
 * An attachment whose file has since gone is DROPPED rather than failing the
 * retry: the words are most of the message, and refusing to carry on because
 * one image is missing helps nobody looking at a stuck thread.
 *
 * Null when the conversation holds no message to send again.
 */
export async function messageToResend(
  {
    itemDao,
    attachments,
  }: {
    itemDao: Pick<ItemDao, 'latestUserMessage'>;
    attachments: Pick<AttachmentStoreService, 'read'>;
  },
  runId: string,
  em: EntityManager,
): Promise<
  | (SentWords & {
      images: SendMessageImage[];
      /** `SendExtras.resends`, when the message can carry a "not sent" mark. */
      resends?: string[];
    })
  | null
> {
  const row = await itemDao.latestUserMessage(runId, em);
  if (row === null) {
    return null;
  }
  const content = resendContent(attachments, runId, [row]);
  const deliveryId = asString(
    asRecord(parseJsonColumn(row.payload))?.['deliveryId'],
  );
  return content === null || deliveryId === null
    ? content
    : { ...content, resends: [deliveryId] };
}

/** The text and pictures of these user rows as one message; null when they hold neither. */
export function resendContent(
  attachments: Pick<AttachmentStoreService, 'read'>,
  runId: string,
  rows: readonly { payload: string }[],
): (SentWords & { images: SendMessageImage[] }) | null {
  const payloads = rows.map((row) => asRecord(parseJsonColumn(row.payload)));
  const worded = payloads.filter(
    (payload) => (asString(payload?.['text']) ?? '').trim() !== '',
  );
  const text = worded.map((payload) => payload?.['text']).join('\n\n');
  const stored = payloads.flatMap((payload) => asArray(payload?.['images']));
  if (text === '' && stored.length === 0) {
    return null;
  }
  const images: SendMessageImage[] = [];
  for (const entry of stored) {
    const id = asString(asRecord(entry)?.id);
    if (id === null) {
      continue;
    }
    try {
      const { mediaType, bytes } = attachments.read(runId, id);
      const element = PickedElementSchema.safeParse(asRecord(entry)?.element);
      images.push({
        mediaType,
        data: bytes.toString('base64'),
        ...(element.success ? { element: element.data } : {}),
      });
    } catch {
      // See the doc block: a missing file costs its image, never the retry.
    }
  }
  // Only what opens a message can be taken for a command.
  const words =
    worded[0]?.['literal'] === true ? literalAnswer(text) : { text };
  const keys = payloads
    .map(managerReplyKeyOf)
    .filter((key): key is string => key !== null);
  return { ...withReplyNotes(words, keys), images };
}
