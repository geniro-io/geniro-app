import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { LibraryPlacesSchema } from '../../agent-library/agent-library.types';
import {
  AgentOptionsSchema,
  commitShaSchema,
  CustomInstructionsSchema,
  ReplyLanguageSchema,
  RunLocationSchema,
} from '../../agents/chat.types';
import { messageImagesSchema } from '../../agents/dto/chat.dto';
import { TEAM_MEMORY_FATES } from '../../memory/memory.types';
import {
  KNOWLEDGE_FATES,
  KnowledgeRenamedSchema,
} from '../../projects/projects.types';
import {
  AnalysisJudgeCheckSchema,
  AnalysisJudgeQuerySchema,
  AnalysisRunsCountSchema,
  AnalysisRunsQuerySchema,
  FreshSessionBasesWireSchema,
  InstructionSizesWireSchema,
  MemberHealthSchema,
  NodeStateWireSchema,
  OwnTeamDefinitionSchema,
  ResetWakesCancelledSchema,
  RunTeamSnapshotWireSchema,
  SetPoolMemberRequestSchema,
  SetPoolMemberResultSchema,
  SetRunMemberApprovalRequestSchema,
  SetRunMemberApprovalResultSchema,
  SetRunMemberAutoCompactRequestSchema,
  SetRunMemberAutoCompactResultSchema,
  SetRunMemberConnectionsRequestSchema,
  SetRunMemberSettingsRequestSchema,
  SetRunMemberSettingsResultSchema,
  StageMoveRequestSchema,
  StageMoveResultSchema,
  StartTeamChatSchema,
  TeamAvatarDataSchema,
  TeamAvatarIdSchema,
  TeamAvatarUploadSchema,
  TeamChangesSchema,
  TeamChatsDiscardedSchema,
  TeamHealthSchema,
  TeamLoggedChangesSchema,
  TeamSchema,
  TeamSummarySchema,
  TeamWireSchema,
  UnreadableTeamSchema,
} from '../teams.types';

/**
 * HTTP DTOs for the team-library routes. Inputs are validated by the global
 * `ZodValidationPipe`; outputs are declared with `@ZodResponse`. The team
 * body reuses the domain `TeamSchema` — the same shape the YAML files hold,
 * and the same shape the read routes return, so the generated client carries a
 * single `Team` type the builder can round-trip. Import/export paths are
 * absolute file paths the user picked in a native dialog (loopback +
 * token-gated surface).
 */
export const createTeamSchema = z.object({
  slug: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-_]*$/)
    .optional(),
  team: TeamSchema,
});
export class CreateTeamDto extends createZodDto(createTeamSchema) {}

export class CreateTeamOfAgentsDto extends createZodDto(
  z.object({ definition: OwnTeamDefinitionSchema }),
) {}

const teamPlaceNameSchema = TeamSchema.shape.name;
const teamBaseHashSchema = z
  .string()
  .optional()
  .describe('The hash the team was read at; a newer one refuses TEAM_CHANGED');

export class CreateBasedTeamDto extends createZodDto(
  z.object({
    name: teamPlaceNameSchema,
    projectId: z
      .string()
      .min(1)
      .nullable()
      .describe('The one project it lives in; null = every project'),
  }),
) {}

export class SaveTeamDefinitionDto extends createZodDto(
  z.object({
    definition: OwnTeamDefinitionSchema,
    baseHash: teamBaseHashSchema,
  }),
) {}

export class SaveTeamChangesDto extends createZodDto(
  z.object({
    changes: TeamChangesSchema.describe(
      'Everything the team keeps of its own over its base',
    ),
    baseHash: teamBaseHashSchema,
  }),
) {}

export class PlaceTeamDto extends createZodDto(
  z.object({
    name: teamPlaceNameSchema.optional(),
    projectId: z.string().min(1).nullable().optional(),
    baseHash: teamBaseHashSchema,
  }),
) {}

export class TeamPlacesDto extends createZodDto(LibraryPlacesSchema) {}

/** What geniro wrote into a team's own file, newest first. */
export class TeamLoggedChangesDto extends createZodDto(
  TeamLoggedChangesSchema,
) {}

export const saveTeamSchema = z.object({
  team: TeamSchema,
  baseHash: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe(
      'The `hash` of the version this save was made from; a file changed since is refused 409 TEAM_CHANGED',
    ),
});
export class SaveTeamDto extends createZodDto(saveTeamSchema) {}

/**
 * The team as the team editor holds it — saved or not — plus the two
 * run settings the instruction block carries, which live in the Electron
 * process's `settings.json` and so are sent the way a run start sends them.
 */
