import { BadRequestException } from '@packages/common';

import {
  INSTRUCTION_BLOCK_EVERYONE,
  type InstructionBlock,
  type Team,
  type TeamChanges,
  type TeamMember,
  type TeamOverlayMemberSettings,
} from '../teams.types';
import { OVERLAY_MODEL_FIELDS, overlayBlockId } from './team-overlay';
import { triggerMemberId } from './team-roster';
import { sameJson } from './team-split';

const LIST_FIELDS = [
  'pool',
  'mcpDisabled',
  'mcpAllowed',
  'mcpRegistryDisabled',
] as const satisfies readonly (keyof TeamMember)[];

const SETTING_FIELDS = [
  'agent',
  ...OVERLAY_MODEL_FIELDS,
] as const satisfies readonly (keyof TeamOverlayMemberSettings)[];

export interface PlacedEdit {
  base: Team;
  changes: TeamChanges;
}

function notPlaced(what: string): never {
  throw new BadRequestException(
    'TEAM_NOT_PLACED',
    `${what}. Send the shared team's part as edits of the shared team, and what only this team has as its overlay.`,
  );
}

function put<T extends object>(target: T, key: keyof T, value: unknown): void {
  if (value === undefined) {
    delete target[key];
  } else {
    (target as Record<keyof T, unknown>)[key] = value;
  }
}

/**
 * An edit of a based team as it runs, put where each part lives: who a member
 * is, the shared blocks and the stages go to the base; a setting goes where
 * its value comes from now; a new block, this team's own ones and leaving a
 * member out stay with this team. Refused unless `assembled` gives exactly
 * `after` back.
 */
export function placeEdit(input: {
  base: Team;
  changes: TeamChanges;
  before: Team;
  after: Team;
  /** The scope this team's own blocks run under. */
  scope: string;
  assembled: (edit: PlacedEdit) => Team;
}): PlacedEdit {
  const { before, after, scope } = input;
  if (before.name !== after.name) {
    return notPlaced('A team is renamed on its own page');
  }
  const { base, changes } = structuredCloneOf({
    base: input.base,
    changes: input.changes,
  });
  for (const key of [
    'description',
    'maxActiveTurns',
    'stages',
    'lessons',
    'commitAttribution',
  ] as const) {
    if (!sameJson(before[key], after[key])) {
      put(base, key, after[key]);
    }
  }
  const lead = triggerMemberId(after);
  if (lead !== null && lead !== triggerMemberId(before)) {
    if (changes.lead === undefined) {
      base.triggers = after.triggers;
    } else {
      changes.lead = lead;
    }
  }
  placeMembers(base, changes, before, after);
  placeBlocks(base, changes, before, after, scope);
  const edit = { base, changes };
  const known = new Set(before.instructionBlocks.map((block) => block.id));
  const landed: Team = {
    ...after,
    instructionBlocks: after.instructionBlocks.map((block) =>
      known.has(block.id)
        ? block
        : {
            ...block,
            id: overlayBlockId(scope, localBlockId(scope, block.id)),
          },
    ),
  };
  if (!sameJson(input.assembled(edit), landed)) {
    return notPlaced(
      'This edit cannot be split between the shared team and this one',
    );
  }
  return edit;
}

