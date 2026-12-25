import type { EntityManager } from '@mikro-orm/sqlite';

import type { SendMessageImage } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { AttachmentStoreService } from '../services/attachment-store.service';
import { asArray, asRecord, asString, parseJsonColumn } from './json-util';
import { literalAnswer } from './literal-answer';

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
): Promise<{
  text: string;
  /** The row's own words, when `text` is not them ({@link literalAnswer}). */
  storedText?: string;
  images: SendMessageImage[];
  /** `SendExtras.resends`, when the message can carry a "not sent" mark. */
  resends?: string[];
} | null> {
  const row = await itemDao.latestUserMessage(runId, em);
  const payload = asRecord(parseJsonColumn(row?.payload));
  const text = asString(payload?.['text']) ?? '';
  const stored = asArray(payload?.['images']);
  if (text.trim() === '' && stored.length === 0) {
    return null;
  }
  const deliveryId = asString(payload?.['deliveryId']);
  return {
    ...(payload?.['literal'] === true ? literalAnswer(text) : { text }),
    images: storedImages({ attachments }, runId, stored),
    ...(deliveryId === null ? {} : { resends: [deliveryId] }),
  };
}

/** A user row's `images` read back as bytes; one whose file has gone is left out. */
export function storedImages(
  { attachments }: { attachments: Pick<AttachmentStoreService, 'read'> },
  runId: string,
  stored: readonly unknown[],
): SendMessageImage[] {
  return stored.flatMap((entry) => {
    const id = asString(asRecord(entry)?.id);
    if (id === null) {
      return [];
    }
    try {
      const { mediaType, bytes } = attachments.read(runId, id);
      return [{ mediaType, data: bytes.toString('base64') }];
    } catch {
      return [];
    }
  });
}
