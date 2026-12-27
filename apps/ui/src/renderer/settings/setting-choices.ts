import type { CommitAttributionMode } from '../../shared/commit-identity';
import type {
  KnowledgeAgentWrites,
  MemorySettings,
  Settings,
} from '../../shared/contracts';
import type { SelectGroup } from '../components/ui/select';

/**
 * The value the `Keep for ever` row carries.
 *
 * A `Select` commits STRINGS, and the setting's off state is `null` — so the
 * absence needs a spelling of its own. A sentinel rather than the empty string,
 * which a caller could plausibly produce by accident from a cleared field.
 */
export const KEEP_ARCHIVE_FOR_EVER = 'never';

/**
 * How long an archived chat may be kept.
 *
 * Discrete rows rather than a number field, and that is a safety decision as
 * much as a design one: what this setting arms is an irreversible delete on a
 * clock nobody watches, so the values a user can reach are ones somebody chose,
 * and a typo cannot produce `1` where `100` was meant. `Keep for ever` LEADS
 * them because it is the default and the only row that destroys nothing.
 */
export const ARCHIVE_RETENTION_OPTIONS: SelectGroup[] = [
  {
    items: [
      { value: KEEP_ARCHIVE_FOR_EVER, label: 'Keep for ever' },
      { value: '1', label: 'Delete after a day' },
      { value: '3', label: 'Delete after 3 days' },
      { value: '7', label: 'Delete after a week' },
      { value: '14', label: 'Delete after 2 weeks' },
      { value: '30', label: 'Delete after 30 days' },
      { value: '60', label: 'Delete after 60 days' },
      { value: '90', label: 'Delete after 90 days' },
      { value: '180', label: 'Delete after 180 days' },
      { value: '365', label: 'Delete after a year' },
    ],
  },
];

/** The archive retention a stored value reads as in its select. */
export function archiveRetentionValue(days: number | null): string {
  return days === null ? KEEP_ARCHIVE_FOR_EVER : String(days);
}

/** The stored archive retention a picked row means; undefined for a value no row offers. */
export function archiveRetentionDaysOf(
  value: string,
): number | null | undefined {
  if (value === KEEP_ARCHIVE_FOR_EVER) {
    return null;
  }
  const days = Number(value);
  return Number.isInteger(days) ? days : undefined;
}

/** Settings → Agent apps → Geniro tools, as its segmented control words them. */
export const GENIRO_TOOLS_OPTIONS: readonly {
  id: Settings['geniroTools'];
  label: string;
}[] = [
  { id: 'code', label: 'Code mode' },
  { id: 'classic', label: 'Classic tools' },
];

/** Settings → Memory → Agent notes, as its segmented control words them. */
export const MEMORY_AGENT_WRITES: readonly {
  id: MemorySettings['agentWrites'];
  label: string;
}[] = [
  { id: 'active', label: 'Saved at once' },
  { id: 'pending', label: 'Wait for my review' },
];

/** Settings → Knowledge → agents' writes, as its segmented control words them. */
export const KNOWLEDGE_AGENT_WRITES: readonly {
  id: KnowledgeAgentWrites;
  label: string;
}[] = [
  { id: 'direct', label: 'Saved at once' },
  { id: 'review', label: 'Wait for my review' },
  { id: 'off', label: 'Agents only read' },
];

/** Settings → Memory → Lessons, when reflections run, as its select words them. */
export const REFLECTION_MODES = [
  { value: 'off', label: 'Off' },
  { value: 'auto', label: 'Automatically when a thread is archived' },
];

/** Settings → Git & commits → Commit marking, and every page that overrides it, as a segmented control words the modes. */
export const COMMIT_MARKING_OPTIONS: readonly {
  id: CommitAttributionMode;
  label: string;
}[] = [
  { id: 'off', label: 'Off' },
  { id: 'coauthor', label: 'Co-author' },
  { id: 'author', label: 'Author' },
];

/** What each commit marking mode does to a member's commits, in one line. */
export const COMMIT_MARKING_CONSEQUENCES: Readonly<
  Record<CommitAttributionMode, string>
> = {
  off: 'Commits stay as your agents’ CLIs write them.',
  coauthor:
    'You stay the author; each commit gets a Co-authored-by line naming the member.',
  author: 'The member is the commit’s author; you stay the committer.',
};