function placeMembers(
  base: Team,
  changes: TeamChanges,
  before: Team,
  after: Team,
): void {
  const was = new Map(before.members.map((member) => [member.id, member]));
  const shared = new Map(base.members.map((member) => [member.id, member]));
  const stays = new Set(after.members.map((member) => member.id));
  for (const id of was.keys()) {
    if (stays.has(id)) {
      continue;
    }
    if (shared.has(id)) {
      changes.without = [...new Set([...(changes.without ?? []), id])];
    } else {
      changes.add = changes.add?.filter((ref) => ref.id !== id);
    }
  }
  for (const next of after.members) {
    const member = was.get(next.id);
    if (member === undefined) {
      return notPlaced(
        `${next.name} is not a saved agent of this team yet: save it with save_agent, then name it in the overlay's \`add\``,
      );
    }
    if (sameJson(member, next)) {
      continue;
    }
    const target = shared.get(next.id);
    const own = changes.members?.[next.id];
    const change = { ...own, settings: { ...own?.settings } };
    const cliMoved = member.agent !== next.agent;
    if (cliMoved && own?.settings !== undefined) {
      change.settings = Object.fromEntries(
        SETTING_FIELDS.flatMap((field) =>
          next[field] === undefined ? [] : [[field, next[field]]],
        ),
      );
      delete change.forAgent;
    } else {
      for (const field of SETTING_FIELDS) {
        if (sameJson(member[field], next[field])) {
          continue;
        }
        if (
          target === undefined ||
          own?.settings?.[field] !== undefined ||
          own?.settings?.agent !== undefined
        ) {
          put(change.settings, field, next[field]);
        } else {
          put(target, field, next[field]);
        }
      }
    }
    for (const field of LIST_FIELDS) {
      if (sameJson(member[field], next[field])) {
        continue;
      }
      if (target === undefined || own?.[field] !== undefined) {
        put(change, field, next[field] ?? (field === 'mcpAllowed' ? null : []));
      } else {
        put(target, field, next[field]);
      }
    }
    if (member.instructions !== next.instructions) {
      const extra = own?.extraInstructions?.trim();
      const text = next.instructions ?? '';
      if (target === undefined) {
        return notPlaced(`${next.name} is changed on its own page`);
      }
      if (extra && text !== extra && !text.endsWith(`\n\n${extra}`)) {
        return notPlaced(
          `${next.name}'s new instructions no longer end with the text this team adds to them`,
        );
      }
      put(
        target,
        'instructions',
        extra === undefined || extra === ''
          ? next.instructions
          : text === extra
            ? undefined
            : text.slice(0, -extra.length - 2),
      );
    }
    for (const field of [
      'name',
      'role',
      'character',
      'avatar',
      'commitEmail',
    ] as const) {
      if (sameJson(member[field], next[field])) {
        continue;
      }
      if (target === undefined) {
        return notPlaced(`${next.name} is changed on its own page`);
      }
      put(target, field, next[field]);
    }
    if (Object.keys(change.settings).length === 0) {
      delete (change as { settings?: unknown }).settings;
    }
    if (own !== undefined || Object.keys(change).length > 0) {
      changes.members = { ...changes.members, [next.id]: change };
    }
  }
}

/** The id a team's own block is stored under, from the one it runs under. */
function localBlockId(scope: string, id: string): string {
  const prefix = overlayBlockId(scope, '');
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
}

function placeBlocks(
  base: Team,
  changes: TeamChanges,
  before: Team,
  after: Team,
  scope: string,
): void {
  const was = new Map(
    before.instructionBlocks.map((block) => [block.id, block]),
  );
  const sharedIds = new Set(base.instructionBlocks.map((block) => block.id));
  const localId = (id: string): string => localBlockId(scope, id);
  const own = new Map(
    (changes.instructionBlocks ?? []).map((block) => [block.id, block]),
  );
  for (const block of after.instructionBlocks) {
    const held = was.get(block.id);
    was.delete(block.id);
    if (held !== undefined && sameJson(held, block)) {
      continue;
    }
    if (held === undefined || !sharedIds.has(block.id)) {
      const id = localId(block.id);
      own.set(id, { ...block, id });
      if (changes.blockTexts?.[id] !== undefined) {
        const { [id]: _, ...rest } = changes.blockTexts;
        changes.blockTexts = rest;
      }
      continue;
    }
    if (changes.blockTexts?.[block.id] !== undefined) {
      const { id, ...text } = block;
      changes.blockTexts = { ...changes.blockTexts, [id]: text };
      continue;
    }
    base.instructionBlocks = base.instructionBlocks.map(
      (entry): InstructionBlock =>
        entry.id === block.id
          ? {
              ...block,
              audience: audienceOnBase(entry, held, block),
            }
          : entry,
    );
  }
  for (const id of was.keys()) {
    if (!sharedIds.has(id)) {
      own.delete(localId(id));
      if (changes.blockTexts?.[localId(id)] !== undefined) {
        const { [localId(id)]: _, ...rest } = changes.blockTexts;
        changes.blockTexts = rest;
      }
    } else if (changes.blockTexts?.[id] !== undefined) {
      changes.blocksOff = [...new Set([...(changes.blocksOff ?? []), id])];
    } else {
      base.instructionBlocks = base.instructionBlocks.filter(
        (entry) => entry.id !== id,
      );
    }
  }
  if (own.size > 0 || changes.instructionBlocks !== undefined) {
    changes.instructionBlocks = [...own.values()];
  }
}

/** The audience a shared block keeps: the edit's own, plus the members only the base still has. */
function audienceOnBase(
  shared: InstructionBlock,
  before: InstructionBlock,
  after: InstructionBlock,
): InstructionBlock['audience'] {
  if (
    after.audience === INSTRUCTION_BLOCK_EVERYONE ||
    shared.audience === INSTRUCTION_BLOCK_EVERYONE ||
    before.audience === INSTRUCTION_BLOCK_EVERYONE
  ) {
    return after.audience;
  }
  const seen = new Set(before.audience);
  return sameJson(before.audience, after.audience)
    ? shared.audience
    : [...after.audience, ...shared.audience.filter((id) => !seen.has(id))];
}

function structuredCloneOf<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
