import {
  RESOURCE_CARD_UNSET,
  type ResourceCardChange,
  type ResourceCardRow,
  type ResourceCardVocabulary,
} from '../../agents/chat.types';
import type { TaskStatus } from '../../tasks/tasks.types';
import { takesCardsFrom } from '../../tasks/utils/armed-intake';
import { PROJECT_DEFAULT_MAX_CONCURRENT } from '../projects.types';

/** The fields a project card shows, each under the label its row carries. */
export type CardField =
  | 'name'
  | 'folder'
  | 'groupId'
  | 'teamSlug'
  | 'agentId'
  | 'createWorktree'
  | 'autopilotEnabled'
  | 'autopilotIntakeStatus'
  | 'autopilotMaxConcurrent';

export const CARD_FIELD_LABELS: Readonly<Record<CardField, string>> = {
  name: 'Name',
  folder: 'Default folder',
  groupId: 'Group',
  teamSlug: 'Works here by default (team)',
  agentId: 'Works here by default (agent)',
  createWorktree: 'A worktree for each task',
  autopilotEnabled: 'Autopilot',
  autopilotIntakeStatus: 'Autopilot takes tasks from',
  autopilotMaxConcurrent: 'Autopilot tasks at the same time',
};

/** The fields a create card lists after its eight rows, each only once it is set. */
const CREATE_EXTRA_FIELDS: readonly CardField[] = [
  'createWorktree',
  'autopilotIntakeStatus',
  'autopilotMaxConcurrent',
];

const FIELD_VOCABULARY: Partial<Record<CardField, ResourceCardVocabulary>> = {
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
    case 'autopilotEnabled':
    case 'createWorktree':
      return value === true ? 'on' : 'off';
    default:
      return String(value);
  }
}

/** The rows of a create card: every field a project is created with, an unset one as its default. */
export function createRows(
  values: Partial<Record<CardField, unknown>>,
  names: CardNames,
): ResourceCardRow[] {
  const shown = (field: CardField): string | null =>
    displayValue(field, values[field], names);
  const rows: ResourceCardRow[] = [
    { label: CARD_FIELD_LABELS.name, value: shown('name') ?? '' },
    {
      label: CARD_FIELD_LABELS.folder,
      value: shown('folder') ?? RESOURCE_CARD_UNSET,
      ...markOf('folder'),
    },
    {
      label: 'Works here by default',
      value: shown('teamSlug') ?? shown('agentId') ?? RESOURCE_CARD_UNSET,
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

/** The was → becomes rows of a change card, one per changed field. */
export function changeRows(
  changes: readonly { field: CardField; was: unknown; becomes: unknown }[],
  names: CardNames,
): ResourceCardChange[] {
  return changes.map(({ field, was, becomes }) => {
    const before = displayValue(field, was, names);
    const after = displayValue(field, becomes, names);
    return {
      label: CARD_FIELD_LABELS[field],
      was: before,
      becomes: after,
      tag: before === null ? 'added' : after === null ? 'removed' : 'changed',
      ...markOf(field),
    };
  });
}

/**
 * The info strip: only what changes rights or spending — autopilot turned on
 * or set to a new intake or concurrency.
 */
export function noticesOf(
  next: {
    autopilotEnabled: boolean;
    autopilotIntakeStatus: TaskStatus;
    autopilotMaxConcurrent: number;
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
        ? 'Autopilot starts the tasks in ' +
            next.autopilotIntakeStatus +
            ' by itself, ' +
            String(next.autopilotMaxConcurrent) +
            ' at a time.'
        : 'Autopilot starts nothing: it takes no tasks from done. Pick another list.',
    );
  }
  return notices;
}

/** What a create card assumes for the autopilot fields it leaves unset. */
export const AUTOPILOT_CREATE_DEFAULTS = {
  intake: 'todo',
  maxConcurrent: PROJECT_DEFAULT_MAX_CONCURRENT,
} as const;
