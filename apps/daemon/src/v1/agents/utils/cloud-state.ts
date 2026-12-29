import { z } from 'zod';

import { AgentKindSchema } from '../../runs/runs.types';

/** Where a chat runs when it is not this Mac; null on the run is this Mac. */
export const CLOUD_LOCATION = 'cloud';

/**
 * How a turn in a vendor's cloud ended when nobody here can say. `not-confirmed`:
 * a request to the vendor may or may not have been taken. `unknown`: the agent
 * went on without us. `asked`: it waits for an answer on the vendor's site.
 */
export const CloudOutcomeSchema = z
  .enum(['not-confirmed', 'unknown', 'asked'])
  .meta({ id: 'CloudOutcome' });
export type CloudOutcome = z.infer<typeof CloudOutcomeSchema>;

/**
 * What the vendor said of a message sent to the agent at work. `steered`: its
 * run has it, or the next one does when the run ended first. `queued`: a run of
 * its own follows. `unclear`: no answer came.
 */
const CloudDeliverySchema = z.object({
  id: z.string(),
  answer: z.enum(['steered', 'queued', 'unclear']),
});
export type CloudDelivery = z.infer<typeof CloudDeliverySchema>;

const CloudSpentSchema = z.object({
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
  durationMs: z.number().nullable(),
});
export type CloudSpent = z.infer<typeof CloudSpentSchema>;

/** The vendor's side of a chat (`Run.remoteState`): what finds the agent again after a restart. No secrets. */
const CloudStateSchema = z.object({
  /** Whose cloud it is: the CLI of the chat. */
  agent: AgentKindSchema,
  /** The project folder here, which names the repository. The agent never sees it. */
  folder: z.string().nullable().default(null),
  repositoryUrl: z.string().nullable().default(null),
  ref: z.string().nullable().default(null),
  agentId: z.string().nullable().default(null),
  runId: z.string().nullable().default(null),
  /** The newest event of `runId` whose row is written. */
  lastEventId: z.string().nullable().default(null),
  url: z.string().nullable().default(null),
  branch: z.string().nullable().default(null),
  /** Calls of `runId` with a row and no result yet. */
  openCalls: z.array(z.string()).default([]),
  /** What the turn's earlier runs used, written with the step to the run after them. */
  spent: CloudSpentSchema.nullable().catch(null).default(null),
  /** A digest of the last words written, so a result that repeats them is not. */
  lastText: z.string().nullable().default(null),
  /** A message was being sent when this was written. */
  sending: z.boolean().default(false),
  /** Messages sent into the turn, until a run after `runId` is known to have taken them. */
  deliveries: z.array(CloudDeliverySchema).default([]),
  /** The user's Stop has yet to be confirmed; kept on a chat whose turn ended without it. */
  stopping: z.boolean().default(false),
  outcome: CloudOutcomeSchema.nullable().catch(null).default(null),
});
export type CloudState = z.infer<typeof CloudStateSchema>;

/** The refusals of a start that waits for the user: a key, a push, a sign-in, a setting. */
export const CLOUD_REFUSALS: ReadonlySet<string> = new Set([
  'CLOUD_KEY_MISSING',
  'CLOUD_NO_REPOSITORY',
  'CLOUD_BRANCH_NOT_PUSHED',
  'CLOUD_UNAVAILABLE',
  'REMOTE_WORK_OFF',
]);

/** Whether the run works in a vendor's cloud, where nothing of this Mac reaches it. */
export function isCloudRun(run: { location?: string | null }): boolean {
  return run.location === CLOUD_LOCATION;
}

export function newCloudState(
  place: Pick<CloudState, 'agent' | 'folder' | 'repositoryUrl' | 'ref'>,
): CloudState {
  return CloudStateSchema.parse(place);
}

/** Null for a chat on this Mac, and for a column that cannot be read. */
export function readCloudState(stored: string | null): CloudState | null {
  if (stored === null) {
    return null;
  }
  try {
    return CloudStateSchema.parse(JSON.parse(stored));
  } catch {
    return null;
  }
}
