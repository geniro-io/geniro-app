import {
  HOST_PLUGIN_TOOL,
  HOST_READ_PLUGIN_TOOL,
  type HostPluginButton,
  type HostPluginFile,
  type HostPluginOutcome,
  type HostPluginProposal,
  type HostPluginSchedule,
  type HostPluginSite,
} from '../chat.types';
import { instructionsDiff } from './host-project-instructions';
import { isHostToolCall } from './host-tool';

/**
 * Whether a permission request names `save_plugin` or `read_plugin`.
 * Auto-approved because neither changes a plugin: a card showing the command is
 * the first one's gate, and the second only copies out plugins this chat shows.
 */
export function isHostPluginCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return (
    isHostToolCall(serverName, toolName, HOST_PLUGIN_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_READ_PLUGIN_TOOL)
  );
}

/**
 * The card's `approval_request` input. The whole file text rides as
 * `new_string` (and the old one as `old_string`) so the card's
 * hidden-character scan reads every character Approve would write.
 *
 * TWIN PARSER: apps/ui/src/renderer/chats/plugin-proposal-card.tsx
 * `pluginCardOf` reads these keys.
 */
export function pluginCardInput(
  proposal: HostPluginProposal,
): Record<string, unknown> {
  return {
    summary: `${proposal.previousText === null ? 'Add' : 'Update'} plugin ${proposal.name}`,
    slug: proposal.slug,
    name: proposal.name,
    command: proposal.command,
    folders: proposal.folders,
    refreshMinutes: proposal.refreshMinutes,
    timeoutSeconds: proposal.timeoutSeconds,
    buttons: proposal.buttons,
    view: proposal.view,
    page: proposal.page,
    sites: proposal.sites,
    files: proposal.files,
    summaryReading: proposal.summary,
    places: proposal.places,
    placesKeptOff: proposal.placesKeptOff,
    agent: proposal.agent,
    schedule: proposal.schedule,
    managerMessage: proposal.message,
    proposalId: proposal.id,
    sample: proposal.sample,
    ...(proposal.previousText === null
      ? {}
      : {
          diff: instructionsDiff(proposal.previousText, proposal.text),
          old_string: proposal.previousText,
        }),
    new_string: proposal.text,
  };
}

/**
 * What the card's verdict row records of an Approve.
 *
 * TWIN PARSER: apps/ui/src/renderer/chats/approval-card.tsx `PermissionCard`
 * reads `outcome` and `answer` off the `approval_verdict` row.
 */
export function pluginVerdict(outcome: HostPluginOutcome): {
  outcome?: 'saved' | 'not-saved';
  answer?: string;
} {
  switch (outcome.status) {
    case 'saved':
      return { outcome: 'saved', answer: `saved as ${outcome.slug}` };
    case 'stale':
      return { outcome: 'not-saved', answer: outcome.reason };
    default:
      return {};
  }
}

/** What identifies a deferred plugin card, so an identical re-ask adopts it. */
export function pluginCardKey(proposal: HostPluginProposal): string {
  return `plugin:${JSON.stringify({
    slug: proposal.slug,
    files: proposal.filesHash ?? proposal.text,
    baseHash: proposal.baseHash,
  })}`;
}

function isButton(value: unknown): value is HostPluginButton {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    (record.command === null || typeof record.command === 'string') &&
    typeof record.confirm === 'boolean'
  );
}

function isSite(value: unknown): value is HostPluginSite {
  const record = value as Partial<HostPluginSite> | null;
  return (
    typeof record?.site === 'string' &&
    typeof record.isNew === 'boolean' &&
    typeof record.plain === 'boolean'
  );
}

function isFile(value: unknown): value is HostPluginFile {
  const record = value as Partial<HostPluginFile> | null;
  return (
    typeof record?.path === 'string' &&
    typeof record.size === 'number' &&
    typeof record.change === 'string' &&
    typeof record.kind === 'string' &&
    Array.isArray(record.hidden)
  );
}

