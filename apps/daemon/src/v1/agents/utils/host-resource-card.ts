import {
  HOST_READ_SETTINGS_TOOL,
  HOST_RESOURCE_CARD_TOOLS,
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
  };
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
  outcome?: 'saved' | 'not-saved';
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
    default:
      return {};
  }
}

/** What the agent is told about its card. */
export function hostResourceResultText(
  outcome: HostResourceOutcome,
  card: Pick<HostResourceCard, 'input'>,
): string {
  const what = card.input.summary;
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
      return `Nothing changed: the user declined "${what}". Ask what to change before proposing it again. Nothing was written: read the resource again before describing its values, and do not raise another card unless the user asks.`;
    case 'posted':
      return `The card "${what}" is on the user's screen. END YOUR TURN: the user's answer arrives as your next message.`;
    case 'not-saved':
      return `Not saved: ${outcome.reason}. Read the current state again before proposing another change. Nothing was written: read the resource again before describing its values, and do not raise another card unless the user asks.`;
    case 'unavailable':
      return `Nothing changed: ${outcome.reason}.`;
  }
}
