import {
  AgentAskActionSchema,
  type AskAction,
  type HostNotifyOutcome,
  MAX_NOTIFY_MESSAGE_LENGTH,
} from '../../../agents/chat.types';

/**
 * The message out of a `notify_user` call, trimmed and capped, or null when
 * there is none — a banner with nothing in it is only ever a mistake, so it is
 * answered as a malformed call rather than sent.
 */
export function readHostNotify(args: unknown): string | null {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return null;
  }
  const { message } = args as { message?: unknown };
  if (typeof message !== 'string') {
    return null;
  }
  const trimmed = message.trim();
  return trimmed === '' ? null : trimmed.slice(0, MAX_NOTIFY_MESSAGE_LENGTH);
}

/** What the request asks for; a word that names neither is dropped, not refused. */
export function readHostNotifyAction(
  args: Record<string, unknown>,
): AskAction | null {
  const read = AgentAskActionSchema.safeParse(args.action);
  return read.success ? read.data : null;
}

/** The receipt the agent reads back — never the message itself. */
export function hostNotifyResultText(outcome: HostNotifyOutcome): string {
  if (outcome.status === 'unavailable') {
    return `The flag could not be raised (${outcome.reason}). Say it in your reply instead.`;
  }
  return 'Flag raised: the thread shows as needing the user until they write to it or answer a question of yours, and they were notified. Do not raise another for the same thing.';
}