export const measureInstructionSizesSchema = z.object({
  team: TeamSchema,
  customInstructions: CustomInstructionsSchema.optional(),
  replyLanguage: ReplyLanguageSchema.optional(),
});
export class MeasureInstructionSizesDto extends createZodDto(
  measureInstructionSizesSchema,
) {}

export class InstructionSizesDto extends createZodDto(
  InstructionSizesWireSchema,
) {}

/** The run settings Geniro's instruction block is measured with, sent the way a run start sends them. */
export const measureFreshSessionBasesSchema = z.object({
  customInstructions: CustomInstructionsSchema.optional(),
  replyLanguage: ReplyLanguageSchema.optional(),
});
export class MeasureFreshSessionBasesDto extends createZodDto(
  measureFreshSessionBasesSchema,
) {}

export class FreshSessionBasesDto extends createZodDto(
  FreshSessionBasesWireSchema,
) {}

export const runTeamSchema = z
  .object({
    /** The id the new run takes, as a chat's (`createChatSchema.runId`). */
    runId: z.uuid().optional(),
    /** Shared working folder every member runs in (validated server-side). */
    cwd: z.string().min(1),
    /**
     * The user's task — the trigger member's first message. May be empty when images
     * carry the message, exactly as a chat message may.
     */
    prompt: z.string(),
    /** Pasted images, delivered to the trigger member. */
    images: messageImagesSchema.optional(),
    /**
     * The app's global custom instructions, snapshotted onto the run exactly as
     * a chat snapshots them (`createChatSchema.customInstructions`).
     *
     * Sent by the client for the same reason: the value lives in the Electron
     * process's `settings.json`, which the daemon never opens. Every member
     * composes it BEHIND its own `instructions`, so a member authored for one
     * job still outranks a standing preference.
     */
    customInstructions: CustomInstructionsSchema.optional(),
    /** The user's reply language, snapshotted onto the run like a chat's. */
    replyLanguage: ReplyLanguageSchema.optional(),
    /**
     * The user's per-CLI switches; the run records the copy it was created with
     * ({@link Run.agentOptions}), and each member's turn carries its own CLI's
     * current slice.
     */
    agentOptions: AgentOptionsSchema.optional(),
    /**
     * The folder's commit and dirty flag when the run starts, read by the client as a
     * chat create reads them — what the folder's line totals are measured against.
     */
    startSha: commitShaSchema.optional(),
    startDirty: z.boolean().optional(),
    /**
     * The project this run is started under by choice, reaching every member
     * (`createChatSchema.projectId`): an id binds it, null means none,
     * omitted leaves it to the folder.
     */
    projectId: z.string().min(1).nullable().optional(),
    location: RunLocationSchema.nullable()
      .optional()
      .describe('Omitted: the place a saved agent names; null: this Mac'),
  })
  .refine(
    (dto) => dto.prompt.trim().length > 0 || (dto.images?.length ?? 0) > 0,
    'a team run needs a task or at least one image',
  );
export class RunTeamDto extends createZodDto(runTeamSchema) {}

/**
 * The composer settings the builder's chat panel opens its conversation with.
 * The schema is picked from the chat-create one, so every chip states the same
 * bound on both routes — see `StartTeamChatSchema`.
 */
export class StartTeamChatDto extends createZodDto(StartTeamChatSchema) {}

// ── Responses ───────────────────────────────────────────────────────────────

/** How many team-editing chats a discard destroyed. */
export class TeamChatsDiscardedDto extends createZodDto(
  TeamChatsDiscardedSchema,
) {}

/** One team definition addressed by its library slug. */
export class TeamFileDto extends createZodDto(TeamWireSchema) {}

/** The team ONE run runs — its own copy, not the library's current one. */
export class RunTeamSnapshotDto extends createZodDto(
  RunTeamSnapshotWireSchema,
) {}

/** A team as listed from the library (counts, no full definition). */
export class TeamSummaryDto extends createZodDto(TeamSummarySchema) {}

/** A library file that does not load as a team, and why. */
export class UnreadableTeamDto extends createZodDto(UnreadableTeamSchema) {}

/** Per-member execution state of one team run. */
export class NodeStateDto extends createZodDto(NodeStateWireSchema) {}

/** The calls a cancelled usage-limit continue will no longer pick up. */
export class ResetWakesCancelledDto extends createZodDto(
  ResetWakesCancelledSchema,
) {}

