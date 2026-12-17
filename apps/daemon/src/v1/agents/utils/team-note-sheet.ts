import {
  type ReadPullRequestStanding,
  TEAM_NOTES_SHEET_BUDGET_CHARS,
  TEAM_NOTES_SHEET_POINTER_CHARS,
  type TeamNote,
  type TeamNotesSheetLine,
} from '../chat.types';
import type { PullRequestIdentity } from './pull-request-ref';
import { type StandingOf, standsNow } from './team-note-settled';
import {
  pullRequestOfSubject,
  sameTeamNoteSubject,
  subjectOfPullRequest,
} from './team-note-subject';

/** A pull request of the run, and whether the run opened it or only touched it. */
export interface RunPullRequestRow extends PullRequestIdentity {
  opened: boolean;
}

/** How many finished pull requests the sheet names. */
const FINISHED_LISTED = 6;

/**
 * Where things are now, one line per subject: every pointer that still stands,
 * the newest per agent as the replacement rule left them, and the pull
 * requests the run opened whose state the host told. Notes that name no
 * subject are left out rather than filed under a guess.
 */
export function teamNotesSheet(
  notes: readonly TeamNote[],
  pullRequests: readonly RunPullRequestRow[],
  standingOf: StandingOf,
): TeamNotesSheetLine[] {
  const lines: TeamNotesSheetLine[] = [];
  const lineOf = (subject: string): TeamNotesSheetLine => {
    const row = pullRequestOfSubject(subject, pullRequests, notes);
    const full = row === null ? subject : subjectOfPullRequest(row);
    const found = lines.find(
      (line) => line.subject.toLowerCase() === full.toLowerCase(),
    );
    if (found !== undefined) {
      return found;
    }
    const line: TeamNotesSheetLine = {
      subject: full,
      pullRequest: row === null ? null : standingOf(row),
      pointers: [],
    };
    lines.push(line);
    return line;
  };
  for (const note of notes
    .filter(
      (one) => one.kind === 'pointer' && one.subject !== null && standsNow(one),
    )
    .sort((a, b) => b.seq - a.seq)) {
    lineOf(note.subject!).pointers.push({
      seq: note.seq,
      memberId: note.memberId,
      text: note.text,
    });
  }
  for (const row of pullRequests) {
    if (row.opened && standingOf(row) !== null) {
      lineOf(subjectOfPullRequest(row));
    }
  }
  return lines;
}

function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > TEAM_NOTES_SHEET_POINTER_CHARS
    ? `${flat.slice(0, TEAM_NOTES_SHEET_POINTER_CHARS).trimEnd()}…`
    : flat;
}

function standingWords(standing: ReadPullRequestStanding, now: number): string {
  const minutes = Math.max(
    0,
    Math.round((now - Date.parse(standing.readAt)) / 60_000),
  );
  return [
    standing.state,
    ...(standing.state === 'open' && standing.draft ? ['draft'] : []),
    ...(standing.state === 'open' && standing.checks !== null
      ? [`CI ${standing.checks}`]
      : []),
  ]
    .join(', ')
    .concat(minutes === 0 ? ' (read just now)' : ` (read ${minutes} min ago)`);
}

/**
 * The sheet as an agent reads it, whole lines within
 * {@link TEAM_NOTES_SHEET_BUDGET_CHARS}, the subjects of its task first, whose
 * own lines give up their oldest pointers rather than be left out; null when
 * there is nothing to say. `quoted` are the notes the same message
 * carries in full, named here by number alone.
 */
export function teamNotesSheetText(
  sheet: readonly TeamNotesSheetLine[],
  {
    agentName,
    taskSubjects,
    quoted,
    now,
  }: {
    agentName: (memberId: string) => string;
    taskSubjects: readonly string[];
    quoted: ReadonlySet<number>;
    now: number;
  },
): string | null {
  const live = sheet.filter(
    (line) =>
      line.pointers.length > 0 ||
      (line.pullRequest?.state ?? 'open') === 'open',
  );
  const finished = sheet.filter((line) => !live.includes(line));
  if (sheet.length === 0) {
    return null;
  }
  const mine = (line: TeamNotesSheetLine): boolean =>
    taskSubjects.some((subject) => sameTeamNoteSubject(subject, line.subject));
  const ordered = [...live.filter(mine), ...live.filter((line) => !mine(line))];
  const head =
    "[geniro] Where things are now, by subject: where each pull request stands on its host, and every agent's latest pointer. The words after an agent's name are that agent's own; team_notes({subject: \"…\"}) reads a subject's notes in full.";
  const tail =
    finished.length === 0
      ? null
      : `Finished: ${finished
          .slice(0, FINISHED_LISTED)
          .map((line) => `${line.subject} ${line.pullRequest!.state}`)
          .join(', ')}${
          finished.length > FINISHED_LISTED
            ? ` and ${finished.length - FINISHED_LISTED} more`
            : ''
        }.`;
  const more = (count: number): string =>
    `${count} more ${count === 1 ? 'subject' : 'subjects'} — team_notes({kind: ["pointer"]}) lists every pointer.`;
  const room =
    TEAM_NOTES_SHEET_BUDGET_CHARS -
    head.length -
    (tail === null ? 0 : tail.length + 1) -
    more(live.length).length -
    1;
  const shown: string[] = [];
  let spent = 0;
  let left = 0;
  for (const line of ordered) {
    const lead = [
      line.subject,
      ...(line.pullRequest === null
        ? []
        : [standingWords(line.pullRequest, now)]),
    ];
    const pointers = line.pointers.map(({ seq, memberId, text: words }) =>
      quoted.has(seq)
        ? `${agentName(memberId)}: note ${seq} above`
        : `${agentName(memberId)} (note ${seq}): ${oneLine(words)}`,
    );
    const withNewest = (count: number): string =>
      `- ${[
        ...lead,
        ...pointers.slice(0, count),
        ...(count < pointers.length
          ? [`${pointers.length - count} older`]
          : []),
      ].join(' · ')}`;
    let kept = pointers.length;
    while (
      mine(line) &&
      kept > 1 &&
      spent + withNewest(kept).length + 1 > room
    ) {
      kept -= 1;
    }
    const text = withNewest(kept);
    if (spent + text.length + 1 > room) {
      left += 1;
      continue;
    }
    shown.push(text);
    spent += text.length + 1;
  }
  return [
    head,
    ...shown,
    ...(left > 0 ? [more(left)] : []),
    ...(tail === null ? [] : [tail]),
  ].join('\n');
}
