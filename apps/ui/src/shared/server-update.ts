import { z } from 'zod';

/**
 * What a server says to the Mac that has a newer Geniro.
 * - `running`: it brings that version in now.
 * - `busy`: an agent works there; ask later.
 * - `failed`: it tried this version once, and runs the one before.
 * - `current`: it runs that version or a newer one.
 * - `off`: its owner updates it by hand.
 */
export const serverUpdateSchema = z.object({
  state: z.enum(['running', 'busy', 'failed', 'current', 'off']),
  /** Why it failed. */
  problem: z.string().max(1_000).nullable(),
});
export type ServerUpdate = z.infer<typeof serverUpdateSchema>;
