import { z } from 'zod';

import { AgentKindSchema } from '../../runs/runs.types';

/**
 * What a plain chat with a saved agent keeps of it (`Run.agentCopy`): what only
 * the agent's file says. Its model, account and approvals became the chat's own
 * settings when it started.
 */
const RunAgentCopySchema = z.object({
  name: z.string(),
  agent: AgentKindSchema,
  instructions: z.string().optional(),
  character: z.string().optional(),
  mcpDisabled: z.array(z.string()).optional(),
  mcpAllowed: z.array(z.string()).optional(),
  mcpRegistryDisabled: z.array(z.string()).optional(),
});
export type RunAgentCopy = z.infer<typeof RunAgentCopySchema>;

export function writeRunAgentCopy(copy: RunAgentCopy): string {
  return JSON.stringify(RunAgentCopySchema.parse(copy));
}

/** The stored copy, or null for a chat with no saved agent. Throws on one that does not read: its limits would be lost. */
export function readRunAgentCopy(
  stored: string | null | undefined,
): RunAgentCopy | null {
  return stored ? RunAgentCopySchema.parse(JSON.parse(stored)) : null;
}

/**
 * The copy a running chat takes from its agent's file. The lists of the CLI's
 * own servers are names in that CLI, so they stay as held once the file names
 * another one.
 */
export function followedAgentCopy(
  held: RunAgentCopy,
  file: RunAgentCopy,
): RunAgentCopy {
  return file.agent === held.agent
    ? file
    : {
        ...file,
        agent: held.agent,
        mcpDisabled: held.mcpDisabled,
        mcpAllowed: held.mcpAllowed,
      };
}
