import type { CommitAttributionMode } from '../../shared/commit-identity';
import type {
  KnowledgeAgentWrites,
  MemorySettings,
  Settings,
} from '../../shared/contracts';
import type { SelectGroup } from '../components/ui/select';

/**
 * The value the `Never` row carries.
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
 * and a typo cannot produce `1` where `100` was meant. `Never` LEADS
 * them because it is the default and the only row that destroys nothing.
 */
export const ARCHIVE_RETENTION_OPTIONS: SelectGroup[] = [
  {
    items: [
      { value: KEEP_ARCHIVE_FOR_EVER, label: 'Never' },
      { value: '1', label: 'After a day' },
      { value: '3', label: 'After 3 days' },
      { value: '7', label: 'After a week' },
      { value: '14', label: 'After 2 weeks' },
      { value: '30', label: 'After 30 days' },
      { value: '60', label: 'After 60 days' },
      { value: '90', label: 'After 90 days' },
      { value: '180', label: 'After 180 days' },
      { value: '365', label: 'After a year' },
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

/** Settings → Agent apps → Use Geniro’s tools, as its select words them. */
export const GENIRO_TOOLS_OPTIONS: readonly {
  id: Settings['geniroTools'];
  label: string;
}[] = [
  { id: 'code', label: 'With scripts' },
  { id: 'classic', label: 'One by one' },
];

/** Settings → Memory → New notes from agents. */
export const MEMORY_AGENT_WRITES: readonly {
  id: MemorySettings['agentWrites'];
  label: string;
}[] = [
  { id: 'active', label: 'Saved at once' },
  { id: 'pending', label: 'Ask me first' },
];

/** Settings → Knowledge and search → What agents write. */
export const KNOWLEDGE_AGENT_WRITES: readonly {
  id: KnowledgeAgentWrites;
  label: string;
}[] = [
  { id: 'direct', label: 'Saved at once' },
  { id: 'review', label: 'Ask me first' },
  { id: 'off', label: 'Agents only read' },
];

/** Settings → Memory → Learn from finished chats, when a chat is read. */
export const REFLECTION_MODES = [
  { value: 'off', label: 'Off' },
  { value: 'auto', label: 'When I archive a chat' },
];

/** Settings → Git and commits → Who is named, and every page that overrides it, as a segmented control words the modes. */
export const COMMIT_MARKING_OPTIONS: readonly {
  id: CommitAttributionMode;
  label: string;
}[] = [
  { id: 'off', label: 'Off' },
  { id: 'coauthor', label: 'Co-author' },
  { id: 'author', label: 'Author' },
];

/** What each commit marking mode does to an agent's commits, in one line. */
export const COMMIT_MARKING_CONSEQUENCES: Readonly<
  Record<CommitAttributionMode, string>
> = {
  off: 'Commits stay as the agent apps write them.',
  coauthor: 'You stay the author; the agent is added on a line below.',
  author: 'The agent is the commit’s author; you stay the committer.',
};