/** A member's picture as the user picked it, base64 in JSON like every other body here. */
export class UploadTeamAvatarDto extends createZodDto(TeamAvatarUploadSchema) {}

/** Where an uploaded picture was stored. */
export class TeamAvatarIdDto extends createZodDto(TeamAvatarIdSchema) {}

/** A stored picture as a data URI — an `<img src>` cannot carry the bearer token. */
export class TeamAvatarDataDto extends createZodDto(TeamAvatarDataSchema) {}

/** Acknowledgement of a delete — a library team, or one run's history. */
export class TeamDeletedDto extends createZodDto(
  z.object({ deleted: z.boolean() }),
) {}

/** Which stalled call the user's press settled. */
export class StalledCallSettledDto extends createZodDto(
  z.object({ callId: z.string() }),
) {}

/** Acknowledgement of a library team's delete. */
export class TeamRemovedDto extends createZodDto(
  z.object({
    deleted: z.boolean(),
    knowledgeRenamed: z
      .array(KnowledgeRenamedSchema)
      .describe('Handles a move to Global changed, because Global held them'),
  }),
) {}

export class MoveTeamRunStageDto extends createZodDto(StageMoveRequestSchema) {}
export class StageMoveResultDto extends createZodDto(StageMoveResultSchema) {}
export class SetTeamRunPoolMemberDto extends createZodDto(
  SetPoolMemberRequestSchema,
) {}
export class SetPoolMemberResultDto extends createZodDto(
  SetPoolMemberResultSchema,
) {}
export class SetRunMemberConnectionsDto extends createZodDto(
  SetRunMemberConnectionsRequestSchema,
) {}
export class SetRunMemberSettingsDto extends createZodDto(
  SetRunMemberSettingsRequestSchema,
) {}
export class SetRunMemberSettingsResultDto extends createZodDto(
  SetRunMemberSettingsResultSchema,
) {}
export class SetRunMemberApprovalDto extends createZodDto(
  SetRunMemberApprovalRequestSchema,
) {}
export class SetRunMemberApprovalResultDto extends createZodDto(
  SetRunMemberApprovalResultSchema,
) {}
export class SetRunMemberAutoCompactDto extends createZodDto(
  SetRunMemberAutoCompactRequestSchema,
) {}
export class SetRunMemberAutoCompactResultDto extends createZodDto(
  SetRunMemberAutoCompactResultSchema,
) {}

export const teamHealthQuerySchema = z.object({
  projectId: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Read the team as a run in this project would run it (its overlay applies when the project defaults to the team)',
    ),
  probe: z
    .enum(['true', 'false'])
    .optional()
    .describe(
      'true also reads the MCP servers behind the cache (team page only); default false',
    ),
});
export class TeamHealthQueryDto extends createZodDto(teamHealthQuerySchema) {}

export const deleteTeamQuerySchema = z.object({
  slug: z
    .string()
    .describe(
      'The library file to delete, by the name the library lists it under',
    ),
  memories: z
    .enum(TEAM_MEMORY_FATES)
    .optional()
    .describe(
      'What happens to the entries filed under the team: forget them (restorable), keep them under the slug, or file them as global; default keep',
    ),
  forgetUpTo: z.iso
    .datetime()
    .optional()
    .describe(
      'With forget: only entries last saved at or before this are forgotten; one saved later is kept under the slug',
    ),
  knowledge: z
    .enum(KNOWLEDGE_FATES)
    .optional()
    .describe(
      'What happens to the documents filed under the team: move them to Global, or delete them; default global',
    ),
});
export class DeleteTeamQueryDto extends createZodDto(deleteTeamQuerySchema) {}

export class TeamHealthDto extends createZodDto(TeamHealthSchema) {}

export class MemberHealthDto extends createZodDto(MemberHealthSchema) {}

/** The judge an analysis would run as — see {@link AnalysisJudgeQuerySchema}. */
export class AnalysisJudgeQueryDto extends createZodDto(
  AnalysisJudgeQuerySchema,
) {}

/** Whether that judge shares the members' vendor — see {@link AnalysisJudgeCheckSchema}. */
export class AnalysisJudgeCheckDto extends createZodDto(
  AnalysisJudgeCheckSchema,
) {}

/** The period a team analysis reads — see {@link AnalysisRunsQuerySchema}. */
export class AnalysisRunsQueryDto extends createZodDto(
  AnalysisRunsQuerySchema,
) {}

/** How many runs that period holds — see {@link AnalysisRunsCountSchema}. */
export class AnalysisRunsCountDto extends createZodDto(
  AnalysisRunsCountSchema,
) {}
