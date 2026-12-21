import {
  Download,
  FileText,
  FolderPlus,
  Info,
  type LucideIcon,
  PanelLeft,
  Pencil,
  Plug,
  Puzzle,
  SlidersHorizontal,
  Tag as TagIcon,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { Fragment } from 'react';

import type {
  SettingsChange,
  SettingsChangeResult,
} from '../../shared/contracts';
import { isThemePreference, themePreferenceLabel } from '../../shared/themes';
import { ClampedText } from '../components/clamped-text';
import { Row, RowText } from '../components/ui/row';
import { Tag, type TagHue } from '../components/ui/tag';
import { cn } from '../components/ui/utils';
import type { CardReportSent, DaemonClient } from '../daemon-client';
import { isRemoteRuntime } from '../remote/remote-session';
import {
  COMMIT_MARKING_OPTIONS,
  KNOWLEDGE_AGENT_WRITES,
  MEMORY_AGENT_WRITES,
  REFLECTION_MODES,
} from '../settings/setting-choices';
import { taskStatusMeta } from '../tasks/task-status';
import { setThemePreference } from '../theme/apply-theme';
import { MODE_LABELS } from './approval-mode-select';
import { isResourceChangeTool } from './geniro-tool';
import { recordOf } from './tool-result-text';

/** The longest new value set in bold, as the prototype sets a name or a short value; a longer text stays in the body weight. */
const EMPHASIS_MAX_CHARS = 60;

/** The answer a settings card's Apply sends with its verdict. */
export const SETTINGS_APPLY_ANSWER = 'apply';

/** How long a settings Apply waits for the daemon's verdict ack before it gives up on the write. */
const SETTINGS_ACK_WAIT_MS = 30_000;

/**
 * A resource card's `approval_request` input, read defensively.
 *
 * TWIN PARSER: apps/daemon/src/v1/agents/chat.types.ts `ResourceCardInput`
 * (with `ResourceCardSettingsApply` and `ResourceCardOption`). A shape change
 * there must be mirrored here.
 */
export type ResourceCardResource =
  | 'project'
  | 'label_instructions'
  | 'group'
  | 'team'
  | 'plugin'
  | 'settings'
  | 'mcp_server';
export type ResourceCardAction =
  'create' | 'change' | 'delete' | 'import' | 'export';
type ChangeTag = 'added' | 'changed' | 'removed';
type ConsequenceKind = 'deleted' | 'kept' | 'affected' | 'none';
export type ResourceCardVocabulary =
  | 'theme'
  | 'approval'
  | 'taskStatus'
  | 'memoryWrites'
  | 'knowledgeWrites'
  | 'lessonsMode'
  | 'commitAttribution';
type LineVocabulary = Partial<Record<string, ResourceCardVocabulary>>;

export interface ResourceCardRow {
  label: string;
  value: string;
  /** A folder or file path, drawn in the monospace face. */
  path?: boolean;
  vocabulary?: ResourceCardVocabulary;
}

export interface ResourceCardChange {
  label: string;
  was: string | null;
  becomes: string | null;
  tag: ChangeTag;
  path?: boolean;
  vocabulary?: ResourceCardVocabulary;
  lineVocabulary?: LineVocabulary;
}

export interface ResourceCardConsequence {
  kind: ConsequenceKind;
  label: string;
  detail: string | null;
  path?: boolean;
}

export interface ResourceCardMember {
  name: string;
  agent: string;
  model: string | null;
  approval: string;
  runsUnasked: boolean;
  profile: string | null;
  mcpServers: string[];
}

export interface ResourceCardSettingsApply {
  patch: Record<string, unknown>;
  expected: Record<string, unknown>;
  macOnly: string[];
}

/** A card's one opt-in tick, off until the user ticks it. */
export interface ResourceCardOption {
  /** What a ticked primary press sends with its verdict. */
  answer: string;
  label: string;
  detail: string | null;
}

export interface ResourceCard {
  resource: ResourceCardResource;
  action: ResourceCardAction;
  name: string;
  summary: string;
  primary: string;
  rows: ResourceCardRow[];
  changes: ResourceCardChange[];
  consequences: ResourceCardConsequence[];
  members: ResourceCardMember[];
  path: string | null;
  notices: string[];
  settings: ResourceCardSettingsApply | null;
  /** Its primary button answers only from the Mac. */
  macOnly: boolean;
  option: ResourceCardOption | null;
}

const RESOURCE_NOUNS: Readonly<Record<ResourceCardResource, string>> = {
  project: 'project',
  label_instructions: 'label',
  group: 'sidebar group',
  team: 'team',
  plugin: 'plugin',
  settings: 'settings',
  mcp_server: 'MCP server',
};
const RESOURCE_KINDS: readonly ResourceCardResource[] = [
  'project',
  'label_instructions',
  'group',
  'team',
  'plugin',
  'settings',
  'mcp_server',
];
const RESOURCE_ACTIONS: readonly ResourceCardAction[] = [
  'create',
  'change',
  'delete',
  'import',
  'export',
];
const CHANGE_TAGS: readonly ChangeTag[] = ['added', 'changed', 'removed'];
const CONSEQUENCE_KINDS: readonly ConsequenceKind[] = [
  'deleted',
  'kept',
  'affected',
  'none',
];
const VOCABULARIES: readonly ResourceCardVocabulary[] = [
  'theme',
  'approval',
  'taskStatus',
  'memoryWrites',
  'knowledgeWrites',
  'lessonsMode',
  'commitAttribution',
];

const CHANGE_TAG_OF: Readonly<
  Record<ChangeTag, { label: string; hue: TagHue }>
> = {
  added: { label: 'added', hue: 'green' },
  changed: { label: 'changed', hue: 'neutral' },
  removed: { label: 'removed', hue: 'crimson' },
};
const CONSEQUENCE_HUE: Readonly<
  Record<Exclude<ConsequenceKind, 'none'>, TagHue>
> = {
  deleted: 'crimson',
  kept: 'neutral',
  affected: 'caramel',
};

function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null {
  return allowed.find((item) => item === value) ?? null;
}

function vocabularyOf(value: unknown): ResourceCardVocabulary | undefined {
  return oneOf(value, VOCABULARIES) ?? undefined;
}

function lineVocabularyOf(value: unknown): LineVocabulary | undefined {
  const record = recordOf(value);
  if (record === null) {
    return undefined;
  }
  const lines: LineVocabulary = {};
  for (const [label, vocabulary] of Object.entries(record)) {
    const known = vocabularyOf(vocabulary);
    if (known !== undefined) {
      lines[label] = known;
    }
  }
  return lines;
}

function labelOf(
  choices: readonly { id?: string; value?: string; label: string }[],
  value: string,
): string {
  return (
    choices.find((choice) => (choice.id ?? choice.value) === value)?.label ??
    value
  );
}

/** A stored value worded as the app's own screen for it words it; an unknown value as it is. */
export function valueWordOf(
  vocabulary: ResourceCardVocabulary,
  value: string,
): string {
  switch (vocabulary) {
    case 'theme':
      return isThemePreference(value) ? themePreferenceLabel(value) : value;
    case 'approval':
      return labelOf(MODE_LABELS, value);
    case 'taskStatus':
      return taskStatusMeta(value).label;
    case 'memoryWrites':
      return labelOf(MEMORY_AGENT_WRITES, value);
    case 'knowledgeWrites':
      return labelOf(KNOWLEDGE_AGENT_WRITES, value);
    case 'lessonsMode':
      return labelOf(REFLECTION_MODES, value);
    case 'commitAttribution':
      return labelOf(COMMIT_MARKING_OPTIONS, value);
  }
}

/** A card value with its stored words replaced: the whole value, or each `Label: value` line its label names. */
export function wordedValue(
  value: string,
  vocabulary: ResourceCardVocabulary | undefined,
  lineVocabulary: LineVocabulary | undefined,
): string {
  if (vocabulary !== undefined) {
    return valueWordOf(vocabulary, value);
  }
  if (lineVocabulary === undefined) {
    return value;
  }
  return value
    .split('\n')
    .map((line) => {
      const at = line.indexOf(': ');
      const lineWords = at < 0 ? undefined : lineVocabulary[line.slice(0, at)];
      return lineWords === undefined
        ? line
        : line.slice(0, at + 2) + valueWordOf(lineWords, line.slice(at + 2));
    })
    .join('\n');
}

function stringsOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function listOf<T>(
  value: unknown,
  read: (entry: Record<string, unknown>) => T | null,
): T[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: T[] = [];
  for (const entry of value) {
    const record = recordOf(entry);
    const parsed = record === null ? null : read(record);
    if (parsed !== null) {
      out.push(parsed);
    }
  }
  return out;
}

function settingsApplyOf(value: unknown): ResourceCardSettingsApply | null {
  const record = recordOf(value);
  if (record === null) {
    return null;
  }
  const patch = recordOf(record.patch);
  const expected = recordOf(record.expected);
  return patch === null || expected === null
    ? null
    : { patch, expected, macOnly: stringsOf(record.macOnly) };
}

function optionOf(value: unknown): ResourceCardOption | null {
  const record = recordOf(value);
  const answer = textOf(record?.answer);
  const label = textOf(record?.label);
  return record === null || answer === null || label === null
    ? null
    : { answer, label, detail: textOf(record.detail) };
}

/** The card a resource tool's input describes, or null when it is not a readable resource card. */
export function resourceCardOf(input: unknown): ResourceCard | null {
  const record = recordOf(input);
  if (record === null) {
    return null;
  }
  const resource = oneOf(record.resource, RESOURCE_KINDS);
  const action = oneOf(record.action, RESOURCE_ACTIONS);
  const name = textOf(record.name);
  const primary = textOf(record.primary);
  if (
    resource === null ||
    action === null ||
    name === null ||
    primary === null
  ) {
    return null;
  }
  return {
    resource,
    action,
    name,
    summary: textOf(record.summary) ?? name,
    primary,
    rows: listOf(record.rows, (row) => {
      const label = textOf(row.label);
      const value = textOf(row.value);
      return label === null || value === null
        ? null
        : {
            label,
            value,
            path: row.path === true,
            vocabulary: vocabularyOf(row.vocabulary),
          };
    }),
    changes: listOf(record.changes, (change) => {
      const label = textOf(change.label);
      const tag = oneOf(change.tag, CHANGE_TAGS);
      return label === null || tag === null
        ? null
        : {
            label,
            was: textOf(change.was),
            becomes: textOf(change.becomes),
            tag,
            path: change.path === true,
            vocabulary: vocabularyOf(change.vocabulary),
            lineVocabulary: lineVocabularyOf(change.lineVocabulary),
          };
    }),
    consequences: listOf(record.consequences, (item) => {
      const kind = oneOf(item.kind, CONSEQUENCE_KINDS);
      const label = textOf(item.label);
      return kind === null || label === null
        ? null
        : {
            kind,
            label,
            detail: textOf(item.detail),
            path: item.path === true,
          };
    }),
    members: listOf(record.members, (member) => {
      const name = textOf(member.name);
      const agent = textOf(member.agent);
      const approval = textOf(member.approval);
      return name === null || agent === null || approval === null
        ? null
        : {
            name,
            agent,
            model: textOf(member.model),
            approval,
            runsUnasked: member.runsUnasked === true,
            profile: textOf(member.profile),
            mcpServers: stringsOf(member.mcpServers),
          };
    }),
    path: textOf(record.path),
    notices: stringsOf(record.notices),
    settings: settingsApplyOf(record.settings),
    macOnly: record.macOnly === true,
    option: optionOf(record.option),
  };
}

/** The sentence a card's header names, and the figure beside it. */
export function resourceHeaderOf(
  requester: string,
  card: ResourceCard,
): { title: string; meta: string | null } {
  const noun = RESOURCE_NOUNS[card.resource];
  const count =
    card.changes.length === 1 ? '1 change' : `${card.changes.length} changes`;
  switch (card.action) {
    case 'create':
      return card.resource === 'label_instructions'
        ? {
            title: `${requester} proposes instructions for label ${card.name}`,
            meta: card.rows.find((row) => row.label === 'Scope')?.value ?? null,
          }
        : { title: `${requester} proposes a new ${noun}`, meta: card.name };
    case 'change':
      return card.resource === 'settings'
        ? { title: `${requester} proposes settings changes`, meta: count }
        : {
            title: `${requester} proposes changes to ${noun} ${card.name}`,
            meta: count,
          };
    case 'delete':
      return {
        title: `${requester} wants to delete ${noun} ${card.name}`,
        meta: null,
      };
    case 'import':
      if (card.resource === 'mcp_server') {
        return {
          title:
            card.rows.length === 1
              ? `${requester} wants to move ${noun} ${card.name} into Geniro`
              : `${requester} wants to move ${card.name} into Geniro`,
          meta: null,
        };
      }
      return {
        title: `${requester} wants to import team ${card.name}`,
        meta: null,
      };
    case 'export':
      return {
        title: `${requester} wants to export team ${card.name}`,
        meta: null,
      };
  }
}

const RESOURCE_ICON_OF: Readonly<Partial<Record<string, LucideIcon>>> = {
  'project:create': FolderPlus,
  'label_instructions:create': TagIcon,
  'group:create': PanelLeft,
  'team:create': Users,
  'team:delete': Users,
  'plugin:create': Puzzle,
  'plugin:delete': Puzzle,
  'settings:change': SlidersHorizontal,
  'mcp_server:create': Plug,
  'mcp_server:change': Plug,
  'mcp_server:import': Plug,
};
const ACTION_ICON_OF: Readonly<Record<ResourceCardAction, LucideIcon>> = {
  create: FolderPlus,
  change: Pencil,
  delete: Trash2,
  import: Upload,
  export: Download,
};

/** The header glyph of a resource card: its resource's glyph for the action when one is drawn, else the action's own. */
export function resourceIconOf(card: ResourceCard): React.JSX.Element {
  const Icon =
    RESOURCE_ICON_OF[`${card.resource}:${card.action}`] ??
    ACTION_ICON_OF[card.action];
  return <Icon aria-hidden="true" />;
}

/** What a pressed card's write came to, in its own action's words: a delete is Deleted, never Saved. */
export function resourceOutcomeWord(
  card: ResourceCard | null,
  written: boolean,
): string {
  if (card?.action === 'delete') {
    return written ? 'Deleted' : 'Not deleted';
  }
  return written ? 'Saved' : 'Not saved';
}

/** The verdict's verb for a settled card: a delete declined is a kept thing. */
export function resourceVerbOf(card: ResourceCard, approved: boolean): string {
  if (approved) {
    return 'You approved';
  }
  return card.action === 'delete' ? 'You kept' : 'You declined';
}

/** Whether a settings card's Apply is withheld here: a phone cannot write a field only the Mac sets. */
export function settingsWaitForMac(
  settings: ResourceCardSettingsApply | null,
): boolean {
  return settings !== null && settings.macOnly.length > 0 && isRemoteRuntime();
}

/** Whether a card's primary button is withheld here: a phone cannot make a write only the Mac may make. */
export function resourceWaitsForMac(card: ResourceCard | null): boolean {
  return (
    card !== null &&
    ((card.macOnly && isRemoteRuntime()) || settingsWaitForMac(card.settings))
  );
}

function memberLine(member: ResourceCardMember): string {
  return member.model === null
    ? member.agent
    : `${member.agent} · ${member.model}`;
}

function ChangeValues({
  change,
}: {
  change: ResourceCardChange;
}): React.JSX.Element | null {
  if (change.was === null && change.becomes === null) {
    return null;
  }
  const valueClass = change.path === true ? 'type-mono' : undefined;
  const worded = (value: string): string =>
    wordedValue(value, change.vocabulary, change.lineVocabulary);
  const becomes = change.becomes === null ? null : worded(change.becomes);
  const emphasised =
    becomes !== null &&
    !becomes.includes('\n') &&
    becomes.length <= EMPHASIS_MAX_CHARS;
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-[6px]">
      {change.was === null ? null : (
        <div className="min-w-0 text-hint">
          <ClampedText
            slot="resource-value"
            text={worded(change.was)}
            lines={3}
            className={valueClass}
          />
        </div>
      )}
      {change.was === null || change.becomes === null ? null : (
        <span aria-hidden="true" className="text-hint">
          →
        </span>
      )}
      {becomes === null ? null : (
        <div
          data-slot="resource-new-value"
          className={cn(
            'min-w-0 text-foreground',
            emphasised && 'font-semibold',
          )}>
          <ClampedText
            slot="resource-value"
            text={becomes}
            lines={3}
            className={valueClass}
          />
        </div>
      )}
    </div>
  );
}

