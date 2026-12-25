import {
  RESOURCE_CARD_UNSET,
  type ResourceCardChange,
  type ResourceCardRow,
  type ResourceCardVocabulary,
} from '../../agents/chat.types';
import type { TaskStatus } from '../../tasks/tasks.types';
import { takesCardsFrom } from '../../tasks/utils/armed-intake';
import { configDirToken } from '../../teams/utils/config-dir-redaction';
import { isUnattendedApproval } from '../../teams/utils/unattended';
import { PROJECT_DEFAULT_MAX_CONCURRENT } from '../projects.types';

/** The fields a project card shows, each under the label its row carries. */
export type CardField =
  | 'name'
  | 'folder'
  | 'groupId'
  | 'agentKind'
  | 'teamSlug'
  | 'approval'
  | 'model'
  | 'effort'
  | 'contextWindow'
  | 'modelParameters'
  | 'configDir'
  | 'createWorktree'
  | 'autopilotEnabled'
  | 'autopilotIntakeStatus'
  | 'autopilotMaxConcurrent';

export const CARD_FIELD_LABELS: Readonly<Record<CardField, string>> = {
  name: 'Name',
  folder: 'Default folder',
  groupId: 'Group',
  agentKind: 'Default agent',
  teamSlug: 'Default team',
  approval: 'Approval mode',
  model: 'Model',
  effort: 'Effort',
  contextWindow: 'Context window',
  modelParameters: 'Model parameters',
  configDir: 'CLI profile',
  createWorktree: 'A worktree for each task',
  autopilotEnabled: 'Autopilot',
  autopilotIntakeStatus: 'Autopilot intake',
  autopilotMaxConcurrent: 'Autopilot runs at once',
};

/** The fields a create card lists after its eight rows, each only once it is set. */
const CREATE_EXTRA_FIELDS: readonly CardField[] = [
  'effort',
  'contextWindow',
  'modelParameters',
  'createWorktree',
  'autopilotIntakeStatus',
  'autopilotMaxConcurrent',
];

const FIELD_VOCABULARY: Partial<Record<CardField, ResourceCardVocabulary>> = {
  approval: 'approval',
  autopilotIntakeStatus: 'taskStatus',
};

/** The path flag and vocabulary a row or a change carries for its field. */
function markOf(field: CardField): {
  path?: true;
  vocabulary?: ResourceCardVocabulary;
} {
  const vocabulary = FIELD_VOCABULARY[field];
  return {
    ...(field === 'folder' ? { path: true as const } : {}),
    ...(vocabulary === undefined ? {} : { vocabulary }),
  };
}

/** Names a card shows in place of an id or a path. */
export interface CardNames {
  groupName(groupId: string): string;
  profileName(configDir: string): string;
}

/** A field's value as the card shows it, or null for one that holds nothing. */
export function displayValue(
  field: CardField,
  value: unknown,
  names: CardNames,
): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  switch (field) {
    case 'groupId':
      return names.groupName(String(value));
    case 'configDir':
      return names.profileName(String(value));
    case 'autopilotEnabled':
    case 'createWorktree':
      return value === true ? 'on' : 'off';
    case 'modelParameters': {
      const entries = Object.entries(value as Record<string, string>);
      return entries.length === 0
        ? null
        : entries.map(([key, text]) => key + '=' + text).join(', ');
    }
    default:
      return String(value);
  }
}

/** The agent whose model list names a project's model, or null when it runs a team or no model. */
function modelAgentOf(agentKind: unknown, model: unknown): string | null {
  return typeof agentKind === 'string' &&
    agentKind !== '' &&
    model !== null &&
    model !== undefined &&
    model !== ''
    ? agentKind
    : null;
}

