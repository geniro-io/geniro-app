import { z } from 'zod';

import { AgentKindSchema } from '../../runs/runs.types';

/**
 * The `payload` key naming the account a turn's CLI process ran on: on the
 * turn's own ending, and on the row that hands its conversation to another pool
 * member, since such a turn writes no ending. Null where no process started.
 * Written for the daemon alone, never on the wire (`item-wire.ts`).
 */
export const TURN_ACCOUNT_KEY = 'turnAccount';

const TurnAccountSchema = z.object({
  agentKind: AgentKindSchema,
  /** Null for the CLI's default login. */
  configDir: z.string().nullable(),
  /** The model the turn asked for, null for the CLI's default. */
  model: z.string().nullable(),
});
export type TurnAccount = z.infer<typeof TurnAccountSchema>;

/** Null where the row says no process started, undefined where it says nothing. */
export function turnAccountOf(
  payload: Record<string, unknown>,
): TurnAccount | null | undefined {
  return TURN_ACCOUNT_KEY in payload
    ? (TurnAccountSchema.safeParse(payload[TURN_ACCOUNT_KEY]).data ?? null)
    : undefined;
}
