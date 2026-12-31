import { BadRequestException } from '@packages/common';
import { parseDocument } from 'yaml';

import { serializeYaml } from '../../../utils/yaml-merge';
import {
  compactChanges,
  readOrNull,
} from '../../agent-library/utils/saved-agent-yaml';
import {
  type BasedTeamDefinition,
  BasedTeamDefinitionSchema,
  type OwnTeamDefinition,
  OwnTeamDefinitionSchema,
  type Team,
  type TeamChanges,
  type TeamOverlayMember,
} from '../teams.types';
import { readTeamDocument } from './team-yaml';

/** A team file as written: by reference, on a base, or with its members still whole inside it. */
export type TeamDocument =
  | { kind: 'own'; definition: OwnTeamDefinition }
  | { kind: 'based'; definition: BasedTeamDefinition }
  | { kind: 'inline'; team: Team; place: TeamPlace };

export interface TeamPlace {
  project?: string;
  insteadOf?: string;
}

function invalid(message: string): never {
  throw new BadRequestException('TEAM_YAML_INVALID', message);
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function readTeamDefinition(value: unknown): TeamDocument {
  const doc = record(value);
  if (doc !== null && 'basedOn' in doc) {
    const parsed = BasedTeamDefinitionSchema.safeParse({
      ...doc,
      changes: doc.changes ?? {},
    });
    return parsed.success
      ? { kind: 'based', definition: parsed.data }
      : invalid(issuesOf(parsed.error.issues));
  }
  const members = doc?.members;
  if (
    doc !== null &&
    Array.isArray(members) &&
    members.some((member) => record(member)?.uses !== undefined)
  ) {
    const parsed = OwnTeamDefinitionSchema.safeParse({
      ...doc,
      instructionBlocks: Array.isArray(doc.instructionBlocks)
        ? doc.instructionBlocks.map((block: unknown) => {
            const entry = record(block) ?? {};
            return {
              ...entry,
              text: entry.text ?? '',
              audience: entry.audience ?? 'everyone',
            };
          })
        : [],
    });
    return parsed.success
      ? { kind: 'own', definition: parsed.data }
      : invalid(issuesOf(parsed.error.issues));
  }
  return {
    kind: 'inline',
    team: readTeamDocument(value).team,
    place: {
      ...(typeof doc?.project === 'string' ? { project: doc.project } : {}),
      ...(typeof doc?.insteadOf === 'string'
        ? { insteadOf: doc.insteadOf }
        : {}),
    },
  };
}

function issuesOf(
  issues: readonly { path: PropertyKey[]; message: string }[],
): string {
  return issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
}

export function parseTeamDefinition(source: string): TeamDocument {
  const doc = parseDocument(source);
  if (doc.errors.length > 0) {
    return invalid(`YAML parse error: ${doc.errors[0]!.message}`);
  }
  return readTeamDefinition(doc.toJS());
}

/** What a team file by reference or on a base says; one with its members whole inside is written anew. */
function knownOf(existing: string | null | undefined): object | null {
  const document = existing
    ? readOrNull(() => parseTeamDefinition(existing))
    : null;
  return document === null || document.kind === 'inline'
    ? null
    : document.definition;
}

export function serializeOwnTeam(
  definition: OwnTeamDefinition,
  existing?: string | null,
): string {
  const { name, description, project, insteadOf, lead, members, ...rest } =
    definition;
  return serializeYaml(
    {
      name,
      description,
      project,
      insteadOf,
      lead,
      members: members.map(({ changes, ...ref }) => {
        const kept = changes === undefined ? {} : compactMemberChange(changes);
        return Object.keys(kept).length === 0 ? ref : { ...ref, changes: kept };
      }),
      ...rest,
    },
    existing,
    knownOf(existing),
  );
}

export function serializeBasedTeam(
  definition: BasedTeamDefinition,
  existing?: string | null,
): string {
  return serializeYaml(
    { ...definition, changes: compactTeamChanges(definition.changes) },
    existing,
    knownOf(existing),
  );
}

export function compactMemberChange(
  change: TeamOverlayMember,
): TeamOverlayMember {
  return compactChanges(change);
}

/** Differences with the empty ones dropped, so one taken back leaves no key behind. */
export function compactTeamChanges(changes: TeamChanges): TeamChanges {
  const { members, allMembers, ...rest } = changes;
  const keptMembers = Object.fromEntries(
    Object.entries(members ?? {}).flatMap(([id, change]) => {
      const kept = compactMemberChange(change);
      return Object.keys(kept).length === 0 ? [] : [[id, kept]];
    }),
  );
  const keptAll = Object.fromEntries(
    Object.entries(allMembers ?? {}).filter(
      ([, value]) => value !== undefined && Object.keys(value).length > 0,
    ),
  );
  const kept = Object.fromEntries(
    Object.entries({
      ...rest,
      allMembers: keptAll,
      members: keptMembers,
    }).filter(
      ([, value]) =>
        value !== undefined &&
        (Array.isArray(value)
          ? value.length > 0
          : typeof value !== 'object' || Object.keys(value).length > 0),
    ),
  );
  return kept;
}