/** The body a resource card draws under its header: what it would write, and the notices it must carry. */
export function ResourceChangeBody({
  card,
  pending,
}: {
  card: ResourceCard;
  /** Whether the card still waits on a press; a settings card then says where its Apply writes. */
  pending: boolean;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[8px]" data-slot="resource-change-body">
      {card.path === null ? null : (
        <Row
          gap={2}
          data-slot="resource-path"
          className="min-h-[24px] type-mono text-muted-foreground">
          <FileText aria-hidden="true" className="size-[14px] shrink-0" />
          <RowText>{card.path}</RowText>
        </Row>
      )}
      {card.rows.length === 0 ? null : (
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-[14px] gap-y-[4px] text-[12.5px]">
          {card.rows.map((row) => (
            <Fragment key={row.label}>
              <dt className="whitespace-nowrap text-hint">{row.label}</dt>
              <dd className="m-0 min-w-0 break-words text-foreground">
                <ClampedText
                  slot="resource-value"
                  text={wordedValue(row.value, row.vocabulary, undefined)}
                  lines={4}
                  className={row.path === true ? 'type-mono' : undefined}
                />
              </dd>
            </Fragment>
          ))}
        </dl>
      )}
      {card.changes.length === 0 ? null : (
        <ul
          data-slot="resource-changes"
          className="m-0 flex list-none flex-col gap-[6px] p-0 text-[12.5px]">
          {card.changes.map((change) => (
            <li
              key={change.label}
              data-tag={change.tag}
              className="flex min-w-0 flex-wrap items-baseline gap-x-[8px] gap-y-[3px]">
              <Tag hue={CHANGE_TAG_OF[change.tag].hue}>
                {CHANGE_TAG_OF[change.tag].label}
              </Tag>
              <span className="font-medium text-foreground">
                {change.label}
              </span>
              <ChangeValues change={change} />
            </li>
          ))}
        </ul>
      )}
      {card.consequences.length === 0 ? null : (
        <ul
          data-slot="resource-consequences"
          className="m-0 flex list-none flex-col gap-[6px] p-0 text-[12.5px]">
          {card.consequences.map((item) => (
            <li
              key={item.label}
              data-kind={item.kind}
              className="flex min-w-0 items-start gap-[8px]">
              {item.kind === 'none' ? null : (
                <Tag hue={CONSEQUENCE_HUE[item.kind]}>{item.kind}</Tag>
              )}
              <span
                className={cn(
                  'min-w-0 break-words',
                  item.kind === 'none' ? 'text-hint' : 'text-foreground',
                )}>
                {item.label}
                {item.detail === null ? null : (
                  <span
                    className={cn(
                      'text-hint',
                      item.path === true && 'type-mono',
                    )}>
                    {' '}
                    {item.detail}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {card.members.length === 0 ? null : (
        <ul
          data-slot="resource-members"
          className="m-0 flex list-none flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-card p-0">
          {card.members.map((member) => (
            <li
              key={member.name}
              data-runs-unasked={member.runsUnasked ? 'yes' : 'no'}
              className="flex min-w-0 flex-col gap-[2px] px-[10px] py-[6px] text-[12.5px]">
              <span className="min-w-0 break-words">
                <span className="font-medium text-foreground">
                  {member.name}
                </span>{' '}
                <span className="text-muted-foreground">
                  {memberLine(member)}
                </span>
              </span>
              <span className="flex min-w-0 flex-wrap gap-x-[10px] text-[12px] text-hint">
                <span>{member.approval}</span>
                {member.runsUnasked ? (
                  <span className="font-medium text-attention">
                    Runs without asking
                  </span>
                ) : null}
                {member.profile === null ? null : (
                  <span>Profile {member.profile}</span>
                )}
                {member.mcpServers.length === 0 ? null : (
                  <span>MCP {member.mcpServers.join(', ')}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {card.notices.map((notice) => (
        <div
          key={notice}
          data-slot="resource-notice"
          className="flex items-start gap-[8px] rounded-lg bg-attention-soft px-[10px] py-[6px] text-[12.5px] text-foreground">
          <Info
            aria-hidden="true"
            className="mt-[2px] size-[14px] shrink-0 text-attention"
          />
          <span className="min-w-0 break-words">{notice}</span>
        </div>
      ))}
      {pending &&
      card.settings !== null &&
      !settingsWaitForMac(card.settings) ? (
        <p
          data-slot="resource-applied-here"
          className="m-0 text-[12.5px] text-hint">
          Applied by this window.
        </p>
      ) : null}
    </div>
  );
}

/** The settings patch a row's settings card would apply, or null when the row is no settings card. */
export function settingsApplyOfRow(
  payload: unknown,
): ResourceCardSettingsApply | null {
  const row = recordOf(payload);
  if (
    row === null ||
    typeof row.toolName !== 'string' ||
    !isResourceChangeTool(row.toolName)
  ) {
    return null;
  }
  return resourceCardOf(row.input)?.settings ?? null;
}

/** The daemon-client calls a settings Apply needs; the client itself is passed, so a test can stand in for it. */
export type SettingsApplyPort = Pick<
  DaemonClient,
  'onVerdictAck' | 'sendCardReport'
>;

type SettingsOutcome = Pick<CardReportSent, 'outcome' | 'revision' | 'reason'>;

async function writeSettings(
  settings: ResourceCardSettingsApply,
): Promise<SettingsOutcome> {
  const change: SettingsChange = {
    patch: settings.patch,
    expected: settings.expected,
  };
  let result: SettingsChangeResult;
  try {
    result = await window.geniro.applySettingsChange(change);
  } catch {
    return {
      outcome: 'not-saved',
      reason: 'the settings could not be written',
    };
  }
  if (!result.ok) {
    return { outcome: 'not-saved', reason: result.message };
  }
  // Main's themeSource write cannot move a page painting an explicit theme,
  // so the window that applied it adopts it here, as the Settings picker does.
  if (isThemePreference(settings.patch.theme)) {
    setThemePreference(settings.patch.theme);
  }
  return { outcome: 'saved', revision: result.revision };
}

const appliedByThisWindow = new Set<string>();

/** Whether this window's Apply wrote the settings of the card a request asked about. */
export function wasAppliedByThisWindow(requestId: string): boolean {
  return appliedByThisWindow.has(requestId);
}

/**
 * Writes a settings card's patch once the daemon confirms this window's verdict
 * was the one that counts: only an `applied` ack writes, an `expired` ack (a
 * sibling window won) or `invalid` writes nothing. The write's outcome goes
 * back to the daemon as a `card_report`, which the agent's pending call waits on.
 */
export function applySettingsWhenAcked(
  port: SettingsApplyPort,
  runId: string,
  requestId: string,
  settings: ResourceCardSettingsApply,
): void {
  const stop = port.onVerdictAck((ack) => {
    if (ack.runId !== runId || ack.requestId !== requestId) {
      return;
    }
    stop();
    clearTimeout(timer);
    if (ack.status !== 'applied') {
      return;
    }
    void writeSettings(settings).then((outcome) => {
      if (outcome.outcome === 'saved') {
        appliedByThisWindow.add(requestId);
      }
      port.sendCardReport({ runId, requestId, ...outcome });
    });
  });
  const timer = setTimeout(stop, SETTINGS_ACK_WAIT_MS);
}
