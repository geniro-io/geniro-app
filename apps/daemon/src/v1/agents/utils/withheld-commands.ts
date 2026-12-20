import { BadRequestException } from '@packages/common';

import type { AgentAdapter } from '../adapters/agent-adapter';
import { withheldCommandIn } from '../adapters/utils/withheld-command.utils';

/**
 * The one refusal of a user's message that invokes a CLI command Geniro
 * withholds (`AdapterConfig.withheldCommands`), asked of every CLI the
 * message may reach: a chat's own, every member and pool member of a team.
 * Called before anything is written or started.
 */
export function refuseWithheldCommand(
  text: string,
  adapters: Iterable<Pick<AgentAdapter, 'getConfig'>>,
): void {
  for (const adapter of adapters) {
    const withheld = withheldCommandIn(
      text,
      adapter.getConfig().withheldCommands,
    );
    if (withheld !== null) {
      throw new BadRequestException('COMMAND_WITHHELD', withheld.reason);
    }
  }
}
