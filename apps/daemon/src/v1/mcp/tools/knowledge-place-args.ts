import { z } from 'zod';

import { KNOWLEDGE_PLACE_NAME_MAX_CHARS } from '../../knowledge/knowledge.types';
import type { ToolArgs } from '../mcp.types';
import { readToolArgs, toolInputSchema } from './tool-args';

/** Another place a knowledge call acts in, instead of the run's own. */
const NamedPlaceSchema = z.object({
  project: z
    .string()
    .trim()
    .min(1)
    .max(KNOWLEDGE_PLACE_NAME_MAX_CHARS)
    .optional()
    .describe(
      "Act in another project: its `id`, as list_projects names it. Leave it out for this chat's own places.",
    ),
  team: z
    .string()
    .trim()
    .min(1)
    .max(KNOWLEDGE_PLACE_NAME_MAX_CHARS)
    .optional()
    .describe(
      "Act in a team's knowledge: its slug, as read_teams names it. Leave it out for this chat's own places.",
    ),
});

/** The places a chat may name: any, a team alone, or none but its own. */
export type NameablePlaces = 'any' | 'team' | null;

/** The arguments as a listing shows them, `team` alone where only a team may be named. */
export function knowledgePlaceProperties(
  nameable: Exclude<NameablePlaces, null>,
): Record<string, unknown> {
  const properties = toolInputSchema(NamedPlaceSchema).properties as Record<
    string,
    unknown
  >;
  return nameable === 'any' ? properties : { team: properties.team };
}

export interface KnowledgePlaceArgs {
  /** The place named, or null when the call names none. */
  named: { projectId: string | null; teamSlug: string | null } | null;
  /** The call's other arguments, for the tool's own reader. */
  rest: Record<string, unknown>;
}

/**
 * Takes the places a chat may name out of a call's arguments, leaving any other
 * for the tool's own reader to refuse as unknown. Never throws.
 */
export function readKnowledgePlaceArgs(
  args: Record<string, unknown>,
  nameable: Exclude<NameablePlaces, null>,
): ToolArgs<KnowledgePlaceArgs> {
  const { project: projectArg, team, ...others } = args;
  const project = nameable === 'any' ? projectArg : undefined;
  const rest =
    nameable === 'any' || projectArg === undefined
      ? others
      : { ...others, project: projectArg };
  const read = readToolArgs(NamedPlaceSchema, { project, team });
  if (!read.ok) {
    return read;
  }
  const projectId = read.query.project ?? null;
  const teamSlug = read.query.team ?? null;
  return {
    ok: true,
    query: {
      named:
        projectId === null && teamSlug === null
          ? null
          : { projectId, teamSlug },
      rest,
    },
  };
}
