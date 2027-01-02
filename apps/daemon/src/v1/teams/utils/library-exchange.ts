import { BadRequestException } from '@packages/common';
import { parseDocument } from 'yaml';
import { z } from 'zod';

import { serializeYaml } from '../../../utils/yaml-merge';
import {
  type AgentDefinition,
  isBasedAgent,
  type OwnAgentDefinition,
  type SavedAgent,
  type SavedAgentChanges,
} from '../../agent-library/agent-library.types';
import { baseRefusal } from '../../agent-library/utils/library-scope';
import {
  agentPartOf,
  basedAgent,
} from '../../agent-library/utils/saved-agent-resolve';
import { compactChanges } from '../../agent-library/utils/saved-agent-yaml';
import { SINGLE_AGENT_NODE } from '../../agents/chat.types';
import type { AgentKind } from '../../runs/runs.types';
import {
  type ExchangedAgent,
  type ExchangedBasedAgent,
  ExchangedBasedAgentSchema,
  type ExchangedBasedTeam,
  ExchangedBasedTeamSchema,
  type ExchangedDocument,
  ExchangedDocumentSchema,
  type ExchangedOwnAgent,
  ExchangedOwnAgentSchema,
  type ExchangedOwnTeam,
  ExchangedOwnTeamSchema,
  type LibraryExchangeKind,
  type LibraryImportItem,
} from '../library-exchange.types';
import type {
  NewLibraryEntries,
  TeamFiles,
} from '../services/team-store.service';
import {
  type BasedTeamDefinition,
  type McpAccountSwitches,
  type OwnTeamDefinition,
  type Team,
  type TeamChanges,
  type TeamOverlayMember,
} from '../teams.types';
import {
  compactMemberChange,
  compactTeamChanges,
  readTeamDefinition,
} from './team-definition';
import { triggerMemberId } from './team-roster';
import { isReservedTeamSlug } from './team-slug';
import { sameJson } from './team-split';

/** A file of an agent or a team, with everything it stands on. */
export interface ExchangeFile {
  kind: LibraryExchangeKind;
  /** Every agent by its id in the file. */
  agents: Map<string, ExchangedAgent>;
  /** The exported agent's id, for a file of one. */
  agentId: string | null;
  team: ExchangedOwnTeam | ExchangedBasedTeam | null;
  baseTeam: (ExchangedOwnTeam & { id: string }) | null;
  documents: ExchangedDocument[];
}

function unreadable(message: string): never {
  throw new BadRequestException('LIBRARY_FILE_UNREADABLE', message);
}

function parsed<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value);
  return result.success
    ? result.data
    : unreadable(
        `${what} does not read: ${result.error.issues
          .slice(0, 5)
          .map(
            (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
          )
          .join('; ')}`,
      );
}

function pictureless<T extends Pick<SavedAgent, 'avatar'>>(value: T): T {
  if (value.avatar?.kind !== 'picture') {
    return value;
  }
  const { avatar: _avatar, ...rest } = value;
  return rest as T;
}

function sharedPool(pool: SavedAgent['pool']): SavedAgent['pool'] {
  return pool?.map(
    ({
      configDir: _configDir,
      approval: _approval,
      mcpRegistryDisabled: _registry,
      ...entry
    }) => entry,
  );
}

/** Account switches without the account folders, so each says what one CLI runs without, whatever its account. */
function sharedByAccount(
  accounts: SavedAgent['mcpByAccount'],
): SavedAgent['mcpByAccount'] {
  const byAgent = new Map<AgentKind, McpAccountSwitches>();
  for (const { agent, mcpDisabled, mcpAllowed } of accounts ?? []) {
    const held = byAgent.get(agent);
    const allowed = held?.mcpAllowed;
    byAgent.set(agent, {
      agent,
      mcpDisabled: [
        ...new Set([...(held?.mcpDisabled ?? []), ...(mcpDisabled ?? [])]),
      ],
      mcpAllowed:
        allowed === undefined || mcpAllowed === undefined
          ? (allowed ?? mcpAllowed)
          : allowed.filter((name) => mcpAllowed.includes(name)),
    });
  }
  return accounts === undefined
    ? undefined
    : [...byAgent.values()].filter(
        ({ mcpDisabled, mcpAllowed }) =>
          mcpDisabled!.length > 0 || mcpAllowed !== undefined,
      );
}

