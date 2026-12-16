import { NotebookPen } from 'lucide-react';
import { createContext, useContext } from 'react';

import { EventRow } from '../components/transcript-card';
import { ROW_TEXT_PRESS_CLASS } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import type { TeamNotePayload } from './team-note-payload';
import { teamNoteSubjectLabel } from './team-note-subject';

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
  return line.replace(/[*_`#>[\]]/g, '').trim();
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
}: {
  seq: number;
  note: TeamNotePayload;
  /** The writing agent's name, or null when the row is drawn under it already. */
  author: string | null;
  /** The row's clock time, `HH:MM`. */
  time?: string | null;
}): React.JSX.Element {
  const openNote = useContext(TeamNoteOpenContext);
  const words = (
    <>
      <b>{author === null ? 'Team note' : `${author} · team note`}</b>
      {' — '}
      {note.subject === null
        ? note.kind
        : `${note.kind} about ${teamNoteSubjectLabel(note.subject)}`}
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
            'hover:text-foreground focus-outline',
          )}>
          {words}
        </button>
      )}
    </EventRow>
  );
}
