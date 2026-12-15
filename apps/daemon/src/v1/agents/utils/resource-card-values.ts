import { createHash } from 'node:crypto';

import { BaseException } from '@packages/common';

import type { HostResourceOutcome } from '../chat.types';
import type { ResourceCardPrepared } from '../services/resource-card.service';

/** How long one value a resource card shows may run before it is cut. */
export const RESOURCE_CARD_TEXT_MAX = 240;

/** `text` cut to `max` characters, counted by code points so an emoji is never split. */
export function clipCardText(
  text: string,
  max: number = RESOURCE_CARD_TEXT_MAX,
): string {
  const points = Array.from(text);
  return points.length <= max ? text : `${points.slice(0, max - 1).join('')}…`;
}

/** The version of the fields a card showed; a write re-checks it before it writes. */
export function resourceRowHash(fields: Record<string, unknown>): string {
  return createHash('sha256')
    .update(JSON.stringify(fields))
    .digest('hex')
    .slice(0, 16);
}

/** A write's own refusal, as the card's prepare answers it; anything else is a bug and is thrown. */
export function refusalOf(
  error: unknown,
): Extract<ResourceCardPrepared, { ok: false }> {
  if (error instanceof BaseException) {
    return { ok: false, code: error.errorCode, message: error.message };
  }
  throw error;
}

/** A pressed card's write that the target's own check refused. */
export function notSavedOf(error: unknown): HostResourceOutcome {
  if (error instanceof BaseException) {
    return { status: 'not-saved', reason: error.message };
  }
  throw error;
}
