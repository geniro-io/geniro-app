import { realpathSync } from 'node:fs';

import type { AgentKind } from '../../runs/runs.types';
import type { ApprovalMode, TeamMember } from '../teams.types';
import { poolMemberNode, poolMembersOf, poolSize } from './agent-pool';

/** The CLI settings of a member a run may change for itself. */
export interface MemberCliSettings {
  agent: AgentKind;
  model: string | null;
  effort: string | null;
  configDir: string | null;
}

/** Fields that belong to one CLI's vocabulary, cleared when the member moves to another CLI. */
const CLI_BOUND_FIELDS = [
  'model',
  'effort',
  'contextWindow',
  'modelParameters',
  'autoCompactPercent',
  'configDir',
  'mcpDisabled',
  'mcpAllowed',
] as const satisfies readonly (keyof TeamMember)[];

/** Fields of one model, cleared when the member moves to another model. */
const MODEL_BOUND_FIELDS = [
  'contextWindow',
  'modelParameters',
] as const satisfies readonly (keyof TeamMember)[];

export function cliSettingsOf(member: TeamMember): MemberCliSettings {
  return {
    agent: member.agent,
    model: member.model ?? null,
    effort: member.effort ?? null,
    configDir: member.configDir ?? null,
  };
}

/**
 * `member` running on `settings`: another CLI starts its CLI-bound fields over,
 * as switching a member's CLI in the editor does, and another model drops the
 * old model's window and parameters.
 */
export function withCliSettings(
  member: TeamMember,
  settings: MemberCliSettings,
): TeamMember {
  const out: TeamMember = { ...member, agent: settings.agent };
  if (settings.agent !== member.agent) {
    for (const field of CLI_BOUND_FIELDS) {
      delete out[field];
    }
  } else if (settings.model !== (member.model ?? null)) {
    for (const field of MODEL_BOUND_FIELDS) {
      delete out[field];
    }
  }
  for (const field of ['model', 'effort', 'configDir'] as const) {
    const value = settings[field];
    if (value === null) {
      delete out[field];
    } else {
      out[field] = value;
    }
  }
  return out;
}

/**
 * `member` compacting at `percent` on every pool slot, or `member` itself when
 * each slot already does.
 */
export function withAutoCompact(
  member: TeamMember,
  percent: number | null,
): TeamMember {
  const slots = [member, ...(member.pool ?? [])];
  if (slots.every((slot) => (slot.autoCompactPercent ?? null) === percent)) {
    return member;
  }
  const set = <T extends Pick<TeamMember, 'autoCompactPercent'>>(
    slot: T,
  ): T => {
    const out = { ...slot };
    if (percent === null) {
      delete out.autoCompactPercent;
    } else {
      out.autoCompactPercent = percent;
    }
    return out;
  };
  return {
    ...set(member),
    ...(member.pool === undefined ? {} : { pool: member.pool.map(set) }),
  };
}

/** `member` asking as `approval` says on every pool slot. */
export function withApproval(
  member: TeamMember,
  approval: ApprovalMode,
): TeamMember {
  return {
    ...member,
    approval,
    ...(member.pool === undefined
      ? {}
      : { pool: member.pool.map((slot) => ({ ...slot, approval })) }),
  };
}

/** What each pool slot's context window belongs to: its CLI, model and window choice. */
export function windowChoiceOf(member: TeamMember): string {
  return JSON.stringify(
    poolMembersOf(member).map((slot) => [
      slot.agent,
      slot.model ?? null,
      slot.contextWindow ?? null,
    ]),
  );
}

/** Where a member's CLI session lives: its CLI and its profile. */
export interface MemberAccount {
  agent: AgentKind;
  configDir: string | null;
}

export function accountOf(member: TeamMember): MemberAccount {
  return { agent: member.agent, configDir: member.configDir ?? null };
}

/** `account` with its profile folder as the disk names it, so two spellings of one folder match. */
export function canonicalAccount(account: MemberAccount): MemberAccount {
  if (account.configDir === null) {
    return account;
  }
  try {
    return { ...account, configDir: realpathSync.native(account.configDir) };
  } catch {
    return account;
  }
}

export function sameAccount(a: MemberAccount, b: MemberAccount): boolean {
  const left = canonicalAccount(a);
  const right = canonicalAccount(b);
  return left.agent === right.agent && left.configDir === right.configDir;
}

/** `NodeState.sessionMovedFrom` as stored. */
export function memberAccountJson(account: MemberAccount): string {
  return JSON.stringify(account);
}

