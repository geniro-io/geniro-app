import type { Team, TeamChanges } from '../teams.types';
import { diffTeams, type TeamDiff } from './team-diff';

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
 * A change of a based team's differences as its card sums it up: what its runs
 * get, by agent, block and field. A summary only: the file's whole diff stands
 * beside it. Null when the runs get the same.
 */
export function overlayView(
  before: OverlaySide,
  after: OverlaySide,
): OverlayView | null {
  const diff = diffTeams(before.team, after.team, { whole: true });
  return diff.identical
    ? null
    : {
        was: before.team,
        now: after.team,
        diff: quotingOwnWords(diff, before.changes, after.changes),
      };
}
