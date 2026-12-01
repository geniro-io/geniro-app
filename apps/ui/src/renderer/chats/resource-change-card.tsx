import { FileText, Info } from 'lucide-react';
import { Fragment } from 'react';

import type { SettingsChange } from '../../shared/contracts';
import { ClampedText } from '../components/clamped-text';
import { Row, RowText } from '../components/ui/row';
import { Tag, type TagHue } from '../components/ui/tag';
import type { CardReportSent, DaemonClient } from '../daemon-client';
import { isRemoteRuntime } from '../remote/remote-session';
import { isResourceChangeTool } from './geniro-tool';
import { recordOf } from './tool-result-text';

/** The answer a settings card's Apply sends with its verdict. */
export const SETTINGS_APPLY_ANSWER = 'apply';

/** How long a settings Apply waits for the daemon's verdict ack before it gives up on the write. */
const SETTINGS_ACK_WAIT_MS = 30_000;

/**
 * A resource card's `approval_request` input, read defensively.
 *
 * TWIN PARSER: apps/daemon/src/v1/agents/chat.types.ts `ResourceCardInput`
 * (with `ResourceCardSettingsApply`). A shape change there must be mirrored here.
 */
export type ResourceCardResource =
  'project' | 'label_instructions' | 'group' | 'team' | 'plugin' | 'settings';
export type ResourceCardAction =
  'create' | 'change' | 'delete' | 'import' | 'export';
type ChangeTag = 'added' | 'changed' | 'removed';
type ConsequenceKind = 'deleted' | 'kept' | 'affected';

export interface ResourceCardRow {
  label: string;
  value: string;
}

export interface ResourceCardChange {
  label: string;
  was: string | null;
  becomes: string | null;
  tag: ChangeTag;
}

export interface ResourceCardConsequence {
  kind: ConsequenceKind;
  label: string;
  detail: string | null;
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
}

const RESOURCE_NOUNS: Readonly<Record<ResourceCardResource, string>> = {
  project: 'project',
  label_instructions: 'label',
  group: 'group',
  team: 'team',
  plugin: 'plugin',
  settings: 'settings',
};
const RESOURCE_KINDS: readonly ResourceCardResource[] = [
  'project',
  'label_instructions',
  'group',
  'team',
  'plugin',
  'settings',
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
];

const CHANGE_TAG_OF: Readonly<
  Record<ChangeTag, { label: string; hue: TagHue }>
> = {
  added: { label: 'added', hue: 'green' },
  changed: { label: 'changed', hue: 'neutral' },
  removed: { label: 'removed', hue: 'crimson' },
};
const CONSEQUENCE_HUE: Readonly<Record<ConsequenceKind, TagHue>> = {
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
      return label === null || value === null ? null : { label, value };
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
          };
    }),
    consequences: listOf(record.consequences, (item) => {
      const kind = oneOf(item.kind, CONSEQUENCE_KINDS);
      const label = textOf(item.label);
      return kind === null || label === null
        ? null
        : { kind, label, detail: textOf(item.detail) };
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
      return { title: `${requester} proposes a new ${noun}`, meta: card.name };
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

/** The receipt's verb for a settled card: a delete declined is a kept thing. */
export function resourceVerbOf(card: ResourceCard, approved: boolean): string {
  if (approved) {
    return 'You approved';
  }
  return card.action === 'delete' ? 'You kept' : 'You declined';
}

/** The receipt's detail: the reason when the write was not saved, else what the card was about. */
export function resourceReceiptDetailOf(
  card: ResourceCard,
  notSaved: boolean,
  answer: string | null,
): string {
  return notSaved && answer !== null ? answer : card.summary;
}

/** Whether a settings card's Apply is withheld here: a phone cannot write a field only the Mac sets. */
export function settingsWaitForMac(
  settings: ResourceCardSettingsApply | null,
): boolean {
  return settings !== null && settings.macOnly.length > 0 && isRemoteRuntime();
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
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-[6px]">
      {change.was === null ? null : (
        <div className="min-w-0 text-hint">
          <ClampedText slot="resource-value" text={change.was} lines={3} />
        </div>
      )}
      {change.was === null || change.becomes === null ? null : (
        <span aria-hidden="true" className="text-hint">
          →
        </span>
      )}
      {change.becomes === null ? null : (
        <div className="min-w-0 font-medium text-foreground">
          <ClampedText slot="resource-value" text={change.becomes} lines={3} />
        </div>
      )}
    </div>
  );
}

/** The body a resource card draws under its header: what it would write, and the notices it must carry. */
export function ResourceChangeBody({
  card,
}: {
  card: ResourceCard;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[8px]" data-slot="resource-change-body">
      {card.path === null ? null : (
        <Row
          gap={2}
          data-slot="resource-path"
          className="min-h-[24px] font-mono text-[12px] text-muted-foreground">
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
                {row.value}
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
              className="flex min-w-0 items-start gap-[8px]">
              <Tag hue={CHANGE_TAG_OF[change.tag].hue}>
                {CHANGE_TAG_OF[change.tag].label}
              </Tag>
              <div className="flex min-w-0 flex-col">
                <span className="font-medium text-foreground">
                  {change.label}
                </span>
                <ChangeValues change={change} />
              </div>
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
              <Tag hue={CONSEQUENCE_HUE[item.kind]}>{item.kind}</Tag>
              <span className="min-w-0 break-words text-foreground">
                {item.label}
                {item.detail === null ? null : (
                  <span className="text-hint"> {item.detail}</span>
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
  try {
    const result = await window.geniro.applySettingsChange(change);
    return result.ok
      ? { outcome: 'saved', revision: result.revision }
      : { outcome: 'not-saved', reason: result.message };
  } catch {
    return {
      outcome: 'not-saved',
      reason: 'the settings could not be written',
    };
  }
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
    void writeSettings(settings).then((outcome) =>
      port.sendCardReport({ runId, requestId, ...outcome }),
    );
  });
  const timer = setTimeout(stop, SETTINGS_ACK_WAIT_MS);
}
