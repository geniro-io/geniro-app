import { FolderOpen } from 'lucide-react';

import type { MenuGroup } from '../components/ui/menu';
import { Select } from '../components/ui/select';
import { cn } from '../components/ui/utils';
import { folderDialogRow } from '../remote/on-your-mac';
import type { StripFailure } from '../strip-failure';

/**
 * Sentinel value of the action row. A path is always absolute, so no real
 * directory can collide with it.
 */
export const DIRECTORY_BROWSE = 'browse';

/** What is left to a user with no folder: the Mac's dialog, a recent one, or only the Mac. */
export type FolderNeed = 'dialog' | 'recents' | 'mac';

/** The `source` of the strip a missing folder raises, so choosing a folder takes it away. */
export const FOLDER_NEEDED_SOURCE = 'folder-needed';

/** What a new chat or run says when it has no folder; a phone is told what it can still do. */
export function folderNeededSentence(
  subject: 'chat' | 'run',
  need: FolderNeed,
): string {
  switch (need) {
    case 'dialog':
      return `Choose a folder for this ${subject} first.`;
    case 'recents':
      return `Choose a folder for this ${subject} first: pick a recent one under “in …”, or choose it on your Mac.`;
    case 'mac':
      return `Choose a folder for this ${subject} on your Mac first.`;
  }
}

/** {@link folderNeededSentence} as the strip that shows it. */
export function folderNeededStrip(
  subject: 'chat' | 'run',
  need: FolderNeed,
): StripFailure {
  const message = folderNeededSentence(subject, need);
  return {
    message,
    detail: null,
    reason: message,
    source: FOLDER_NEEDED_SOURCE,
  };
}

/** The trailing segment of an absolute path — the chip's compact label. */
export function folderName(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/** How many trailing path segments a menu row keeps before eliding the head. */
const PATH_SEGMENTS = 3;

/**
 * A path shortened from the FRONT — `…/Projects/Geniro/geniro-app`.
 *
 * CSS truncation eats the tail, which for a path is the only part that
 * identifies it: `/var/folders/rr/dcr7_c0x1037…` names nothing at all. The head
 * is what the rows share, so the head is what gives way; the full path stays on
 * the row's tooltip.
 *
 * `segments` is how much tail a caller needs to tell its rows apart, and the
 * only thing that ever differed between this and the copy the context panel
 * used to keep: a 22rem panel listing memory files wants two, since three
 * CLAUDE.md rows are told apart by their parent directory alone. Everything
 * else about eliding a path — that the head gives way, and that it says so with
 * a leading `…` rather than silently — is one rule, and a second copy of it was
 * one chance to write that rule differently. It was: the copy dropped the
 * marker, so a shortened path was indistinguishable from a genuinely short one.
 */
export function shortenPath(path: string, segments = PATH_SEGMENTS): string {
  const parts = path.split('/').filter(Boolean);
  if (parts.length <= segments) {
    return path;
  }
  return `…/${parts.slice(-segments).join('/')}`;
}

/**
 * The directory menu's groups: the recents, and the action row. The same rows
 * whichever surface opens them.
 */
export function directoryMenuGroups({
  value,
  recents,
  browseLabel,
  icon,
  formatPath = shortenPath,
}: {
  value: string | null;
  recents: string[];
  browseLabel: string;
  icon: React.ReactNode;
  /** How a row shows its directory — the leaf and the path, shortened by default. */
  formatPath?: (path: string) => string;
}): MenuGroup[] {
  // The current directory leads the list even if it is not among the persisted
  // recents yet (the very first pick), so the menu always shows the checkmark.
  const rows =
    value && !recents.includes(value) ? [value, ...recents] : recents;

  return [
    ...(rows.length > 0
      ? [
          {
            label: 'Recents',
            items: rows.map((path) => ({
              value: path,
              // The path, not the leaf: two checkouts of one repo are both
              // "geniro-app" and would be indistinguishable.
              label: formatPath(path),
              title: path,
              icon,
            })),
          },
        ]
      : []),
    {
      items: [
        {
          value: DIRECTORY_BROWSE,
          label: browseLabel,
          icon: <FolderOpen />,
          action: true,
          ...folderDialogRow(),
        },
      ],
    },
  ];
}

/**
 * The composer's directory picker: the chosen directory as a chip, and a menu
 * of the recently used ones plus a row that opens the native dialog.
 *
 * A recent row shows its path and the trigger only the leaf.
 */
export function DirectorySelect({
  value,
  recents,
  placeholder,
  searchPlaceholder,
  browseLabel,
  icon,
  disabled = false,
  onChange,
  onBrowse,
  'aria-label': ariaLabel,
  title,
  className,
}: {
  /** The chosen directory, or null when none is. */
  value: string | null;
  recents: string[];
  /** Trigger text while `value` is null. */
  placeholder: string;
  searchPlaceholder: string;
  /** Label of the row that opens the native dialog. */
  browseLabel: string;
  /** Glyph on the trigger and on every recent row. */
  icon: React.ReactNode;
  disabled?: boolean;
  /** A recents pick. */
  onChange: (directory: string) => void;
  /** Open the native directory dialog. */
  onBrowse: () => void;
  'aria-label': string;
  title: string;
  className?: string;
}): React.JSX.Element {
  return (
    <Select
      variant="ghost"
      value={value}
      // Truthiness, not `!== null`: settings.json is a file the user (and an
      // older build) can leave a key out of, so an absent directory reaches
      // here as undefined just as legitimately as null, and a leaf name is not
      // something to crash a whole composer over.
      triggerLabel={value ? folderName(value) : undefined}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      // Capped and shrinkable: the label is user data, so this chip gives up
      // width when the row runs short; the full path is on the tooltip.
      className={cn('max-w-52', className)}
      flexible
      leadingIcon={icon}
      groups={directoryMenuGroups({
        value,
        recents,
        browseLabel,
        icon,
      })}
      onValueChange={(next) => {
        if (next === DIRECTORY_BROWSE) {
          onBrowse();
          return;
        }
        onChange(next);
      }}
    />
  );
}
