import { ArchiveRestore, type LucideIcon, MessageSquare } from 'lucide-react';
import type { ReactNode } from 'react';

import { ShowAllButton, useShowAll } from './show-all';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { Row, RowText } from './ui/row';
import { Tag } from './ui/tag';

/** Earlier entries shown before Show all. */
const EARLIER_SHOWN = 3;

/** When a chat started, to the minute: two of one day stay apart. */
export function historyDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** One chat of the history, as the chooser draws it. */
export interface HistoryEntry {
  id: string;
  createdAt: string;
  archived: boolean;
  working: boolean;
  /** One line under its date: what it came to, or what runs it. */
  detail: string;
}

/** The words of one use of the chooser. */
export interface HistoryChooserCopy {
  title: string;
  intro: ReactNode;
  /** The latest entry's heading, given its date. */
  latestHeading: (date: string) => string;
  openTitle: string;
  restoreTitle: string;
  newLabel: string;
  newIcon: LucideIcon;
  newTitle: string;
  earlierHeading: string;
  /** The plural the Show all press counts. */
  noun: string;
}

function StateTags({
  entry,
  slot,
}: {
  entry: HistoryEntry;
  slot: string;
}): React.JSX.Element | null {
  if (entry.archived) {
    return (
      <Tag className="shrink-0" data-slot={`${slot}-archived`}>
        Archived
      </Tag>
    );
  }
  return entry.working ? <Tag className="shrink-0">Working</Tag> : null;
}

function EarlierLines({
  entry,
  slot,
}: {
  entry: HistoryEntry;
  slot: string;
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <Row gap={2}>
        <RowText className="text-[13px] text-foreground">
          {historyDate(entry.createdAt)}
        </RowText>
        <StateTags entry={entry} slot={slot} />
      </Row>
      <RowText className="text-[12px] text-muted-foreground">
        {entry.detail}
      </RowText>
    </div>
  );
}

/**
 * A subject that has had chats of one kind before (a team's analyses, a team's
 * or a project's change chats): continue the latest — restored from the
 * archive by this press only — or start a new one, and the earlier ones to
 * open again, an archived one only through its own Restore.
 */
export function HistoryChooser({
  entries,
  copy,
  slot,
  onClose,
  onOpen,
  onNew,
}: {
  /** Newest first; the chooser is open while this holds any. */
  entries: readonly HistoryEntry[] | null;
  copy: HistoryChooserCopy;
  /** The prefix of every `data-slot` it draws. */
  slot: string;
  onClose: () => void;
  /** Open one on the Chats screen, unarchiving it first when archived. */
  onOpen: (entry: HistoryEntry) => void;
  onNew: () => void;
}): React.JSX.Element {
  const [latest, ...earlier] = entries ?? [];
  const list = useShowAll(earlier, EARLIER_SHOWN);
  return (
    <Dialog
      open={latest !== undefined}
      onClose={onClose}
      title={copy.title}
      className="max-w-lg">
      {latest === undefined ? null : (
        <div data-slot={`${slot}-chooser`} className="flex flex-col gap-4">
          <p className="m-0 text-[13px] text-muted-foreground">{copy.intro}</p>
          <div
            data-slot={`${slot}-latest`}
            className="flex flex-col gap-3 rounded-card bg-card p-[12px]">
            <div className="flex min-w-0 flex-col gap-1">
              <Row gap={2}>
                <RowText className="text-[13px] font-semibold text-foreground">
                  {copy.latestHeading(historyDate(latest.createdAt))}
                </RowText>
                <StateTags entry={latest} slot={slot} />
              </Row>
              <RowText className="text-[12.5px] text-muted-foreground">
                {latest.detail}
              </RowText>
            </div>
            <Row gap={2} className="flex-wrap">
              <Button
                type="button"
                data-slot={`${slot}-continue`}
                title={latest.archived ? copy.restoreTitle : copy.openTitle}
                onClick={() => onOpen(latest)}>
                {latest.archived ? (
                  <ArchiveRestore aria-hidden="true" />
                ) : (
                  <MessageSquare aria-hidden="true" />
                )}
                {latest.archived ? 'Restore' : 'Continue'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                data-slot={`${slot}-new`}
                title={copy.newTitle}
                onClick={onNew}>
                <copy.newIcon aria-hidden="true" />
                {copy.newLabel}
              </Button>
            </Row>
          </div>
          {earlier.length === 0 ? null : (
            <div className="flex flex-col gap-1">
              <h3 className="m-0 type-group-title">{copy.earlierHeading}</h3>
              <ul
                data-slot={`${slot}-history`}
                className="m-0 flex list-none flex-col p-0">
                {list.shown.map((entry) => (
                  <li key={entry.id}>
                    {entry.archived ? (
                      <Row
                        gap={2}
                        data-slot={`${slot}-earlier`}
                        className="rounded-lg px-[8px] py-[6px]">
                        <EarlierLines entry={entry} slot={slot} />
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          data-slot={`${slot}-restore`}
                          title={copy.restoreTitle}
                          onClick={() => onOpen(entry)}>
                          <ArchiveRestore aria-hidden="true" />
                          Restore
                        </Button>
                      </Row>
                    ) : (
                      <button
                        type="button"
                        data-slot={`${slot}-earlier`}
                        title={copy.openTitle}
                        onClick={() => onOpen(entry)}
                        className="flex w-full min-w-0 items-center rounded-lg px-[8px] py-[6px] text-left focus-outline is-hover:bg-accent">
                        <EarlierLines entry={entry} slot={slot} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <ShowAllButton
                total={earlier.length}
                limit={EARLIER_SHOWN}
                expanded={list.expanded}
                onToggle={() => list.setExpanded(!list.expanded)}
                noun={copy.noun}
              />
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
