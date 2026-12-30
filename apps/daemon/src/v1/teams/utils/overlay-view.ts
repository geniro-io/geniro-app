import type { Team, TeamChanges, TeamMember } from '../teams.types';
import { diffTeams, type TeamDiff } from './team-diff';
import { overlayBlockId, overlayDiffText } from './team-overlay';
import { sameJson } from './team-split';

/** A based team's differences as they stand on one side of a change, and the team they make. */
export interface OverlaySide {
  changes: TeamChanges;
  team: Team;
}

/** What a change of a based team's differences does to the team its runs get. */
export interface OverlayView {
  was: Team;
  now: Team;
  diff: TeamDiff;
  /** Unified diff of every difference `diff` does not state as it is written; empty when it states them all. */
  restText: string;
}

type Fields = Record<string, unknown>;

/** A stored null is a difference of its own, never the same as none. */
function same(a: unknown, b: unknown): boolean {
  return (a === undefined) === (b === undefined) && sameJson(a, b);
}

/** Both sides of a record cut to the keys that differ and are not `stated`. */
function unstated(
  before: Fields,
  after: Fields,
  stated: (key: string) => boolean,
): [Fields, Fields] {
  const keys = [
    ...new Set([...Object.keys(before), ...Object.keys(after)]),
  ].filter((key) => !same(before[key], after[key]) && !stated(key));
  const cut = (side: Fields): Fields =>
    Object.fromEntries(
      keys.filter((key) => key in side).map((key) => [key, side[key]]),
    );
  return [cut(before), cut(after)];
}

function nested(
  before: Fields,
  after: Fields,
  split: (key: string, before: Fields, after: Fields) => [Fields, Fields],
): [Fields, Fields] {
  const left: Fields = {};
  const right: Fields = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [was, now] = split(
      key,
      (before[key] ?? {}) as Fields,
      (after[key] ?? {}) as Fields,
    );
    if (Object.keys(was).length > 0) {
      left[key] = was;
    }
    if (Object.keys(now).length > 0) {
      right[key] = now;
    }
  }
  return [left, right];
}

function byId(entries: readonly { id: string }[] = []): Fields {
  return Object.fromEntries(entries.map((entry) => [entry.id, entry]));
}

function idSet(ids: readonly string[] = []): Fields {
  return Object.fromEntries(ids.map((id) => [id, id]));
}

/** A stored value beside the one that runs: null and an empty list both mean none. */
function takesEffect(stored: unknown, running: unknown): boolean {
  const none = (value: unknown): unknown =>
    value === null || (Array.isArray(value) && value.length === 0)
      ? undefined
      : value;
  return stored === undefined || sameJson(none(stored), none(running));
}

/**
 * The differences nothing in `diff` states, both sides: one of a member the
 * team does not have, one another setting stands over, one for every member of
 * a CLI, and any kind of difference this does not know.
 */
