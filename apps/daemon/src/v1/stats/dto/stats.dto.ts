import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { ScriptTurnsSchema } from '../../agents/chat.types';
import { SLUG_RE } from '../../teams/teams.types';
import {
  ScriptTurnsQuerySchema,
  TeamFiguresWireSchema,
  TeamImprovementsWireSchema,
  TeamResultsWireSchema,
  TeamStatsWireSchema,
  TeamVersionReachSchema,
  TeamVersionRestoredSchema,
  TeamVersionsWireSchema,
  ToolUsageConfigAckSchema,
  ToolUsageConfigSchema,
  ToolUsageListSchema,
  ToolUsageSubjectQuerySchema,
  ToolUsageSubjectSchema,
  UsageStatsWireSchema,
} from '../stats.types';

/**
 * HTTP DTOs for the stats route.
 *
 * Inputs are validated by the global `ZodValidationPipe` the http-server
 * installs; the response is declared with `@ZodResponse` on the controller,
 * which type-checks the handler's return value, serializes it through the
 * schema, and publishes the schema to the OpenAPI document the renderer's
 * client is generated from.
 */
export const usageStatsQuerySchema = z.object({
  /**
   * Both ends are optional, and each omission means something different: no
   * `to` is "up to now", no `from` is "as far back as the ledger goes". The
   * page's presets send both; a caller exploring the API can send neither and
   * get the whole history.
   *
   * ISO-8601 STRINGS, validated here and turned into instants by the service.
   * Not `z.coerce.date()`, which types the field as a `Date` — a type JSON
   * Schema cannot express, so nestjs-zod refuses to publish the route and the
   * daemon fails its own boot check rather than shipping a generated client
   * with a hole in it. Validating the format here still keeps the thing this
   * guards against out: an unparseable value is a 400, never an `Invalid Date`
   * that reaches the query, matches no rows, and renders as a period in which
   * nothing was spent.
   *
   * An explicit UTC offset is accepted as well as `Z`, so a caller can name a
   * local midnight without converting it first.
   */
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
});
export class UsageStatsQueryDto extends createZodDto(usageStatsQuerySchema) {}

/** What the app has spent over a period — see {@link UsageStatsWireSchema}. */
export class UsageStatsDto extends createZodDto(UsageStatsWireSchema) {}

/** Which team's versions to read: a library slug, in the library's own charset. */
export const teamVersionsQuerySchema = z.object({
  slug: z.string().min(1).regex(SLUG_RE),
});
export class TeamVersionsQueryDto extends createZodDto(
  teamVersionsQuerySchema,
) {}

/** The team a statistics route reads: a library slug, in the library's own charset. */
export const teamStatsParamsSchema = z.object({
  slug: z.string().min(1).regex(SLUG_RE),
});
export class TeamStatsParamsDto extends createZodDto(teamStatsParamsSchema) {}

/**
 * How many days back a team's figures reach, today included, by the daemon's own
 * calendar: a paired phone in another timezone asks for the same days the columns
 * are filed under. Left out, the whole history.
 */
export const teamPeriodQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(3_660).optional(),
});
export class TeamPeriodQueryDto extends createZodDto(teamPeriodQuerySchema) {}

/** One team's runs, spend, outcomes and members — see {@link TeamStatsWireSchema}. */
export class TeamStatsDto extends createZodDto(TeamStatsWireSchema) {}

/** What one team did over a period — see {@link TeamResultsWireSchema}. */
export class TeamResultsDto extends createZodDto(TeamResultsWireSchema) {}

/** How one team's work goes and what its analyses changed — see {@link TeamImprovementsWireSchema}. */
export class TeamImprovementsDto extends createZodDto(
  TeamImprovementsWireSchema,
) {}

/** One team's runs, spend and worked time — see {@link TeamFiguresWireSchema}. */
export class TeamFiguresDto extends createZodDto(TeamFiguresWireSchema) {}

/** One team's runs by team version — see {@link TeamVersionsWireSchema}. */
export class TeamVersionsDto extends createZodDto(TeamVersionsWireSchema) {}

/**
 * Write a recorded version back as the team's graph. `baseHash` is the file hash the
 * caller's copy was read at; a file changed since is refused, never overwritten.
 */
export const restoreTeamVersionSchema = z.object({
  slug: z.string().min(1).regex(SLUG_RE),
  version: z.string().regex(/^[0-9a-f]{16}$/),
  baseHash: z.string().min(1).optional(),
});
export class RestoreTeamVersionDto extends createZodDto(
  restoreTeamVersionSchema,
) {}

export class TeamVersionReachQueryDto extends createZodDto(
  restoreTeamVersionSchema.pick({ slug: true, version: true }),
) {}

/** What a restore changes beside its team — see {@link TeamVersionReachSchema}. */
export class TeamVersionReachDto extends createZodDto(TeamVersionReachSchema) {}

/** Turns with and without scripts — see {@link ScriptTurnsSchema}. */
export class ScriptTurnsDto extends createZodDto(ScriptTurnsSchema) {}

export class ScriptTurnsQueryDto extends createZodDto(ScriptTurnsQuerySchema) {}

/** The usage counters' brief — see {@link ToolUsageListSchema}. */
export class ToolUsageListDto extends createZodDto(ToolUsageListSchema) {}

/** One subject's usage and its split — see {@link ToolUsageSubjectSchema}. */
export class ToolUsageSubjectDto extends createZodDto(ToolUsageSubjectSchema) {}

/** Which subject `GET /v1/stats/tool-usage/subject` reads. */
export class ToolUsageSubjectQueryDto extends createZodDto(
  ToolUsageSubjectQuerySchema,
) {}

/** The per-call tool log's retention, pushed by the desktop app. */
export class ToolUsageConfigDto extends createZodDto(ToolUsageConfigSchema) {}

export class ToolUsageConfigAckDto extends createZodDto(
  ToolUsageConfigAckSchema,
) {}

/** The restored version and the file's new hash — see {@link TeamVersionRestoredSchema}. */
export class TeamVersionRestoredDto extends createZodDto(
  TeamVersionRestoredSchema,
) {}
