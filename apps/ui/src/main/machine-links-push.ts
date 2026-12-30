import { z } from 'zod';

import type { DaemonHandle } from '../shared/contracts';
import type { GitIdentity, MachineLink } from '../shared/machines';
import { DaemonConfigPush, PUSH_TIMEOUT_MS } from './daemon-config-push';
import { MAIN_TOKEN_HEADER } from './machine-chats/daemon-json';

/**
 * Hands the daemon the user's machines that chats can run on
 * (`PUT /v1/machines/links`) — see {@link DaemonConfigPush}. Until the first
 * push lands the daemon offers no machine.
 *
 * TWIN PARSER: `MachineLinksConfigSchema` in
 * `apps/daemon/src/v1/machines/machines.types.ts`.
 */
export interface MachineLinksConfig {
  machines: MachineLink[];
  gitIdentity: GitIdentity | null;
  /** The port of this Mac its daemon asks for a chat's code at. */
  codeDoor: number | null;
}

export class MachineLinksPush extends DaemonConfigPush<MachineLinksConfig> {
  constructor(
    mainToken: () => string | null,
    report: (message: string) => void,
    fetchImpl: typeof fetch = fetch,
  ) {
    super(
      {
        path: '/v1/machines/links',
        what: 'the list of machines',
        untilSaved: 'chats on them wait until it is sent again',
        proof: () => {
          const token = mainToken();
          if (token === null) {
            throw new Error('it is still starting');
          }
          return { [MAIN_TOKEN_HEADER]: token };
        },
      },
      report,
      fetchImpl,
    );
  }
}

/** TWIN: `MachinePlacesSchema` in the daemon's `machines.types.ts`, of which only these are read here. */
const placesSchema = z.object({
  machines: z.array(z.object({ location: z.string(), state: z.string() })),
});

/**
 * What the daemon says of each machine now (`GET /v1/machines`). It learns
 * whether it can share chats with one a moment after it is told of it, so it
 * is asked, not answered. Null when it does not answer: the next ask finds out.
 */
export async function askMachinePlaces(
  handle: DaemonHandle | null,
  fetchImpl: typeof fetch = fetch,
): Promise<z.infer<typeof placesSchema>['machines'] | null> {
  if (handle === null) {
    return null;
  }
  try {
    const answer = await fetchImpl(
      `http://${handle.host}:${handle.port}/v1/machines`,
      {
        headers: { authorization: `Bearer ${handle.token}` },
        signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
      },
    );
    const said = placesSchema.safeParse(answer.ok ? await answer.json() : null);
    return said.success ? said.data.machines : null;
  } catch {
    return null;
  }
}

const chatPlaceSchema = z.object({ machineId: z.string().nullable() });

/**
 * The machine a chat works on, null for this Mac. Rejects while the daemon does
 * not say, so nothing of a chat elsewhere is ever taken for this Mac's.
 */
export async function askChatMachine(
  handle: DaemonHandle | null,
  runId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  if (handle === null) {
    throw new Error('Geniro is still starting.');
  }
  const answer = await fetchImpl(
    `http://${handle.host}:${handle.port}/v1/machines/chats/${encodeURIComponent(runId)}`,
    {
      headers: { authorization: `Bearer ${handle.token}` },
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    },
  );
  if (!answer.ok) {
    throw new Error(`Geniro answered with ${answer.status}.`);
  }
  return chatPlaceSchema.parse(await answer.json()).machineId;
}

/** Long enough for a full look at a slow server; what it did not bring stays kept there. */
const LAST_LOOK_MS = 30_000;

/** Never throws: the machine is removed either way, and says itself what this Mac has not got. */
export async function askLastLook(
  handle: DaemonHandle | null,
  machineId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (handle === null) {
    return;
  }
  await fetchImpl(
    `http://${handle.host}:${handle.port}/v1/machines/${encodeURIComponent(machineId)}/look`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${handle.token}` },
      signal: AbortSignal.timeout(LAST_LOOK_MS),
    },
  ).catch(() => undefined);
}