function restOf(
  before: OverlaySide,
  after: OverlaySide,
  diff: TeamDiff,
  scope: string,
): [TeamChanges, TeamChanges] {
  const memberFields = new Map(
    diff.changedMembers.map(({ id, fields }) => [
      id,
      new Set(fields.map(({ field }) => field)),
    ]),
  );
  const membersMoved = new Set([
    ...diff.addedMembers,
    ...diff.removedMembers.map(({ id }) => id),
  ]);
  const blocksTouched = new Set([
    ...diff.addedBlocks,
    ...[...diff.removedBlocks, ...diff.changedBlocks].map(({ id }) => id),
  ]);
  const members = new Map(after.team.members.map((one) => [one.id, one]));
  const blocks = new Map(
    after.team.instructionBlocks.map((block) => [block.id, block]),
  );
  const memberStated = (id: string, field: string, stored: unknown): boolean =>
    memberFields.get(id)?.has(field) === true &&
    takesEffect(stored, members.get(id)?.[field as keyof TeamMember]);
  const blockStated = (id: string, stored: unknown): boolean =>
    blocksTouched.has(id) &&
    (stored === undefined || sameJson(blocks.get(id), { ...stored, id }));

  const {
    members: wasMembers = {},
    instructionBlocks: wasOwn,
    blockTexts: wasTexts = {},
    blocksOff: wasOff,
    without: wasWithout,
    add: wasAdd,
    ...wasOther
  } = before.changes;
  const {
    members: nowMembers = {},
    instructionBlocks: nowOwn,
    blockTexts: nowTexts = {},
    blocksOff: nowOff,
    without: nowWithout,
    add: nowAdd,
    ...nowOther
  } = after.changes;

  const memberSides = nested(wasMembers, nowMembers, (id, was, now) => {
    const [wasRest, nowRest] = unstated(
      was,
      now,
      (key) =>
        key === 'forAgent' ||
        key === 'settings' ||
        (key === 'extraInstructions'
          ? memberFields.get(id)?.has('instructions') === true
          : memberStated(id, key, now[key])),
    );
    const [wasSettings, nowSettings] = unstated(
      (was.settings ?? {}) as Fields,
      (now.settings ?? {}) as Fields,
      (field) =>
        memberStated(id, field, (now.settings as Fields | undefined)?.[field]),
    );
    const withSettings = (rest: Fields, settings: Fields): Fields =>
      Object.keys(settings).length === 0 ? rest : { ...rest, settings };
    return [
      withSettings(wasRest, wasSettings),
      withSettings(nowRest, nowSettings),
    ];
  });
  const ownSides = unstated(byId(wasOwn), byId(nowOwn), (id) =>
    blockStated(
      overlayBlockId(scope, id),
      nowOwn?.find((block) => block.id === id),
    ),
  );
  const textSides = unstated(wasTexts, nowTexts, (id) =>
    blockStated(id, nowTexts[id]),
  );
  const offSides = unstated(idSet(wasOff), idSet(nowOff), (id) =>
    blocksTouched.has(id),
  );
  const withoutSides = unstated(idSet(wasWithout), idSet(nowWithout), (id) =>
    membersMoved.has(id),
  );
  const addSides = unstated(byId(wasAdd), byId(nowAdd), (id) =>
    membersMoved.has(id),
  );
  const otherSides = unstated(
    wasOther,
    nowOther,
    (key) =>
      key === 'lead' &&
      diff.teamFields.some(({ field }) => field === 'triggers') &&
      (nowOther.lead === undefined ||
        after.team.triggers[0]?.member === nowOther.lead),
  );
  const side = (at: 0 | 1): TeamChanges =>
    ({
      ...otherSides[at],
      members: memberSides[at],
      instructionBlocks: Object.values(ownSides[at]),
      blockTexts: textSides[at],
      blocksOff: Object.keys(offSides[at]),
      without: Object.keys(withoutSides[at]),
      add: Object.values(addSides[at]),
    }) as TeamChanges;
  return [side(0), side(1)];
}

/** The diff with what is appended to a member's instructions quoted alone, as it is written, never the member's own text. */
function quotingOwnWords(
  diff: TeamDiff,
  before: TeamChanges,
  after: TeamChanges,
): TeamDiff {
  const words = (changes: TeamChanges, id: string): string => {
    const extra = changes.members?.[id]?.extraInstructions?.trim();
    return extra ? JSON.stringify(extra) : '(unset)';
  };
  return {
    ...diff,
    changedMembers: diff.changedMembers.map(({ id, fields }) => ({
      id,
      fields: fields.map((field) =>
        field.field === 'instructions'
          ? { ...field, before: words(before, id), after: words(after, id) }
          : field,
      ),
    })),
  };
}

/**
 * A change of a based team's differences as its card states it: what its runs
 * get, by agent, block and field, and beside it as text whatever that does not
 * show, so no difference an approval writes goes unsaid. Null when neither
 * says anything of a change that is there.
 */
export function overlayView(input: {
  slug: string;
  /** Where the team's own blocks are filed (`blockScopeOf`). */
  scope: string;
  before: OverlaySide;
  after: OverlaySide;
}): OverlayView | null {
  const { slug, scope, before, after } = input;
  const diff = diffTeams(before.team, after.team, { whole: true });
  const restText = overlayDiffText(slug, ...restOf(before, after, diff, scope));
  return diff.identical && restText === ''
    ? null
    : {
        was: before.team,
        now: after.team,
        diff: quotingOwnWords(diff, before.changes, after.changes),
        restText,
      };
}