/** An agent without what is this Mac's: accounts, addresses, pictures, Geniro's servers, and its mode. */
export function sharedAgent(agent: SavedAgent): ExchangedOwnAgent {
  const {
    approval: _approval,
    configDir: _configDir,
    commitEmail: _commitEmail,
    mcpRegistryDisabled: _registry,
    mcpByAccount,
    pool,
    ...rest
  } = agent;
  return pictureless({
    ...rest,
    ...(mcpByAccount === undefined
      ? {}
      : { mcpByAccount: sharedByAccount(mcpByAccount) }),
    ...(pool === undefined ? {} : { pool: sharedPool(pool) }),
  });
}

function sharedMemberChange<T extends TeamOverlayMember>(change: T): T {
  const {
    mcpRegistryDisabled: _registry,
    mcpByAccount,
    settings,
    pool,
    ...rest
  } = change;
  const {
    approval: _approval,
    configDir: _configDir,
    ...kept
  } = settings ?? {};
  return compactMemberChange({
    ...rest,
    settings: kept,
    mcpByAccount: sharedByAccount(mcpByAccount),
    ...(pool === undefined ? {} : { pool: sharedPool(pool) }),
  }) as T;
}

export function sharedAgentChanges(
  changes: SavedAgentChanges,
): SavedAgentChanges {
  const {
    commitEmail: _commitEmail,
    callable: _callable,
    location: _location,
    ...rest
  } = changes;
  return compactChanges(pictureless(sharedMemberChange(rest)));
}

function sharedTeamChanges(changes: TeamChanges): TeamChanges {
  return compactTeamChanges({
    ...changes,
    allMembers: Object.fromEntries(
      Object.entries(changes.allMembers ?? {}).map(([agent, values]) => {
        const {
          approval: _approval,
          configDir: _configDir,
          ...kept
        } = values ?? {};
        return [agent, kept];
      }),
    ),
    members: Object.fromEntries(
      Object.entries(changes.members ?? {}).map(([id, change]) => [
        id,
        sharedMemberChange(change),
      ]),
    ),
  });
}

const BLOCK_SCOPE_RE = /^(?:project|team):[^:]+:/;

/** Each block's id without the project or team it was written for, which a team made independent keeps in it. */
function plainBlockIds(
  blocks: OwnTeamDefinition['instructionBlocks'],
): Map<string, string> {
  const ids = new Map<string, string>();
  const taken = new Set(
    (blocks ?? []).map(({ id }) => id).filter((id) => !BLOCK_SCOPE_RE.test(id)),
  );
  for (const { id } of blocks ?? []) {
    const plain = id.replace(BLOCK_SCOPE_RE, '');
    let next = plain;
    for (let at = 2; plain !== id && taken.has(next); at += 1) {
      next = `${plain}-${at}`;
    }
    taken.add(next);
    ids.set(id, next);
  }
  return ids;
}

export function sharedOwnTeam(definition: OwnTeamDefinition): ExchangedOwnTeam {
  const { project: _project, insteadOf: _insteadOf, ...rest } = definition;
  const blockIds = plainBlockIds(definition.instructionBlocks);
  return {
    ...rest,
    ...(definition.instructionBlocks === undefined
      ? {}
      : {
          instructionBlocks: definition.instructionBlocks.map((block) => ({
            ...block,
            id: blockIds.get(block.id)!,
          })),
        }),
    members: definition.members.map(({ changes, ...ref }) => {
      const kept = changes === undefined ? {} : sharedMemberChange(changes);
      return Object.keys(kept).length === 0 ? ref : { ...ref, changes: kept };
    }),
  };
}

export function sharedBasedTeam(
  definition: BasedTeamDefinition,
  base: OwnTeamDefinition,
): ExchangedBasedTeam {
  const blockIds = plainBlockIds(base.instructionBlocks);
  const plain = (id: string): string => blockIds.get(id) ?? id;
  const { blockTexts, blocksOff, ...changes } = definition.changes;
  return {
    name: definition.name,
    basedOn: definition.basedOn,
    changes: sharedTeamChanges({
      ...changes,
      ...(blockTexts === undefined
        ? {}
        : {
            blockTexts: Object.fromEntries(
              Object.entries(blockTexts).map(([id, text]) => [plain(id), text]),
            ),
          }),
      ...(blocksOff === undefined ? {} : { blocksOff: blocksOff.map(plain) }),
    }),
  };
}

