import type {
  PullRequestStanding,
  ReadPullRequestStanding,
  TeamNote,
} from '../chat.types';
import type { PullRequestIdentity } from './pull-request-ref';
import { pullRequestOfSubject } from './team-note-subject';

/** Reads where a pull request stands; null while nobody could tell. */
export type StandingOf = (
  row: PullRequestIdentity,
) => ReadPullRequestStanding | null;

/** The pull requests the notes name as their subject, whichever repository holds them. */
export function pullRequestsOfNotes(
  notes: readonly Pick<TeamNote, 'subject'>[],
  pullRequests: readonly PullRequestIdentity[],
): PullRequestIdentity[] {
  return notes.flatMap(({ subject }) => {
    const row =
      subject === null
        ? null
        : pullRequestOfSubject(subject, pullRequests, notes);
    return row === null ? [] : [row];
  });
}

/**
 * The notes with every pointer marked whose pull request has ended since it
 * was written. A pointer written after the end says where something about the
 * finished work lives, so it stands, and so does every pointer whose pull
 * request's state or end time is not known.
 */
export function withSettledPointers(
  notes: readonly TeamNote[],
  pullRequests: readonly PullRequestIdentity[],
  standingOf: StandingOf,
): TeamNote[] {
  return notes.map((note) => {
    if (note.kind !== 'pointer' || note.subject === null) {
      return note;
    }
    const row = pullRequestOfSubject(note.subject, pullRequests, notes);
    const settled = row === null ? null : endedSince(standingOf(row), note);
    return settled === null ? note : { ...note, settled };
  });
}

function endedSince(
  standing: PullRequestStanding | null,
  note: Pick<TeamNote, 'createdAt'>,
): TeamNote['settled'] {
  return standing !== null &&
    standing.state !== 'open' &&
    standing.endedAt !== null &&
    Date.parse(note.createdAt) < Date.parse(standing.endedAt)
    ? standing.state
    : null;
}

/** Whether a note still stands: nothing replaced it and what it points at is not over. */
export function standsNow(
  note: Pick<TeamNote, 'supersededBy' | 'settled'>,
): boolean {
  return note.supersededBy === null && note.settled === null;
}
