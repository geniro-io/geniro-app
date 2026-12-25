import { z } from 'zod';

import { ChatApprovalModeSchema } from '../../../agents/chat.types';
import {
  PROJECT_MAX_CONCURRENT_CEILING,
  PROJECT_NAME_MAX,
  type SaveProjectArgs,
} from '../../../projects/projects.types';
import { AgentKindSchema } from '../../../runs/runs.types';
import { AutopilotIntakeStatusSchema } from '../../../tasks/tasks.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

/** `save_project`'s arguments, read strictly: a misspelt field refuses the call. */
export const SaveProjectArgsSchema = z
  .object({
    projectId: z
      .string()
      .min(1)
      .optional()
      .describe('The project to change. Leave it out to create a new project.'),
    name: z
      .string()
      .trim()
      .min(1)
      .max(PROJECT_NAME_MAX)
      .describe('The project’s name.'),
    folder: z
      .string()
      .min(1)
      .describe(
        'The project folder, an absolute path to a folder that exists on this Mac.',
      ),
    groupId: z
      .string()
      .min(1)
      .optional()
      .describe(
        'The sidebar group the project sits in, by id (list_projects with include groups).',
      ),
    agentKind: AgentKindSchema.optional().describe(
      'The default agent for the project’s cards: a CLI name, as board_vocabulary lists it.',
    ),
    teamSlug: z
      .string()
      .min(1)
      .optional()
      .describe(
        'The default team for the project’s cards, by its library slug. Set one or an agent, not both.',
      ),
    approval: ChatApprovalModeSchema.optional().describe(
      'The approval mode of the project’s runs: ask, acceptEdits, plan or auto (auto runs without asking).',
    ),
    model: z
      .string()
      .min(1)
      .optional()
      .describe('The model of the default agent.'),
    effort: z
      .string()
      .min(1)
      .optional()
      .describe('The effort of the default agent.'),
    contextWindow: z
      .string()
      .min(1)
      .optional()
      .describe('The context window of the default agent.'),
    modelParameters: z
      .record(z.string(), z.string())
      .optional()
      .describe('Model parameters as name → value.'),
    configDir: z
      .string()
      .min(1)
      .optional()
      .describe(
        'The CLI profile, as the <set:…> token list_projects or read_teams shows it. Never a path.',
      ),
    createWorktree: z
      .boolean()
      .optional()
      .describe(
        'Whether each card’s run gets a git worktree and branch of its own (the default). false: its agent works in the project folder’s current checkout, on the branch it has out.',
      ),
    autopilotEnabled: z
      .boolean()
      .optional()
      .describe(
        'Whether the autopilot starts agents on the project’s cards by itself.',
      ),
    autopilotIntakeStatus: AutopilotIntakeStatusSchema.optional().describe(
      'The column the autopilot takes cards from; never done.',
    ),
    autopilotMaxConcurrent: z
      .number()
      .int()
      .min(1)
      .max(PROJECT_MAX_CONCURRENT_CEILING)
      .optional()
      .describe('How many agents the autopilot runs at once.'),
  })
  .strict();

export function readSaveProjectArgs(
  args: Record<string, unknown>,
): ToolArgs<SaveProjectArgs> {
  return readToolArgs<SaveProjectArgs>(SaveProjectArgsSchema, args);
}