export function exchangedAgent(
  id: string,
  definition: AgentDefinition,
): ExchangedAgent {
  return 'basedOn' in definition
    ? {
        id,
        name: definition.name,
        basedOn: definition.basedOn,
        changes: sharedAgentChanges(definition.changes),
      }
    : { id, ...sharedAgent(agentPartOf(definition)) };
}

export function exchangeText(file: ExchangeFile): string {
  const main =
    file.team ?? (file.agentId === null ? {} : file.agents.get(file.agentId)!);
  const agents = [...file.agents]
    .filter(([id]) => file.kind === 'team' || id !== file.agentId)
    .map(([, agent]) => agent);
  return serializeYaml({
    ...main,
    ...(agents.length === 0 ? {} : { agents }),
    ...(file.baseTeam === null ? {} : { teams: [file.baseTeam] }),
    ...(file.documents.length === 0 ? {} : { documents: file.documents }),
  });
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function slugOf(name: string, fallback: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || fallback
  );
}

function agentFrom(
  value: unknown,
  fallbackId: string,
): [string, ExchangedAgent] {
  const raw = record(value);
  const agent: ExchangedAgent =
    'basedOn' in raw
      ? {
          ...parsed(ExchangedBasedAgentSchema, raw, `agent ${fallbackId}`),
        }
      : parsed(ExchangedOwnAgentSchema, raw, `agent ${fallbackId}`);
  const shared: ExchangedAgent =
    'basedOn' in agent
      ? { ...agent, changes: sharedAgentChanges(agent.changes) }
      : {
          ...sharedAgent({ ...agent, approval: 'ask' }),
          ...(agent.id === undefined ? {} : { id: agent.id }),
        };
  return [agent.id ?? slugOf(agent.name, fallbackId), shared];
}

/** A team with its members whole inside it, as older files hold one: each member becomes an agent. */
function fromWhole(team: Team): ExchangeFile {
  const agents = new Map<string, ExchangedAgent>();
  const members: ExchangedOwnTeam['members'] = [];
  for (const { id, ...agent } of team.members) {
    let key = slugOf(agent.name, 'agent');
    for (let at = 2; agents.has(key); at += 1) {
      key = `${slugOf(agent.name, 'agent')}-${at}`;
    }
    agents.set(
      key,
      parsed(
        ExchangedOwnAgentSchema,
        { id: key, ...sharedAgent(agent) },
        agent.name,
      ),
    );
    members.push({ id, uses: key });
  }
  const { members: _members, triggers: _triggers, ...shell } = team;
  return {
    kind: 'team',
    agents,
    agentId: null,
    team: {
      ...shell,
      lead: triggerMemberId(team) ?? members[0]?.id ?? '',
      members,
    },
    baseTeam: null,
    documents: [],
  };
}

export function parseExchangeFile(source: string): ExchangeFile {
  const doc = parseDocument(source);
  if (doc.errors.length > 0) {
    return unreadable(`it is not valid YAML: ${doc.errors[0]!.message}`);
  }
  const value = record(doc.toJS());
  const agents = new Map(
    (Array.isArray(value.agents) ? value.agents : []).map((entry, at) =>
      agentFrom(entry, `agent-${at + 1}`),
    ),
  );
  const documents = parsed(
    z.array(ExchangedDocumentSchema),
    value.documents ?? [],
    'the documents',
  );
  const teams = (Array.isArray(value.teams) ? value.teams : []).map((team) =>
    sharedOwnTeamOf(team, 'the base team'),
  );
  if ('basedOn' in value) {
    const baseTeam = teams.find(({ id }) => id === value.basedOn);
    if (baseTeam !== undefined) {
      const team = parsed(ExchangedBasedTeamSchema, value, 'the team');
      return {
        kind: 'team',
        agents,
        agentId: null,
        team: { ...team, changes: sharedTeamChanges(team.changes) },
        baseTeam: { ...baseTeam, id: baseTeam.id! },
        documents,
      };
    }
    if (!agents.has(String(value.basedOn))) {
      return unreadable(
        `it is based on '${String(value.basedOn)}', which the file does not hold: export it from Geniro again`,
      );
    }
  }
  if ('agent' in value || 'basedOn' in value) {
    const [id, agent] = agentFrom(value, 'agent');
    agents.set(id, agent);
    return {
      kind: 'agent',
      agents,
      agentId: id,
      team: null,
      baseTeam: null,
      documents: [],
    };
  }
  const read = readTeamDefinition(value);
  if (read.kind === 'inline') {
    return fromWhole(read.team);
  }
  return {
    kind: 'team',
    agents,
    agentId: null,
    team: sharedOwnTeamOf(value, 'the team'),
    baseTeam: null,
    documents,
  };
}

