import { createHash } from 'node:crypto';

import { isScalar, parseDocument, visit } from 'yaml';

import type { AgentKind } from '../../runs/runs.types';
import type { Team, TeamOverlay } from '../teams.types';

/**
 * How `read_teams` shows an agent's `configDir`: the path of a profile
 * folder under the user's home never goes to the model's provider, so each
 * path is shown as a token naming it — `<set:` plus a short hash of the path,
 * `>`. The same path always reads as the same token, so a proposal that keeps
 * a token keeps that profile wherever it moves the agent
 * (`CliProfilesService.resolveTeam`).
 */
export const CONFIG_DIR_TOKEN_PREFIX = '<set:';

/** The token `read_teams` shows in place of `path`. */
export function configDirToken(path: string): string {
  const digest = createHash('sha256').update(path).digest('hex').slice(0, 8);
  return `${CONFIG_DIR_TOKEN_PREFIX}${digest}>`;
}

/** The team with every `configDir` its members, their pools and their accounts name tokenized. */
export function redactConfigDirs(team: Team): Team {
  return swapConfigDirs(team, (_agent, configDir) => configDirToken(configDir));
}

/**
 * An overlay file's YAML with every `configDir` value shown as its token and
 * every comment dropped — one can name a profile path too — the layout kept;
 * null for YAML that does not parse.
 */
export function redactOverlaySource(source: string): string | null {
  const document = parseDocument(source);
  if (document.errors.length > 0) {
    return null;
  }
  document.commentBefore = null;
  document.comment = null;
  visit(document, {
    Node(_, node) {
      node.commentBefore = null;
      node.comment = null;
    },
    Pair(_, pair) {
      if (
        isScalar(pair.key) &&
        pair.key.value === 'configDir' &&
        isScalar(pair.value) &&
        typeof pair.value.value === 'string'
      ) {
        pair.value.value = configDirToken(pair.value.value);
      }
    },
  });
  return document.toString();
}

/**
 * `text` with every real `configDir` of `team` replaced by its token — for
 * a refusal of a proposal whose paths were put back, which may quote one.
 */
export function redactConfigDirText(text: string, team: Team): string {
  return profilesOf(team).reduce(
    (redacted, { path }) => redacted.split(path).join(configDirToken(path)),
    text,
  );
}

/**
 * The first line of a message about a library file, for an agent: a YAML parse
 * error goes on to quote the file's lines around the fault, and a profile path
 * may be among them. The line it keeps names the fault and where it is.
 */
export function firstLineOf(message: string): string {
  return message.split('\n', 1)[0]!.replace(/:\s*$/, '');
}

/** What a `configDir` becomes for an agent of `agent`; null when no agent of the team has the id an overlay names. */
export type ConfigDirSwap = (
  agent: AgentKind | null,
  configDir: string,
) => string;

/** The team with every `configDir` its members, their pools and their accounts name replaced. */
export function swapConfigDirs(team: Team, swap: ConfigDirSwap): Team {
  return {
    ...team,
    members: team.members.map((member) => ({
      ...swapped(member, member.agent, swap),
      ...(member.pool === undefined
        ? {}
        : {
            pool: swappedEach(member.pool, swap),
          }),
      ...(member.mcpByAccount === undefined
        ? {}
        : { mcpByAccount: swappedEach(member.mcpByAccount, swap) }),
    })),
  };
}

/** {@link swapConfigDirs} for a project's overlay of `team`. */
export function swapOverlayConfigDirs(
  overlay: TeamOverlay,
  team: Team,
  swap: ConfigDirSwap,
): TeamOverlay {
  const agentOf = (id: string): AgentKind | null =>
    team.members.find((member) => member.id === id)?.agent ?? null;
  return {
    ...overlay,
    ...(overlay.allMembers === undefined
      ? {}
      : {
          allMembers: Object.fromEntries(
            Object.entries(overlay.allMembers).map(([agent, defaults]) => [
              agent,
              defaults === undefined
                ? defaults
                : swapped(defaults, agent as AgentKind, swap),
            ]),
          ),
        }),
    ...(overlay.members === undefined
      ? {}
      : {
          members: Object.fromEntries(
            Object.entries(overlay.members).map(([id, member]) => [
              id,
              {
                ...member,
                ...(member.settings === undefined
                  ? {}
                  : {
                      settings: swapped(
                        member.settings,
                        member.settings.agent ?? agentOf(id),
                        swap,
                      ),
                    }),
                ...(member.pool === undefined
                  ? {}
                  : {
                      pool: swappedEach(member.pool, swap),
                    }),
                ...(member.mcpByAccount === undefined
                  ? {}
                  : { mcpByAccount: swappedEach(member.mcpByAccount, swap) }),
              },
            ]),
          ),
        }),
  };
}

function swapped<T extends { configDir?: string | null }>(
  holder: T,
  agent: AgentKind | null,
  swap: ConfigDirSwap,
): T {
  return typeof holder.configDir === 'string'
    ? { ...holder, configDir: swap(agent, holder.configDir) }
    : holder;
}

function swappedEach<T extends { agent: AgentKind; configDir?: string }>(
  holders: readonly T[],
  swap: ConfigDirSwap,
): T[] {
  return holders.map((holder) => swapped(holder, holder.agent, swap));
}

/** An overlay's diff with the folder on each `configDir:` line replaced by what `nameOf` calls it. */
export function nameConfigDirLines(
  diffText: string,
  nameOf: (configDir: string) => string,
): string {
  return diffText.replace(
    /^([ +-]\s*(?:- )?configDir: )(.+)$/gm,
    (_line, lead: string, scalar: string) => {
      const value: unknown = parseDocument(scalar).toJS();
      return `${lead}${typeof value === 'string' ? nameOf(value) : scalar}`;
    },
  );
}

/** Every profile a team names, with the CLI that runs under it. */
export function profilesOf(team: Team): { path: string; agent: AgentKind }[] {
  return team.members.flatMap((member) =>
    [member, ...(member.pool ?? []), ...(member.mcpByAccount ?? [])].flatMap(
      (holder) =>
        holder.configDir === undefined
          ? []
          : [{ path: holder.configDir, agent: holder.agent }],
    ),
  );
}
