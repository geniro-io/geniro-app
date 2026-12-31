import type { AgentKind } from '../../runs/runs.types';
import {
  MAX_MEMBER_MCP_DISABLED,
  type TeamAgentPoolMember,
  type TeamMember,
  type TeamOverlayMember,
} from '../teams.types';

/**
 * Every connection an account is known to have, by name. Null while it could
 * not be read; `'not-applied'` where the agent app ignores a list of picked ones.
 */
export type AccountConnectionNames = readonly string[] | 'not-applied' | null;

export type NamesOfAccount = (
  agent: AgentKind,
  configDir: string | null,
) => AccountConnectionNames;

type Runner = Pick<
  TeamAgentPoolMember,
  'agent' | 'configDir' | 'mcpAllowed' | 'mcpDisabled'
>;

/** The accounts whose picked connections a member holds, its backups' included. */
export function pickingAccounts(
  member: Pick<TeamMember, 'pool'> & Runner,
): { agent: AgentKind; configDir: string | null }[] {
  return [member, ...(member.pool ?? [])]
    .filter((runner) => runner.mcpAllowed !== undefined)
    .map(({ agent, configDir }) => ({ agent, configDir: configDir ?? null }));
}

/**
 * What a runner has off, said without its list of picked connections: every
 * other connection its account is known to have. Null while the account could
 * not be read, names nothing that was picked, or has more of them than a list
 * of switches holds.
 */
export function offInsteadOfPicked(
  runner: Runner,
  namesOf: NamesOfAccount,
): string[] | null {
  const off = runner.mcpDisabled ?? [];
  if (runner.mcpAllowed === undefined) {
    return [...off];
  }
  const names = namesOf(runner.agent, runner.configDir ?? null);
  if (names === null) {
    return null;
  }
  if (names === 'not-applied') {
    return [...off];
  }
  const picked = new Set(runner.mcpAllowed);
  if (picked.size > 0 && !names.some((name) => picked.has(name))) {
    return null;
  }
  const all = [
    ...new Set([...off, ...names.filter((name) => !picked.has(name))]),
  ];
  return all.length > MAX_MEMBER_MCP_DISABLED ? null : all;
}

/** Whether every list of picked connections `member` holds can be said as switches. */
export function canSwitch(
  member: Pick<TeamMember, 'pool'> & Runner,
  namesOf: NamesOfAccount,
): boolean {
  return [member, ...(member.pool ?? [])].every(
    (runner) => offInsteadOfPicked(runner, namesOf) !== null,
  );
}

/** `runner` with switches in place of its list of picked connections. */
export function withSwitches<T extends Runner>(
  runner: T,
  namesOf: NamesOfAccount,
): T {
  if (runner.mcpAllowed === undefined) {
    return runner;
  }
  const { mcpAllowed: _, mcpDisabled: _off, ...rest } = runner;
  const off = offInsteadOfPicked(runner, namesOf)!;
  return { ...rest, ...(off.length === 0 ? {} : { mcpDisabled: off }) } as T;
}

/** A member with switches in place of its own list of picked connections and of each backup's. */
export function withEverySwitch<T extends Pick<TeamMember, 'pool'> & Runner>(
  member: T,
  namesOf: NamesOfAccount,
): T {
  const own = withSwitches(member, namesOf);
  return own.pool === undefined
    ? own
    : {
        ...own,
        pool: own.pool.map((entry) => withSwitches(entry, namesOf)),
      };
}

/** What a member and each of its backups have off by name, in one order. */
export function offOf(
  member: Pick<TeamMember, 'pool' | 'mcpDisabled'>,
): string[][] {
  return [member, ...(member.pool ?? [])].map((runner) =>
    [...(runner.mcpDisabled ?? [])].sort(),
  );
}

const sameNames = (
  one: readonly string[] | undefined,
  other: readonly string[] | undefined,
): boolean =>
  JSON.stringify([...(one ?? [])].sort()) ===
  JSON.stringify([...(other ?? [])].sort());

/**
 * One layer of differences without its lists of picked connections, so that
 * the member it is laid over ends with exactly what it had off `before`.
 * `laid` lays a change over what the layer stands on now.
 */
export function changeWithSwitches<T extends TeamOverlayMember>(
  change: T,
  before: Omit<TeamMember, 'id'>,
  laid: (change: T) => Pick<TeamMember, 'mcpDisabled'>,
  namesOf: NamesOfAccount,
): T {
  const { mcpAllowed: _, ...rest } = change;
  const next = {
    ...rest,
    ...(change.pool === undefined
      ? {}
      : { pool: change.pool.map((entry) => withSwitches(entry, namesOf)) }),
  } as T;
  const off = offInsteadOfPicked(before, namesOf)!;
  return sameNames(laid(next).mcpDisabled, off)
    ? next
    : { ...next, mcpDisabled: off };
}
