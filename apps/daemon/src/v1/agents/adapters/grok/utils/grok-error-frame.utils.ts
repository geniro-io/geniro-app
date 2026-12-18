import { asRecord, asString } from '../../../utils/json-util';
import type { AgentEvent } from '../../adapter.types';
import { GROK_ENTITLEMENT_HINT, GROK_ENTITLEMENT_REFUSAL } from '../grok.const';

/**
 * An error reply whose `data` is a string carries the sentence the user should
 * read (`{code:-32602, message:'Invalid params', data:"Permission Denied: …"}`),
 * while `message` is only JSON-RPC's category. Returns the frame with that
 * sentence as its message — without its category and followed by what to do,
 * when it is grok refusing the account — and every other frame untouched.
 */
export function surfaceErrorData(frame: unknown): unknown {
  const root = asRecord(frame);
  const error = asRecord(root?.error);
  const data = asString(error?.data)?.trim();
  if (root === null || error === null || !data || 'method' in root) {
    return frame;
  }
  const { data: _data, ...rest } = error;
  return { ...root, error: { ...rest, message: withEntitlementHint(data) } };
}

function isEntitlementRefusal(text: string): boolean {
  return text.toLowerCase().includes(GROK_ENTITLEMENT_REFUSAL.toLowerCase());
}

function withEntitlementHint(sentence: string): string {
  return isEntitlementRefusal(sentence)
    ? `${sentence
        .replace(/^permission denied:\s*/i, '')
        .replace(/^Grok Build\b/i, 'Grok')} ${GROK_ENTITLEMENT_HINT}`
    : sentence;
}

/** The account refusal as the user reads it: Grok's sentence and the hint, without the driver's "acp prompt failed:" in front. */
export function withoutRefusalPrefix(event: AgentEvent): AgentEvent {
  return event.type === 'error' && event.message.endsWith(GROK_ENTITLEMENT_HINT)
    ? { ...event, message: event.message.replace(/^acp \w+ failed: /, '') }
    : event;
}