function isSchedule(value: unknown): value is HostPluginSchedule {
  const record = value as Partial<HostPluginSchedule> | null;
  return (
    typeof record?.on === 'boolean' &&
    Array.isArray(record.days) &&
    record.days.every(isText) &&
    Array.isArray(record.times) &&
    record.times.every(isText) &&
    typeof record.keptOff === 'boolean'
  );
}

const listOf = <T>(value: unknown, is: (entry: unknown) => entry is T): T[] =>
  Array.isArray(value) ? value.filter(is) : [];

const isText = (value: unknown): value is string => typeof value === 'string';

/** A stored proposal read back, or null for anything that does not read as one. */
export function readHostPluginProposal(
  raw: unknown,
): HostPluginProposal | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const count = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value > 0;
  if (
    typeof record.slug !== 'string' ||
    typeof record.name !== 'string' ||
    typeof record.text !== 'string' ||
    !(
      record.previousText === null || typeof record.previousText === 'string'
    ) ||
    !(record.baseHash === null || typeof record.baseHash === 'string') ||
    typeof record.command !== 'string' ||
    !Array.isArray(record.folders) ||
    !record.folders.every((folder) => typeof folder === 'string') ||
    !count(record.refreshMinutes) ||
    !count(record.timeoutSeconds) ||
    !Array.isArray(record.buttons) ||
    !record.buttons.every(isButton) ||
    !(
      record.view === null ||
      (Array.isArray(record.view) &&
        record.view.every(
          (component) => component !== null && typeof component === 'object',
        ))
    )
  ) {
    return null;
  }
  return {
    id: isText(record.id) ? record.id : null,
    filesHash: isText(record.filesHash) ? record.filesHash : null,
    slug: record.slug,
    name: record.name,
    text: record.text,
    previousText: record.previousText,
    baseHash: record.baseHash,
    command: record.command,
    folders: record.folders,
    refreshMinutes: record.refreshMinutes,
    timeoutSeconds: record.timeoutSeconds,
    buttons: record.buttons,
    view: record.view as Record<string, unknown>[] | null,
    page: isText(record.page) ? record.page : null,
    sites: listOf(record.sites, isSite),
    files: listOf(record.files, isFile),
    summary:
      record.summary !== null && typeof record.summary === 'object'
        ? (record.summary as Record<string, unknown>)
        : null,
    places: listOf(record.places, isText),
    placesKeptOff: listOf(record.placesKeptOff, isText),
    agent:
      record.agent !== null && typeof record.agent === 'object'
        ? (record.agent as Record<string, unknown>)
        : null,
    schedule: isSchedule(record.schedule) ? record.schedule : null,
    message: isText(record.message) ? record.message : null,
    sample: record.sample ?? null,
  };
}

/** What the agent is told once the card is answered. */
export function hostPluginResultText(outcome: HostPluginOutcome): string {
  switch (outcome.status) {
    case 'saved':
      return outcome.disabled === true
        ? `The user approved the plugin; it is saved as ${outcome.path}. It is switched off, so no block shows until the user turns it on in Settings → Plugins. Do not write its files yourself.`
        : `The user approved the plugin; it is saved as ${outcome.path} and its block shows in the right panel of chats in its folders. Do not write its files yourself: to change it, read_plugin gives you a copy.`;
    case 'declined':
      return 'The user rejected the plugin. Nothing was saved; ask what they would change.';
    case 'stale':
      return `The user approved the plugin but it could not be saved (${outcome.reason}). Nothing was written; tell the user, and propose it again on their word.`;
    case 'posted':
      return `The plugin is now on the user’s screen, waiting for them. STOP HERE and end your turn, and do not call this tool again for the same plugin. Their ${outcome.buttons ?? 'Approve or Decline'} arrives as your next user message.`;
    case 'unavailable':
      return `The plugin could not be put to the user (${outcome.reason}). Nothing was saved; describe it in your reply instead.`;
  }
}
