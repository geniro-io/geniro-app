import { z } from 'zod';

import {
  MemberAvatarSchema,
  SLUG_RE,
  TeamMemberSchema,
  TeamOverlayMemberSchema,
} from '../teams/teams.types';

export const AGENTS_DIR_NAME = 'agents';
export const AGENT_SUFFIX = '.agent.yaml';
export const SAVED_AGENT_ID_RE = SLUG_RE;

/** A saved agent as it runs: every member field but the id, which the file's name is. */
export const SavedAgentSchema = TeamMemberSchema.omit({ id: true }).meta({
  id: 'SavedAgent',
});
export type SavedAgent = z.infer<typeof SavedAgentSchema>;

/** Where chats with an agent run: `machine:<id>` is a machine of Settings → Machines; none is this Mac. */
const AgentLocationSchema = z.string().min(1).max(200);

export const SavedAgentChangesSchema = TeamOverlayMemberSchema.extend({
  role: SavedAgentSchema.shape.role,
  character: SavedAgentSchema.shape.character,
  avatar: MemberAvatarSchema.optional(),
  commitEmail: SavedAgentSchema.shape.commitEmail,
  callable: z
    .boolean()
    .optional()
    .describe("Can be called by other agents; omitted = the base agent's"),
  location: AgentLocationSchema.nullable()
    .optional()
    .describe("Where it runs; null = this Mac, omitted = the base agent's"),
}).meta({ id: 'SavedAgentChanges' });
export type SavedAgentChanges = z.infer<typeof SavedAgentChangesSchema>;

const placeShape = {
  project: z
    .string()
    .min(1)
    .optional()
    .describe('The one project it lives in; omitted = every project'),
  insteadOf: z
    .string()
    .regex(SAVED_AGENT_ID_RE)
    .optional()
    .describe(
      'The agent it was based on before it was made independent: in its project it still stands instead of it',
    ),
};

export const OwnAgentDefinitionSchema = SavedAgentSchema.extend({
  ...placeShape,
  callable: z.boolean().optional(),
  location: AgentLocationSchema.optional(),
}).meta({ id: 'OwnAgentDefinition' });
export type OwnAgentDefinition = z.infer<typeof OwnAgentDefinitionSchema>;

export const BasedAgentDefinitionSchema = z
  .object({
    name: SavedAgentSchema.shape.name,
    project: placeShape.project,
    basedOn: z.string().regex(SAVED_AGENT_ID_RE),
    changes: SavedAgentChangesSchema,
  })
  .meta({ id: 'BasedAgentDefinition' });
export type BasedAgentDefinition = z.infer<typeof BasedAgentDefinitionSchema>;

export type AgentDefinition = OwnAgentDefinition | BasedAgentDefinition;

export function isBasedAgent(
  definition: AgentDefinition,
): definition is BasedAgentDefinition {
  return 'basedOn' in definition;
}

export const SavedAgentWireSchema = z
  .object({
    id: z.string().describe('The slug its file is named by'),
    hash: z
      .string()
      .describe('Its version, over its file and the file it is based on'),
    projectId: z
      .string()
      .nullable()
      .describe('The one project it lives in; null = every project'),
    basedOn: z.string().nullable(),
    insteadOf: z.string().nullable(),
    callable: z
      .boolean()
      .describe('Whether an agent that was itself called may call it'),
    location: AgentLocationSchema.nullable().describe(
      '`machine:<id>`: its chats run on that machine of the user’s own; null = this Mac',
    ),
    agent: SavedAgentSchema.describe('As it runs, with its base applied'),
    changes: SavedAgentChangesSchema.nullable().describe(
      'What it keeps of its own over its base; null for an agent of its own',
    ),
    settingsAsleep: z
      .boolean()
      .describe(
        'Its own model settings were written for another CLI than the base runs now, so they do not apply',
      ),
  })
  .meta({ id: 'SavedAgentWire' });
