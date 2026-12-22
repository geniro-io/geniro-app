import {
  HOST_READ_SETTINGS_TOOL,
  HOST_RESOURCE_CARD_TOOLS,
  HOST_THREAD_QUESTION_CARD,
  type HostResourceCard,
  type HostResourceCardTool,
  type HostResourceOutcome,
  type ResourceCardInput,
} from '../chat.types';
import { isHostToolCall } from './host-tool';
import { asRecord } from './json-util';

const RESOURCE_TOOLS: readonly string[] = [
  ...HOST_RESOURCE_CARD_TOOLS,
  HOST_READ_SETTINGS_TOOL,
];

/**
 * Whether a permission request names one of the resource tools. Auto-approved
 * because the call itself writes nothing: a write's card is the gate, and
 * `read_settings` only reads the copy the window pushed.
 */
export function isHostResourceCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return RESOURCE_TOOLS.some((tool) =>
    isHostToolCall(serverName, toolName, tool),
  );
}

export function isResourceCardTool(
  value: unknown,
): value is HostResourceCardTool {
  return (
    typeof value === 'string' &&
    (HOST_RESOURCE_CARD_TOOLS as readonly string[]).includes(value)
  );
}

/**
 * A stored resource card read back from a run column, or null. Only the
 * envelope is checked here; the adapter that wrote the plan re-reads it at
 * write time and answers `not-saved` for one it no longer accepts.
 */
export function readHostResourceCard(value: unknown): HostResourceCard | null {
  const record = asRecord(value);
  if (record === null || !isResourceCardTool(record.toolName)) {
    return null;
  }
  const plan = asRecord(record.plan);
  const input = asRecord(record.input);
  if (
    plan === null ||
    input === null ||
    typeof input.resource !== 'string' ||
    typeof input.action !== 'string' ||
    typeof input.name !== 'string' ||
    typeof input.primary !== 'string'
  ) {
    return null;
  }
  return {
    toolName: record.toolName,
    plan,
    input: input as unknown as ResourceCardInput,
    ...(typeof record.told === 'string' ? { told: record.told } : {}),
  };
}

/**
 * Whether a pending card's Approve may come only from the Mac: a resource card
 * marked `macOnly`, or the command center's relay of one (whose own Approve
 * answers the thread's card).
 */
export function cardWaitsForMac(toolName: string, input: unknown): boolean {
  const record = asRecord(input);
  if (record === null) {
    return false;
  }
  if (toolName === HOST_THREAD_QUESTION_CARD) {
    return (
      typeof record.toolName === 'string' &&
      cardWaitsForMac(record.toolName, record.input)
    );
  }
  return isResourceCardTool(toolName) && record.macOnly === true;
}

/** What identifies a deferred resource card, so an identical re-ask adopts it. */
export function resourceCardKey(card: HostResourceCard): string {
  return `resource:${JSON.stringify({ tool: card.toolName, plan: card.plan })}`;
}

/**
 * What the card's verdict row records of a press.
 *
 * TWIN PARSER: apps/ui/src/renderer/chats/approval-card.tsx `PermissionCard`
 * reads `outcome` and `answer` off the `approval_verdict` row.
 */
export function resourceVerdict(outcome: HostResourceOutcome): {
  outcome?: 'saved' | 'not-saved' | 'not-confirmed';
  answer?: string;
} {
  switch (outcome.status) {
    case 'saved':
      return {
        outcome: 'saved',
        ...(outcome.note === undefined ? {} : { answer: outcome.note }),
      };
    case 'not-saved':
      return { outcome: 'not-saved', answer: outcome.reason };
    case 'unavailable':
      return outcome.unconfirmed === true
        ? { outcome: 'not-confirmed', answer: outcome.reason }
        : {};
    default:
      return {};
  }
}

/** What the agent is told about its card. */
export function hostResourceResultText(
  outcome: HostResourceOutcome,
  card: Pick<HostResourceCard, 'input' | 'told'>,
): string {
  const what = card.told ?? card.input.summary;
  switch (outcome.status) {
    case 'saved':
      return [
        `Done: the user pressed ${card.input.primary} — ${what}.`,
        outcome.id === undefined ? null : `id: ${outcome.id}`,
        outcome.note ?? null,
      ]
        .filter((line): line is string => line !== null)
        .join('\n');
    case 'declined':
      return `Nothing changed: the user declined "${what}". Nothing was written: read the resource again before describing its values, and raise another card only when the user asks for one.`;
    case 'posted':
      return `The card "${what}" is on the user's screen. END YOUR TURN: the user's answer arrives as your next message.`;
    case 'not-saved':
      return `Not saved: ${outcome.reason}. Nothing was written: read the resource again before describing its values, and raise another card only when the user asks for one.`;
    case 'unavailable':
      return outcome.unconfirmed === true
        ? `Not confirmed: ${outcome.reason}.`
        : `Nothing changed: ${outcome.reason}.`;
  }
}