function sharedOwnTeamOf(value: unknown, what: string): ExchangedOwnTeam {
  const read = readTeamDefinition(value);
  if (read.kind !== 'own') {
    return unreadable(`${what} does not name its agents`);
  }
  const { id } = record(value);
  return {
    ...parsed(ExchangedOwnTeamSchema, sharedOwnTeam(read.definition), what),
    ...(typeof id === 'string' ? { id } : {}),
  };
}

export interface ImportPlan {
  items: LibraryImportItem[];
  entries: NewLibraryEntries;
  /** What the file was exported for, under its id here. */
  main: { id: string; name: string };
  /** The team its documents land in. */
  documentsTeam: { slug: string; name: string } | null;
  notApplied: string[];
}

function numbered(name: string, taken: ReadonlySet<string>): string {
  for (let at = 2; ; at += 1) {
    const next = `${name} ${at}`;
    if (!taken.has(next.toLowerCase())) {
      return next;
    }
  }
}

function freeId(wanted: string, taken: Set<string>): string {
  for (let at = 1; ; at += 1) {
    const id = at === 1 ? wanted : `${wanted}-${at}`;
    if (!taken.has(id.toLowerCase()) && !isReservedTeamSlug(id)) {
      taken.add(id.toLowerCase());
      return id;
    }
  }
}

/**
 * What a new agent based on `base` differs in, asking before every step in
 * each slot of its pool and called by no other agent, whatever the base is set to.
 */
function startsAsking(
  base: OwnAgentDefinition,
  name: string,
  sent: SavedAgentChanges,
): SavedAgentChanges {
  const { agent } = basedAgent(agentPartOf(base), name, sent);
  const freed = agent.pool?.some(
    ({ approval }) => approval !== undefined && approval !== 'ask',
  );
  return {
    ...sent,
    ...(agent.approval === 'ask'
      ? {}
      : { settings: { ...sent.settings, approval: 'ask' as const } }),
    ...(freed
      ? { pool: agent.pool!.map((slot) => ({ ...slot, approval: 'ask' })) }
      : {}),
    ...(base.callable === true ? { callable: false } : {}),
    ...(base.location === undefined ? {} : { location: null }),
  };
}

function lowered(values: Iterable<string>): Set<string> {
  return new Set([...values].map((value) => value.toLowerCase()));
}

interface LocalAgent {
  id: string;
  definition: AgentDefinition;
}

/**
 * What an import writes into the library as it stands. Nothing of the user's
 * is overwritten: an entry of the same name is used when it is identical, or
 * on the user's word (`use`), and else the file's own is added under a new name.
 */
