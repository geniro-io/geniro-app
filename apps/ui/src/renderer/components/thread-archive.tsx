import { Archive, ArchiveRestore } from 'lucide-react';
import { type ComponentProps, createContext, useContext } from 'react';

import {
  type ThreadCardSecondaryAction,
  ThreadCardSecondaryButton,
} from './thread-card-actions';
import {
  type ThreadActionButton,
  type ThreadActionForm,
  ThreadHeadIcon,
} from './thread-head';
import { Tag } from './ui/tag';

/**
 * The archive a screen offers for a thread it shows: an action that asks
 * before it archives, or null where that thread cannot be archived from here.
 */
export type ThreadArchiveOf = (runId: string) => (() => void) | null;

/**
 * Provided by the command center around its graph, its cards and its manager
 * chat. Where no provider stands (the Chats page), no archive control is drawn.
 */
export const ThreadArchiveContext = createContext<ThreadArchiveOf | null>(null);

/** The unarchive a screen offers for a thread it shows, or null where it cannot be put back from here. */
export type ThreadUnarchiveOf = (runId: string) => (() => void) | null;

export const ThreadUnarchiveContext = createContext<ThreadUnarchiveOf | null>(
  null,
);

/** The unarchive action for one thread, or null where none is offered. */
export function useThreadUnarchive(
  runId: string | null | undefined,
): (() => void) | null {
  const unarchiveOf = useContext(ThreadUnarchiveContext);
  return unarchiveOf === null || runId === null || runId === undefined
    ? null
    : unarchiveOf(runId);
}

/** The archive action for one thread, or null where none is offered. */
export function useThreadArchive(
  runId: string | null | undefined,
): (() => void) | null {
  const archiveOf = useContext(ThreadArchiveContext);
  return archiveOf === null || runId === null || runId === undefined
    ? null
    : archiveOf(runId);
}

/** Archive a thread from the quiet icons at the end of its head. */
export function ArchiveThreadIcon({
  title,
  onArchive,
}: {
  title: string;
  onArchive: () => void;
}): React.JSX.Element {
  return (
    <ThreadHeadIcon
      slot="thread-head-archive"
      label={`Archive ${title}`}
      title="Archive"
      icon={<Archive aria-hidden="true" />}
      onClick={onArchive}
    />
  );
}

/** Archive a finished thread, as a card's press. */
export function archiveThreadAction(
  title: string,
  onArchive: () => void,
): ThreadCardSecondaryAction {
  return {
    value: 'archive',
    word: 'Archive',
    label: `Archive ${title}`,
    title: 'Archive this finished thread',
    icon: <Archive aria-hidden="true" />,
    onPress: onArchive,
  };
}

/** Put an archived thread back, as a card's press. */
export function unarchiveThreadAction(
  title: string,
  onUnarchive: () => void,
): ThreadCardSecondaryAction {
  return {
    value: 'unarchive',
    word: 'Unarchive',
    label: `Unarchive ${title}`,
    title: 'Put this thread back',
    icon: <ArchiveRestore aria-hidden="true" />,
    onPress: onUnarchive,
  };
}

/** The Archive a finished thread offers in plain sight. */
export function ArchiveThreadButton({
  slot,
  title,
  onArchive,
  emphasis,
  form,
}: {
  slot: string;
  title: string;
  onArchive: () => void;
  emphasis?: ComponentProps<typeof ThreadActionButton>['emphasis'];
  form?: ThreadActionForm;
}): React.JSX.Element {
  return (
    <ThreadCardSecondaryButton
      slot={slot}
      action={archiveThreadAction(title, onArchive)}
      emphasis={emphasis}
      form={form}
    />
  );
}

/** The mark a thread that was archived wears where it is still shown. */
export function ArchivedThreadBadge(): React.JSX.Element {
  return <Tag data-slot="thread-archived-badge">Archived</Tag>;
}

/** Put an archived thread back. */
export function UnarchiveThreadButton({
  slot,
  title,
  onUnarchive,
  form,
}: {
  slot: string;
  title: string;
  onUnarchive: () => void;
  form?: ThreadActionForm;
}): React.JSX.Element {
  return (
    <ThreadCardSecondaryButton
      slot={slot}
      action={unarchiveThreadAction(title, onUnarchive)}
      form={form}
    />
  );
}