export type SavedAgentWire = z.infer<typeof SavedAgentWireSchema>;

export const UnreadableAgentSchema = z
  .object({
    id: z.string(),
    path: z.string().describe('Absolute path of the file'),
    reason: z.string(),
  })
  .meta({ id: 'UnreadableAgent' });
export type UnreadableAgent = z.infer<typeof UnreadableAgentSchema>;

export const SavedAgentListSchema = z.object({
  agents: z.array(SavedAgentWireSchema),
  unreadable: z.array(UnreadableAgentSchema),
});
export type SavedAgentList = z.infer<typeof SavedAgentListSchema>;

export const CreateSavedAgentSchema = z.object({
  agent: SavedAgentSchema.optional().describe(
    'An agent of its own; leave out with basedOn',
  ),
  basedOn: z.string().regex(SAVED_AGENT_ID_RE).optional(),
  name: SavedAgentSchema.shape.name
    .optional()
    .describe('The name of an agent based on another'),
  projectId: z.string().min(1).nullable().optional(),
  callable: z.boolean().optional(),
  location: AgentLocationSchema.nullable().optional(),
});
export type CreateSavedAgent = z.infer<typeof CreateSavedAgentSchema>;

export const SaveSavedAgentSchema = z.object({
  name: SavedAgentSchema.shape.name.optional(),
  projectId: z.string().min(1).nullable().optional(),
  agent: SavedAgentSchema.optional().describe(
    'The whole agent, for one of its own',
  ),
  callable: z.boolean().optional(),
  location: AgentLocationSchema.nullable().optional(),
  changes: SavedAgentChangesSchema.optional().describe(
    'All of its own differences, for one based on another',
  ),
  baseHash: z
    .string()
    .optional()
    .describe('The hash it was read at; a newer file refuses AGENT_CHANGED'),
});
export type SaveSavedAgent = z.infer<typeof SaveSavedAgentSchema>;

export const LIBRARY_PLACE_KINDS = [
  'agent',
  'team',
  'project',
  'task',
  'schedule',
  'run-config',
  'trigger',
] as const;

export const LibraryPlaceSchema = z
  .object({
    kind: z.enum(LIBRARY_PLACE_KINDS),
    id: z.string(),
    name: z.string(),
    projectId: z.string().nullable(),
    ownConnectionsIn: z
      .array(z.object({ id: z.string(), name: z.string() }))
      .optional()
      .describe(
        'The teams that keep connection switches of their own for it: the place itself, or a team based on it',
      ),
  })
  .meta({ id: 'LibraryPlace' });
export type LibraryPlace = z.infer<typeof LibraryPlaceSchema>;

export const LibraryPlacesSchema = z.object({
  places: z.array(LibraryPlaceSchema),
});

/** What the move to saved agents did to this library, shown once after it (`<userData>/agent-library-report.json`). */
export const AgentLibraryMigrationReportSchema = z
  .object({
    at: z.string(),
    backupDir: z.string(),
    agents: z.array(
      z.object({ id: z.string(), name: z.string(), team: z.string() }),
    ),
    teams: z.array(z.object({ slug: z.string(), name: z.string() })),
    based: z.array(
      z.object({ slug: z.string(), name: z.string(), projectName: z.string() }),
    ),
    projectAgents: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        projectName: z.string(),
        worker: z.boolean(),
      }),
    ),
    /** Cards and schedules that had taken a model, mode or account from their project and now name it themselves. */
    settled: z.object({
      tasks: z.number().int(),
      schedules: z.number().int(),
    }),
    notApplied: z.array(z.object({ what: z.string(), reason: z.string() })),
  })
  .meta({ id: 'AgentLibraryMigrationReport' });
export type AgentLibraryMigrationReport = z.infer<
  typeof AgentLibraryMigrationReportSchema
>;

/** Removed once the user closes the window that shows it. */
export const AGENT_LIBRARY_REPORT_FILE = 'agent-library-report.json';