export function planImport(
  file: ExchangeFile,
  files: TeamFiles,
  use: ReadonlySet<string>,
): ImportPlan {
  const items: LibraryImportItem[] = [];
  const entries: NewLibraryEntries = { agents: [], teams: [] };
  const local: LocalAgent[] = [...files.agents.agents.values()];
  const agentNames = lowered(local.map(({ definition }) => definition.name));
  const agentIds = lowered([
    SINGLE_AGENT_NODE,
    ...files.agents.agents.keys(),
    ...files.agents.unreadable.map(({ id }) => id),
  ]);
  /** Agent ids of the file to ids here. */
  const here = new Map<string, string>();
  const bases = new Set(
    [...file.agents.values()].flatMap((agent) =>
      'basedOn' in agent ? [agent.basedOn] : [],
    ),
  );

  const baseHere = (id: string): OwnAgentDefinition => {
    const definition =
      files.agents.agents.get(id)?.definition ??
      entries.agents.find((entry) => entry.id === id)!.definition;
    return isBasedAgent(definition)
      ? unreadable(`${definition.name} is itself based on another agent`)
      : definition;
  };

  const definitionOf = (
    agent: ExchangedAgent,
    name: string,
  ): AgentDefinition => {
    if ('basedOn' in agent) {
      const base = here.get(agent.basedOn);
      if (base === undefined) {
        return unreadable(
          `${agent.name} is based on '${agent.basedOn}', which the file does not hold`,
        );
      }
      return {
        name,
        basedOn: base,
        changes: startsAsking(baseHere(base), name, agent.changes),
      };
    }
    const { id: _id, ...own } = agent;
    return { ...own, name, approval: 'ask' };
  };

  const isSame = (mine: LocalAgent, agent: ExchangedAgent): boolean => {
    const { id: _mine, ...held } = exchangedAgent(mine.id, mine.definition);
    const { id: _theirs, ...sent } = agent;
    return sameJson(
      held,
      'basedOn' in sent
        ? { ...sent, basedOn: here.get(sent.basedOn) ?? sent.basedOn }
        : sent,
    );
  };

  const placeAgent = (fileId: string, agent: ExchangedAgent): void => {
    const key = `agent:${fileId}`;
    const named = local.filter(
      ({ definition }) =>
        definition.name.toLowerCase() === agent.name.toLowerCase(),
    );
    const refusalOf = ({ definition }: LocalAgent): string | null =>
      (definition.project ?? null) !== null
        ? `Your ${definition.name} lives in one project`
        : bases.has(fileId) && 'basedOn' in definition
          ? `Your ${definition.name} is itself based on another agent`
          : null;
    const item = {
      key,
      kind: 'agent' as const,
      main: file.agentId === fileId,
      name: agent.name,
      text: serializeYaml(agent),
    };
    const same = named.find(
      (mine) => refusalOf(mine) === null && isSame(mine, agent),
    );
    if (same !== undefined) {
      here.set(fileId, same.id);
      items.push({ ...item, state: 'same', as: agent.name, mine: null });
      return;
    }
    const mine =
      named.find((entry) => refusalOf(entry) === null) ?? named[0] ?? null;
    const refusal = mine === null ? null : refusalOf(mine);
    const offered =
      mine === null
        ? null
        : { id: mine.id, name: mine.definition.name, refusal };
    if (mine !== null && refusal === null && use.has(key)) {
      here.set(fileId, mine.id);
      items.push({
        ...item,
        state: 'mine',
        as: mine.definition.name,
        mine: offered,
      });
      return;
    }
    const name = agentNames.has(agent.name.toLowerCase())
      ? numbered(agent.name, agentNames)
      : agent.name;
    agentNames.add(name.toLowerCase());
    const id = freeId(slugOf(name, 'agent'), agentIds);
    entries.agents.push({ id, definition: definitionOf(agent, name) });
    here.set(fileId, id);
    items.push({
      ...item,
      state: name === agent.name ? 'new' : 'renamed',
      as: name,
      mine: offered,
    });
  };

  const isBased = (agent: ExchangedAgent): agent is ExchangedBasedAgent =>
    'basedOn' in agent;
  for (const wanted of [false, true]) {
    for (const [id, agent] of file.agents) {
      if (isBased(agent) === wanted) {
        placeAgent(id, agent);
      }
    }
  }
  const agentHere = (id: string): string =>
    here.get(id) ??
    unreadable(`it names the agent '${id}', which the file does not hold`);

  if (file.team === null) {
    const id = agentHere(file.agentId!);
    return {
      items,
      entries,
      main: {
        id,
        name: items.find(({ main }) => main)!.as,
      },
      documentsTeam: null,
      notApplied: [],
    };
  }

  const localTeams = [...files.teams].flatMap(([slug, { document }]) =>
    document.kind === 'inline'
      ? []
      : [{ slug, definition: document.definition }],
  );
  const teamNames = lowered(
    localTeams.map(({ definition }) => definition.name),
  );
  const teamSlugs = lowered([
    ...files.teams.keys(),
    ...files.unreadable.keys(),
  ]);
  const teamEntries = localTeams.map(({ slug, definition }) => ({
    id: slug,
    name: definition.name,
    projectId: definition.project ?? null,
    basedOn: 'basedOn' in definition ? definition.basedOn : null,
    insteadOf:
      'insteadOf' in definition ? (definition.insteadOf ?? null) : null,
  }));
  const nameHere = (name: string): string => {
    const next = teamNames.has(name.toLowerCase())
      ? numbered(name, teamNames)
      : name;
    teamNames.add(next.toLowerCase());
    return next;
  };
  const ownHere = (team: ExchangedOwnTeam, name: string): OwnTeamDefinition => {
    const { id: _id, ...definition } = team;
    return {
      ...definition,
      name,
      members: definition.members.map((ref) => ({
        ...ref,
        uses: agentHere(ref.uses),
      })),
    };
  };

  let base: { slug: string; name: string; members: Set<string> } | null = null;
  if (file.baseTeam !== null) {
    const sent = file.baseTeam;
    const key = `team:${sent.id}`;
    const wanted = ownHere(sent, sent.name);
    const mine =
      localTeams.find(
        ({ definition }) =>
          definition.name.toLowerCase() === sent.name.toLowerCase(),
      ) ?? null;
    const refusal =
      mine === null
        ? null
        : (baseRefusal(teamEntries, {
            id: null,
            basedOn: mine.slug,
            projectId: null,
          })?.message ?? null);
    const same =
      mine !== null &&
      refusal === null &&
      !('basedOn' in mine.definition) &&
      sameJson(sharedOwnTeam(mine.definition), wanted);
    const item = {
      key,
      kind: 'team' as const,
      main: false,
      name: sent.name,
      text: serializeYaml(sent),
      mine:
        mine === null || same
          ? null
          : { id: mine.slug, name: mine.definition.name, refusal },
    };
    if (
      mine !== null &&
      !('basedOn' in mine.definition) &&
      (same || (refusal === null && use.has(key)))
    ) {
      base = {
        slug: mine.slug,
        name: mine.definition.name,
        members: new Set(mine.definition.members.map(({ id }) => id)),
      };
      items.push({
        ...item,
        state: same ? 'same' : 'mine',
        as: mine.definition.name,
      });
    } else {
      const name = nameHere(sent.name);
      const slug = freeId(slugOf(name, 'team'), teamSlugs);
      entries.teams.push({
        slug,
        document: { kind: 'own', definition: ownHere(sent, name) },
      });
      base = {
        slug,
        name,
        members: new Set(sent.members.map(({ id }) => id)),
      };
      items.push({
        ...item,
        state: name === sent.name ? 'new' : 'renamed',
        as: name,
      });
    }
  }

  const { team } = file;
  const name = nameHere(team.name);
  const slug = freeId(slugOf(name, 'team'), teamSlugs);
  const notApplied: string[] = [];
  if ('basedOn' in team) {
    if (base === null) {
      return unreadable('the file does not hold the team it is based on');
    }
    const added = new Set((team.changes.add ?? []).map(({ id }) => id));
    for (const id of Object.keys(team.changes.members ?? {})) {
      if (!base.members.has(id) && !added.has(id)) {
        notApplied.push(id);
      }
    }
    entries.teams.push({
      slug,
      document: {
        kind: 'based',
        definition: {
          name,
          basedOn: base.slug,
          changes: {
            ...team.changes,
            ...(team.changes.add === undefined
              ? {}
              : {
                  add: team.changes.add.map((ref) => ({
                    ...ref,
                    uses: agentHere(ref.uses),
                  })),
                }),
          },
        },
      },
    });
  } else {
    entries.teams.push({
      slug,
      document: { kind: 'own', definition: ownHere(team, name) },
    });
  }
  items.unshift({
    key: 'team',
    kind: 'team',
    main: true,
    name: team.name,
    state: name === team.name ? 'new' : 'renamed',
    as: name,
    mine: null,
    text: serializeYaml(team),
  });
  return {
    items,
    entries,
    main: { id: slug, name },
    documentsTeam: base === null ? { slug, name } : base,
    notApplied,
  };
}