/** The rows of a create card: every field a project is created with, an unset one as its default. */
export function createRows(
  values: Partial<Record<CardField, unknown>>,
  names: CardNames,
): ResourceCardRow[] {
  const shown = (field: CardField): string | null =>
    displayValue(field, values[field], names);
  const modelAgent = modelAgentOf(values.agentKind, values.model);
  const rows: ResourceCardRow[] = [
    { label: CARD_FIELD_LABELS.name, value: shown('name') ?? '' },
    {
      label: CARD_FIELD_LABELS.folder,
      value: shown('folder') ?? RESOURCE_CARD_UNSET,
      ...markOf('folder'),
    },
    {
      label: 'Default agent or team',
      value: shown('teamSlug') ?? shown('agentKind') ?? RESOURCE_CARD_UNSET,
    },
    {
      label: CARD_FIELD_LABELS.approval,
      value: shown('approval') ?? 'default',
      ...(shown('approval') === null ? {} : markOf('approval')),
    },
    {
      label: CARD_FIELD_LABELS.model,
      value: shown('model') ?? 'default',
      ...(modelAgent === null ? {} : { modelAgent }),
    },
    {
      label: CARD_FIELD_LABELS.configDir,
      value: shown('configDir') ?? 'default',
    },
    {
      label: CARD_FIELD_LABELS.groupId,
      value: shown('groupId') ?? RESOURCE_CARD_UNSET,
    },
    {
      label: CARD_FIELD_LABELS.autopilotEnabled,
      value: shown('autopilotEnabled') ?? 'off',
    },
  ];
  for (const field of CREATE_EXTRA_FIELDS) {
    const value = shown(field);
    if (value !== null) {
      rows.push({ label: CARD_FIELD_LABELS[field], value, ...markOf(field) });
    }
  }
  return rows;
}

/** The was → becomes rows of a change card, one per changed field; `agents` are the project's agent before and after. */
export function changeRows(
  changes: readonly { field: CardField; was: unknown; becomes: unknown }[],
  names: CardNames,
  agents: { was: unknown; becomes: unknown } = { was: null, becomes: null },
): ResourceCardChange[] {
  return changes.map(({ field, was, becomes }) => {
    const before = displayValue(field, was, names);
    const after = displayValue(field, becomes, names);
    const modelAgents =
      field === 'model'
        ? {
            was: modelAgentOf(agents.was, was),
            becomes: modelAgentOf(agents.becomes, becomes),
          }
        : null;
    return {
      label: CARD_FIELD_LABELS[field],
      was: before,
      becomes: after,
      tag: before === null ? 'added' : after === null ? 'removed' : 'changed',
      ...markOf(field),
      ...(modelAgents === null ||
      (modelAgents.was === null && modelAgents.becomes === null)
        ? {}
        : { modelAgents }),
    };
  });
}

/**
 * The info strip: only what changes rights or spending — autopilot turned on
 * or set to a new intake or concurrency, and approval that runs without asking.
 */
export function noticesOf(
  next: {
    autopilotEnabled: boolean;
    autopilotIntakeStatus: TaskStatus;
    autopilotMaxConcurrent: number;
    approval: string | null;
  },
  changed: ReadonlySet<CardField>,
): string[] {
  const notices: string[] = [];
  const autopilotMoved =
    changed.has('autopilotEnabled') ||
    changed.has('autopilotMaxConcurrent') ||
    changed.has('autopilotIntakeStatus');
  if (next.autopilotEnabled && autopilotMoved) {
    notices.push(
      takesCardsFrom(next.autopilotIntakeStatus)
        ? 'Autopilot starts agents on the cards in ' +
            next.autopilotIntakeStatus +
            ' by itself, ' +
            String(next.autopilotMaxConcurrent) +
            ' at a time.'
        : 'Autopilot starts nothing: it takes no cards from done. Pick another intake column.',
    );
  }
  if (isUnattendedApproval(next.approval) && changed.has('approval')) {
    notices.push(
      'Runs without asking: the agent runs every tool without a question.',
    );
  }
  return notices;
}

/** What a create card assumes for the autopilot fields it leaves unset. */
export const AUTOPILOT_CREATE_DEFAULTS = {
  intake: 'todo',
  maxConcurrent: PROJECT_DEFAULT_MAX_CONCURRENT,
} as const;

/** The folder a `<set:…>` token names among the given folders, or null when none does. */
export function folderOfToken(
  token: string,
  folders: readonly string[],
): string | null {
  return folders.find((folder) => configDirToken(folder) === token) ?? null;
}

/** A profile folder's own name: what a card shows when the user named no profile for it. */
export function folderNameOf(configDir: string): string {
  return configDir.split('/').filter(Boolean).at(-1) ?? configDir;
}