/** `NodeState.sessionMovedFrom` read back, or null for none or a value it cannot read. */
export function readMemberAccount(json: string | null): MemberAccount | null {
  if (json === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(json);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'agent' in parsed &&
      typeof parsed.agent === 'string' &&
      'configDir' in parsed &&
      (parsed.configDir === null || typeof parsed.configDir === 'string')
    ) {
      return {
        agent: parsed.agent as AgentKind,
        configDir: parsed.configDir,
      };
    }
  } catch {
    return null;
  }
  return null;
}

/** Whether any of the member's CLI settings differ. */
export function cliSettingsChanged(
  before: TeamMember,
  after: TeamMember,
): boolean {
  const a = cliSettingsOf(before);
  const b = cliSettingsOf(after);
  return (
    a.agent !== b.agent ||
    a.model !== b.model ||
    a.effort !== b.effort ||
    a.configDir !== b.configDir
  );
}

/**
 * Whether the member's conversation can no longer resume its CLI session: a
 * session lives in the CLI that wrote it and under the profile it was opened
 * on, so another CLI or another profile opens a new one.
 */
export function sessionLeftBehind(
  before: TeamMember,
  after: TeamMember,
): boolean {
  return !sameAccount(accountOf(before), accountOf(after));
}

/** `Claude · opus · effort high · profile Work`: what a member now runs on, for the transcript. */
export function cliSettingsLabel(
  settings: MemberCliSettings,
  cliName: string,
  profileName: string | null,
): string {
  return [
    cliName,
    settings.model ?? 'default model',
    settings.effort === null ? null : `effort ${settings.effort}`,
    profileName === null ? 'default profile' : `profile ${profileName}`,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
}

/**
 * How a member's conversation goes on after its settings change: in the same
 * session, carried to another profile of the same CLI, or in a new session
 * that starts from its transcript (another CLI).
 */
export type SessionMove = 'same' | 'carry' | 'fresh';

export function sessionMoveOf(
  before: TeamMember,
  after: TeamMember,
): SessionMove {
  if (!sessionLeftBehind(before, after)) {
    return 'same';
  }
  return before.agent === after.agent ? 'carry' : 'fresh';
}

/** The transcript sentence for a member whose CLI settings this run changed. */
export function memberSettingsNotice(
  name: string,
  label: string,
  move: SessionMove,
): string {
  switch (move) {
    case 'same':
      return `${name} now runs on ${label}, from its next turn, in the same session.`;
    case 'carry':
      return `${name} now runs on ${label}. Its next turn moves its conversation to that account; if the agent app cannot move it, a new session starts carrying the conversation so far.`;
    case 'fresh':
      return `${name} now runs on ${label}. A session belongs to the agent app that wrote it, so its next turn starts a new session carrying the conversation so far.`;
  }
}

/**
 * The other pool member a pick on a pooled member's conversation, held by pool
 * member `runningOn`, selects as it stands: one whose settings it equals, or,
 * for a pick that changes only the profile of the member it runs on, the one on
 * that profile. Null when it names none.
 */
export function poolMemberPicked(
  node: TeamMember,
  runningOn: number,
  picked: MemberCliSettings,
): number | null {
  const running = poolMemberNode(node, runningOn);
  if (running === null) {
    return null;
  }
  const now = cliSettingsOf(running);
  const profileOnly =
    picked.agent === now.agent &&
    picked.model === now.model &&
    picked.effort === now.effort;
  const account: MemberAccount = {
    agent: picked.agent,
    configDir: picked.configDir,
  };
  for (let member = 1; member <= poolSize(node); member++) {
    const candidate = poolMemberNode(node, member);
    if (
      member === runningOn ||
      candidate === null ||
      !sameAccount(accountOf(candidate), account)
    ) {
      continue;
    }
    const settings = cliSettingsOf(candidate);
    if (
      profileOnly ||
      (settings.model === picked.model && settings.effort === picked.effort)
    ) {
      return member;
    }
  }
  return null;
}

/** The transcript sentence for a member whose settings this run changed while another pool member held its conversation. */
export function poolSettingsNotice(
  name: string,
  label: string,
  from: number,
): string {
  return `${name} now runs on ${label} as pool member 1 — its conversation leaves pool member ${from} and continues there in a new session.`;
}

/** The transcript sentence for a carry that did not take, so a new session started. */
export function sessionCarryFailedNotice(name: string, reason: string): string {
  return `${name}: its conversation could not be moved to the new profile (${reason}) — continuing in a new session carrying the conversation so far.`;
}

/** The excerpt's opening line for a member moved to another CLI or profile. */
export const SETTINGS_MOVE_TRANSCRIPT_LEAD =
  'You were moved to another CLI or profile for this run, so this is a new session of yours.';
