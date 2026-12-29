import { NotebookPen } from 'lucide-react';
import { createContext, useContext } from 'react';

import { EventRow } from '../components/transcript-card';
import { FoldChevron } from '../components/ui/fold-chevron';
import { ROW_TEXT_PRESS_CLASS } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { jumpAnchorProps } from './jump-target';
import {
  readTeamNotePayload,
  type TeamNotePayload,
  teamNotesFoldKey,
} from './team-note-payload';
import { teamNoteSubjectLabel } from './team-note-subject';
import { useThreadFlag } from './thread-ui-memory';
import type { TeamNotesEntry } from './transcript-groups';
import { JUMP_MARK_CLASS } from './transcript-row';
import { JumpMarkContext } from './use-transcript-jump';

/**
 * Open the run's notes popup with one note picked, by the seq of the row
 * that holds it; null where no popup is mounted.
 */
export const TeamNoteOpenContext = createContext<
  ((seq: number) => void) | null
>(null);

/** A note's first line as plain words, for the one line a note takes in the transcript. */
function firstLineOf(text: string): string {
  const line = text.split('\n').find((part) => part.trim() !== '') ?? '';
  return line
    .trim()
    .replace(/^#{1,6}\s+/, '')
    .replace(/[*_`>[\]]/g, '')
    .trim();
}

/**
 * A note an agent wrote to the run's team notes (`team_note`), as one quiet
 * event line in the author's flow or its call's card: who wrote it, its kind,
 * its first line, the time. A press opens the notes popup on it, where a person
 * reads them together.
 */
export function TeamNoteRow({
  seq,
  note,
  author,
  time = null,
  inRun = false,
}: {
  seq: number;
  note: TeamNotePayload;
  /** The writing agent's name, or null when the row is drawn under it already. */
  author: string | null;
  /** The row's clock time, `HH:MM`. */
  time?: string | null;
  /** Drawn under a `TeamNotesRun`, whose own line already says these are team notes. */
  inRun?: boolean;
}): React.JSX.Element {
  const openNote = useContext(TeamNoteOpenContext);
  const words = (
    <>
      <b>
        {author === null
          ? 'Team note'
          : inRun
            ? author
            : `${author} · team note`}
      </b>
      {' — '}
      {note.kind}
      {note.subject === null ? null : (
        <span className="max-sm:hidden">
          {` about ${teamNoteSubjectLabel(note.subject)}`}
        </span>
      )}
      : {firstLineOf(note.text)}
      {note.supersedes === null ? null : <>{' · '}replaces an earlier note</>}
    </>
  );
  return (
    <EventRow
      data-role="team-note"
      icon={<NotebookPen aria-hidden="true" />}
      time={time}
      className={
        openNote === null ? undefined : 'cursor-pointer hover:text-foreground'
      }
      onClick={
        openNote === null
          ? undefined
          : (event) => {
              if ((event.target as Element).closest('a, button') !== null) {
                return;
              }
              if ((window.getSelection()?.toString() ?? '') !== '') {
                return;
              }
              openNote(seq);
            }
      }>
      {openNote === null ? (
        words
      ) : (
        <button
          type="button"
          onClick={() => openNote(seq)}
          aria-label={`${note.kind} team note${author === null ? '' : ` by ${author}`} — open it in notes`}
          className={cn(
            ROW_TEXT_PRESS_CLASS,
            'hover:text-foreground focus-outline max-sm:min-h-touch',
          )}>
          {words}
        </button>
      )}
    </EventRow>
  );
}

/**
 * Team notes written one after another, as one quiet line ("5 team notes") and
 * who wrote them. A press opens the notes' own lines under it, each of which
 * opens in the thread's Notes.
 */
export function TeamNotesRun({
  entry,
  authorOf,
}: {
  entry: TeamNotesEntry;
  authorOf: (memberId: string | null) => string | null;
}): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(teamNotesFoldKey(entry.id), false);
  const mark = useContext(JumpMarkContext);
  const authors = [
    ...new Set(entry.notes.map((note) => authorOf(note.memberId))),
  ].filter((author): author is string => author !== null);
  return (
    <div data-role="team-notes-run" className="flex min-w-0 flex-col">
      <EventRow
        icon={<NotebookPen aria-hidden="true" />}
        className="cursor-pointer hover:text-foreground"
        onClick={(event) => {
          if ((event.target as Element).closest('button') === null) {
            setOpen(!open);
          }
        }}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cn(
            ROW_TEXT_PRESS_CLASS,
            'inline-flex items-center gap-[6px] hover:text-foreground focus-outline max-sm:min-h-touch',
          )}>
          <span className="min-w-0 truncate">
            <b>{entry.notes.length} team notes</b>
            {authors.length === 0 ? null : <> — {authors.join(', ')}</>}
          </span>
          <FoldChevron open={open} className="size-3" />
        </button>
      </EventRow>
      {open ? (
        <div className="flex min-w-0 flex-col pl-[22px]">
          {entry.notes.map((row) => {
            const note = readTeamNotePayload(row.payload);
            return note === null ? null : (
              <div
                key={row.id}
                className={cn(
                  'min-w-0',
                  mark?.key === `note:${row.seq}` && JUMP_MARK_CLASS,
                )}
                {...jumpAnchorProps('row', row.seq, `note:${row.seq}`)}>
                <TeamNoteRow
                  seq={row.seq}
                  note={note}
                  author={authorOf(row.memberId)}
                  inRun
                />
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
