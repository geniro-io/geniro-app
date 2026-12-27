import { z } from 'zod';

import {
  SAVED_AGENT_ID_RE,
  SavedAgentSchema,
} from '../../../agent-library/agent-library.types';
import { toolInputSchema } from '../tool-args';

const idField = z.string().regex(SAVED_AGENT_ID_RE);

export const saveAgentArgsSchema = z
  .object({
    id: idField
      .optional()
      .describe(
        "The agent to change, by the handle list_agents names; omitted creates one. With nothing else, answers the agent's own text as it stands",
      ),
    name: SavedAgentSchema.shape.name.optional().describe('Its name'),
    basedOn: idField
      .optional()
      .describe(
        'For a new one: the agent it follows, keeping only what differs. One based on another cannot be a base',
      ),
    project: z
      .string()
      .min(1)
      .nullable()
      .optional()
      .describe(
        'Id of the one project it lives in; null = every project (the default for a new one)',
      ),
    callable: z
      .boolean()
      .optional()
      .describe(
        'Whether an agent that was itself called may call it; off for a new one',
      ),
    role: SavedAgentSchema.shape.role
      .optional()
      .describe('One line others read before they call it'),
    instructions: SavedAgentSchema.shape.instructions.describe(
      'Its private instructions, whole. For one based on another, use extraInstructions',
    ),
    extraInstructions: SavedAgentSchema.shape.instructions.describe(
      "Text added after its base's instructions; only for one based on another",
    ),
    character: SavedAgentSchema.shape.character.optional(),
    agent: SavedAgentSchema.shape.agent
      .optional()
      .describe('The CLI it runs on'),
    model: SavedAgentSchema.shape.model.nullable(),
    effort: SavedAgentSchema.shape.effort.nullable(),
    approval: SavedAgentSchema.shape.approval
      .optional()
      .describe('Tool-approval mode; a new one starts at ask'),
  })
  .strict();

export function saveAgentSchema(): Record<string, unknown> {
  return toolInputSchema(saveAgentArgsSchema);
}
