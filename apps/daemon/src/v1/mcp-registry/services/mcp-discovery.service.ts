import { createHash } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, resolve } from 'node:path';

import { Injectable } from '@nestjs/common';

import type {
  AgentMcpServerSource,
  AgentMcpServerSources,
  AgentMcpUnreadableFile,
} from '../../agents/adapters/adapter.types';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentMcpService } from '../../agents/services/agent-mcp.service';
import { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { AgentKind } from '../../runs/runs.types';
import type {
  CliProfileDirs,
  McpDiscoveredList,
  McpDiscoveredServer,
  McpDiscoveredSource,
  McpMovedFrom,
} from '../mcp-registry.types';
import {
  blockedReasonOf,
  catalogOnlyReasonOf,
  type CliMcpDefinition,
  cliSignInOf,
  discoveredKeyOf,
  displayTargetOf,
  keyInDefinitionOf,
  literalSecretsOf,
  readCliMcpDefinition,
  registryNameOf,
} from '../utils/mcp-cli-definition';
import { mcpServerId, McpServerStoreService } from './mcp-server-store.service';

/** One server found in the CLIs' configs, with its definition for a move. */
export interface McpCandidate extends McpDiscoveredServer {
  definition: CliMcpDefinition;
  /** Each source's own definition, for Copy key to read its values. */
  definitions: { source: McpDiscoveredSource; definition: CliMcpDefinition }[];
  moved: boolean;
  /** The name of the registry server `inGeniro` names. */
  inGeniroName: string | null;
}

/** Which profile's servers to list: those it has that are not moved yet. */
export interface McpProfileFilter {
  agentKind: AgentKind;
  dir: string | null;
}

/**
 * The MCP servers the user's CLIs define — each CLI and profile, at user scope
 * and for every Geniro project's folder — merged by URL or command line. Reads
 * only, through each adapter's own reader; a CLI's config is never written.
 */
@Injectable()
export class McpDiscoveryService {
  constructor(
    private readonly adapters: AgentAdapterRegistry,
    private readonly projects: ProjectDao,
    private readonly store: McpServerStoreService,
    private readonly settings: AppSettingsSnapshotService,
    private readonly agentMcp: AgentMcpService,
  ) {}

  async list(
    profiles: CliProfileDirs,
    only: McpProfileFilter | null = null,
  ): Promise<McpDiscoveredList> {
    const { candidates, unreadable } = await this.candidates(
      only === null || only.dir === null
        ? profiles
        : [...profiles, { agentKind: only.agentKind, dir: only.dir }],
      only,
    );
    return {
      servers: candidates
        .filter(
          (candidate) =>
            !candidate.moved &&
            (only === null ||
              candidate.sources.some(
                (source) =>
                  !source.moved &&
                  source.cli === only.agentKind &&
                  source.profile === only.dir,
              )),
        )
        .map(
          ({
            definition: _d,
            definitions: _ds,
            moved: _m,
            inGeniroName: _n,
            ...server
          }) => server,
        ),
      unreadable,
    };
  }

  /**
   * Every candidate, the ones already moved included (marked), read from each
   * CLI's default profile and every one of `profiles` that names it.
   */
  async candidates(
    profiles: CliProfileDirs,
    only: McpProfileFilter | null = null,
  ): Promise<{
    candidates: McpCandidate[];
    unreadable: McpDiscoveredList['unreadable'];
  }> {
    const projects = await this.projects.listAll();
    const folders = projects.map((project) => project.folder);
    const named = new Map(
      (this.settings.read()?.settings.configProfiles ?? []).map((profile) => [
        `${profile.agent}\n${profile.dir}`,
        profile.name,
      ]),
    );
    const unreadable: McpDiscoveredList['unreadable'] = [];
    const found: {
      source: McpDiscoveredSource;
      definition: CliMcpDefinition;
      needsSignIn: boolean;
    }[] = [];
    const profilesRead = new Map<
      AgentKind,
      { dir: string | null; name: string | null }[]
    >();
    await Promise.all(
      [...this.adapters.all()].map(async ([kind, adapter]) => {
        const dirs = [
          ...new Set(
            profiles
              .filter((profile) => profile.agentKind === kind)
              .map((profile) => profile.dir),
          ),
        ];
        const reads = [
          { dir: null as string | null, name: null as string | null },
          ...dirs.map((dir) => ({
            dir,
            name: named.get(`${kind}\n${dir}`) ?? null,
          })),
        ];
        profilesRead.set(kind, reads);
        let reason: string | null = null;
        for (const profile of reads) {
          const read = await adapter
            .readMcpServerSources({ configDir: profile.dir, folders })
            .catch((error: unknown): AgentMcpServerSources => ({
              sources: [],
              unavailableReason: String(error),
              unreadable: [],
            }));
          reason ??= read.unavailableReason;
          for (const file of read.unreadable) {
            const line = unreadableFileReason(kind, file);
            if (
              !unreadable.some(
                (entry) =>
                  entry.cli === kind &&
                  (entry.file ?? entry.reason) === (file.file ?? line),
              )
            ) {
              unreadable.push({ cli: kind, file: file.file, reason: line });
            }
          }
          for (const source of read.sources) {
            const definition = readCliMcpDefinition(source.definition);
            if (definition !== null) {
              found.push({
                source: sourceOf(kind, profile, source),
                definition: await commandOnThisMac(definition, source),
                needsSignIn: source.needsSignIn === true,
              });
            }
          }
        }
        if (reason !== null && !found.some((f) => f.source.cli === kind)) {
          unreadable.push({ cli: kind, file: null, reason });
        }
      }),
    );

    const { moved, servers: registered } = await this.registered();
    if (
      found.some((entry) => catalogOnlyReasonOf(entry.definition) !== null) ||
      registered.some((server) => server.heldBy !== null)
    ) {
      found.push(...(await this.catalogConnectors(profilesRead, unreadable)));
    }

    const byFolder = new Map<string, (typeof projects)[number]>();
    for (const project of projects) {
      byFolder.set(project.folder, project);
    }
    const groups = new Map<string, typeof found>();
    for (const entry of dedupeSources(found)) {
      const key = discoveredKeyOf(entry.definition);
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    for (const [key, entries] of groups) {
      if (entries.every((entry) => entry.source.scope === 'connector')) {
        groups.delete(key);
      }
    }
    for (const [key, entries] of [...groups]) {
      if (entries.some((entry) => entry.source.folder === null)) {
        continue;
      }
      const folders = new Set(entries.map((entry) => entry.source.folder!));
      if (folders.size < 2) {
        continue;
      }
      groups.delete(key);
      for (const folder of folders) {
        groups.set(
          `${key}-${createHash('sha256').update(folder).digest('hex').slice(0, 8)}`,
          entries.filter((entry) => entry.source.folder === folder),
        );
      }
    }
    const candidates: McpCandidate[] = [];
    for (const [key, entries] of groups) {
      const first = entries[0]!;
      for (const entry of entries) {
        entry.source.moved = moved.has(
          movedCopyKey(entry.source, discoveredKeyOf(entry.definition)),
        );
      }
      const sources = entries.map((entry) => entry.source);
      const folderOnly = sources.every((source) => source.folder !== null);
      const folder = folderOnly ? first.source.folder : null;
      const project =
        folder === null
          ? null
          : (byFolder.get(folder) ??
            byFolder.get(await realpath(folder).catch(() => folder)) ??
            null);
      const name = registryNameOf(first.source.name);
      const projectId = project?.id ?? null;
      const destination =
        folder === null
          ? 'global'
          : project === null
            ? 'no_project'
            : 'project';
      const secrets = literalSecretsOf(first.definition);
      const signIn = cliSignInOf(
        first.definition,
        entries.some((entry) => entry.needsSignIn),
      );
      const identity = discoveredKeyOf(first.definition);
      const same =
        destination === 'no_project'
          ? undefined
          : registered.find(
              (server) =>
                server.projectId === projectId && server.identity === identity,
            );
      const keeper =
        catalogOnlyReasonOf(first.definition) === null
          ? undefined
          : entries.find(
              (entry) =>
                this.adapters.for(entry.source.cli).getConfig().mcp
                  .catalogClient,
            );
      const heldBy =
        keeper === undefined
          ? (registered.find(
              (server) =>
                server.identity === identity && server.heldBy !== null,
            )?.heldBy ?? null)
          : keyInDefinitionOf(keeper.definition)
            ? null
            : keeper.source.cli;
      tickSources(
        sources,
        signIn === 'none',
        same !== undefined || sources.some((source) => source.moved),
        only,
      );
      if (heldBy !== null) {
        for (const source of sources) {
          source.ticked = !source.moved && source.cli === heldBy;
        }
      }
      candidates.push({
        key,
        name,
        kind: first.definition.kind,
        target: displayTargetOf(first.definition),
        signIn,
        secretCount:
          Object.keys(secrets.env).length + Object.keys(secrets.headers).length,
        sources,
        destination,
        folder,
        projectId,
        projectName: project?.name ?? null,
        blocked: heldBy === null ? this.blockedReason(first.definition) : null,
        heldBy,
        keyInDefinition: keyInDefinitionOf(first.definition),
        nameTaken:
          destination !== 'no_project' &&
          same === undefined &&
          !sources.some((source) => source.moved) &&
          registered.some(
            (server) => server.projectId === projectId && server.name === name,
          ),
        inGeniro: same === undefined ? null : mcpServerId(projectId, same.name),
        inGeniroName: same?.name ?? null,
        heldIn: registered
          .filter((server) => server.identity === identity)
          .map((server) => mcpServerId(server.projectId, server.name)),
        renamedFrom: null,
        definition: first.definition,
        definitions: entries,
        moved: sources
          .filter((source) => heldBy === null || source.cli === heldBy)
          .every((source) => source.moved),
      });
    }
    candidates.sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        Number(hasDefaultProfile(b)) - Number(hasDefaultProfile(a)),
    );
    renameClashes(candidates, registered);
    return { candidates, unreadable };
  }

  /**
   * The URL-or-command identity of each server one CLI profile defines now,
   * by {@link movedKey}; a profile that cannot be read defines none.
   */
  async copyIdentities(
    agent: AgentKind,
    configDir: string | null,
    folders: readonly string[],
  ): Promise<Map<string, { identity: string; name: string }>> {
    const read = await Promise.resolve()
      .then(() =>
        this.adapters
          .for(agent)
          .readMcpServerSources({ configDir, folders: [...folders] }),
      )
      .catch(() => null);
    const identities = new Map<string, { identity: string; name: string }>();
    for (const source of read?.sources ?? []) {
      const parsed = readCliMcpDefinition(source.definition);
      if (parsed !== null) {
        const definition = await commandOnThisMac(parsed, source);
        identities.set(
          movedKey(sourceOf(agent, { dir: configDir, name: null }, source)),
          { identity: discoveredKeyOf(definition), name: source.name },
        );
      }
    }
    return identities;
  }

  /**
   * The account connectors of each catalog client's profiles that sit on a
   * catalog-only host: that CLI's own copy of a server the host admits it for.
   * A profile whose connectors cannot be listed is named in `unreadable`.
   */
  private async catalogConnectors(
    profilesRead: ReadonlyMap<
      AgentKind,
      readonly { dir: string | null; name: string | null }[]
    >,
    unreadable: McpDiscoveredList['unreadable'],
  ): Promise<
    {
      source: McpDiscoveredSource;
      definition: CliMcpDefinition;
      needsSignIn: boolean;
    }[]
  > {
    const found: {
      source: McpDiscoveredSource;
      definition: CliMcpDefinition;
      needsSignIn: boolean;
    }[] = [];
    for (const [kind, reads] of profilesRead) {
      const mcp = this.adapters.for(kind).getConfig().mcp;
      if (!mcp.catalogClient || mcp.accountConnectorPrefix === null) {
        continue;
      }
      for (const profile of reads) {
        const connectors = await this.agentMcp
          .accountConnectorsOf(kind, profile.dir)
          .catch(() => null);
        if (connectors === null) {
          unreadable.push({
            cli: kind,
            file: null,
            reason: `${kind}: its account connectors could not be listed${profile.name === null ? '' : ` in profile ${profile.name}`}, so a copy kept there is not offered.`,
          });
          continue;
        }
        for (const connector of connectors) {
          const definition = readCliMcpDefinition({
            type: connector.transport === 'sse' ? 'sse' : 'http',
            url: connector.target,
          });
          if (definition === null || catalogOnlyReasonOf(definition) === null) {
            continue;
          }
          found.push({
            source: sourceOf(kind, profile, {
              scope: 'connector',
              folder: null,
              name: connector.name,
              file: null,
            }),
            definition,
            needsSignIn: connector.status === 'needs_auth',
          });
        }
      }
    }
    return found;
  }

  /** Why a server cannot move; for a catalog-only host, also how to have it listed through a CLI the host admits. */
  private blockedReason(definition: CliMcpDefinition): string | null {
    const reason = blockedReasonOf(definition);
    if (
      reason === null ||
      catalogOnlyReasonOf(definition) !== reason ||
      keyInDefinitionOf(definition)
    ) {
      return reason;
    }
    const clients = [...this.adapters.all()]
      .map(([, adapter]) => adapter.getConfig())
      .filter((config) => config.mcp.catalogClient)
      .map((config) => config.identity.displayName);
    if (clients.length === 0) {
      return reason;
    }
    const names = clients.join(' or ');
    return `${reason} Connect it in ${names} and it can be added here, kept in ${names}.`;
  }

  /**
   * Every CLI source a registry file says it was moved from, with the URL or
   * command it was moved at, and each registry server's list, name and
   * URL-or-command identity.
   */
  private async registered(): Promise<{
    moved: Set<string>;
    servers: {
      projectId: string | null;
      name: string;
      identity: string;
      heldBy: AgentKind | null;
    }[];
  }> {
    const projects = await this.projects.listAll();
    const scopes = [null, ...projects.map((project) => project.id)];
    const lists = await Promise.all(
      scopes.map((projectId) => this.store.files(projectId).list()),
    );
    const moved = new Set<string>();
    const servers: {
      projectId: string | null;
      name: string;
      identity: string;
      heldBy: AgentKind | null;
    }[] = [];
    lists.forEach((list, index) => {
      for (const stored of list) {
        for (const from of stored.value?.movedFrom ?? []) {
          moved.add(
            movedCopyKey(from, from.match ?? discoveredKeyOf(stored.value!)),
          );
        }
        servers.push({
          projectId: scopes[index] ?? null,
          name: stored.key,
          identity: stored.value === null ? '' : discoveredKeyOf(stored.value),
          heldBy: stored.value?.heldBy ?? null,
        });
      }
    });
    return { moved, servers };
  }
}

/**
 * The sources a move takes by default: all of a server with no sign-in; for
 * one signed in or keyed, only each CLI's first profile not yet moved (the
 * default profile first) — another profile may hold another account, so its
 * CLI copy stays until the user ticks it. Once Geniro holds such a server,
 * its own sign-in already stands in for one profile, so none is ticked.
 * With `only`, the sources of that one profile are the only ones ticked.
 */
function tickSources(
  sources: McpDiscoveredSource[],
  every: boolean,
  inGeniro: boolean,
  only: McpProfileFilter | null,
): void {
  if (!every && inGeniro) {
    for (const source of sources) {
      source.ticked = false;
    }
    return;
  }
  const open = (source: McpDiscoveredSource): boolean =>
    !source.moved &&
    (only === null ||
      (source.cli === only.agentKind && source.profile === only.dir));
  const firstProfile = new Map<AgentKind, string | null>();
  for (const source of [...sources].sort(
    (a, b) => Number(a.profile !== null) - Number(b.profile !== null),
  )) {
    if (open(source) && !firstProfile.has(source.cli)) {
      firstProfile.set(source.cli, source.profile);
    }
  }
  for (const source of sources) {
    source.ticked =
      open(source) &&
      (every || firstProfile.get(source.cli) === source.profile);
  }
}

/** A command path is found from its config file's folder and cwd: one that is a file is carried as `resolvedCommand`, one that is not is marked missing; a home or variable path is the CLI's to expand. */
async function commandOnThisMac(
  definition: CliMcpDefinition,
  source: Pick<AgentMcpServerSource, 'file' | 'folder'>,
): Promise<CliMcpDefinition> {
  const command = definition.command;
  if (
    definition.kind !== 'command' ||
    command === undefined ||
    !command.includes('/') ||
    command.startsWith('~') ||
    command.includes('$')
  ) {
    return definition;
  }
  const base = source.file === null ? source.folder : dirname(source.file);
  if (base === null && !isAbsolute(command)) {
    return { ...definition, commandMissing: true };
  }
  const path = resolve(base ?? '/', definition.cwd ?? '.', command);
  return (await isFile(path))
    ? { ...definition, resolvedCommand: path }
    : { ...definition, commandMissing: true };
}

async function isFile(path: string): Promise<boolean> {
  return stat(path).then(
    (entry) => entry.isFile(),
    () => false,
  );
}

function hasDefaultProfile(candidate: McpCandidate): boolean {
  return candidate.sources.some((source) => source.profile === null);
}

/**
 * One name with different definitions in one list: the first keeps it, each
 * other moves under `<name>-<profile>`. A name the list already holds in
 * Geniro is taken as well, so a candidate with another definition under it
 * moves too; one with the same definition stays where it is.
 */
function renameClashes(
  candidates: McpCandidate[],
  registered: readonly { projectId: string | null; name: string }[],
): void {
  const claimed = new Set<string>();
  const held = new Set(
    registered.map((server) =>
      slotOf(server.projectId ?? 'global', server.name),
    ),
  );
  const listOf = (candidate: McpCandidate): string =>
    candidate.destination === 'no_project'
      ? `folder ${candidate.folder ?? ''}`
      : (candidate.projectId ?? 'global');
  for (const candidate of candidates) {
    if (candidate.moved) {
      continue;
    }
    const list = listOf(candidate);
    const own = slotOf(list, candidate.inGeniroName ?? candidate.name);
    if (!candidate.nameTaken && !claimed.has(own)) {
      claimed.add(own);
      continue;
    }
    const source =
      candidate.sources.find((s) => !s.moved) ?? candidate.sources[0];
    const label =
      source?.profileName ??
      (source?.profile ? basename(source.profile) : null) ??
      source?.cli ??
      'other';
    const free = (name: string): boolean => {
      const slot = slotOf(list, name);
      return !claimed.has(slot) && !held.has(slot);
    };
    let renamed = registryNameOf(`${candidate.name}-${label}`);
    for (let n = 2; !free(renamed); n += 1) {
      renamed = registryNameOf(`${candidate.name}-${label}-${n}`);
    }
    claimed.add(slotOf(list, renamed));
    candidate.renamedFrom = candidate.name;
    candidate.name = renamed;
    candidate.nameTaken = false;
    candidate.inGeniro = null;
    candidate.inGeniroName = null;
  }
}

function slotOf(list: string, name: string): string {
  return `${list}\n${name}`;
}

function sourceOf(
  cli: AgentKind,
  profile: { dir: string | null; name: string | null },
  source: Pick<AgentMcpServerSource, 'folder' | 'name' | 'file'> & {
    scope: McpDiscoveredSource['scope'];
  },
): McpDiscoveredSource {
  return {
    cli,
    profile: profile.dir,
    profileName: profile.name,
    scope: source.scope,
    folder: source.folder,
    name: source.name,
    file: source.file,
    moved: false,
    id: movedKey({
      cli,
      profile: profile.dir,
      scope: source.scope,
      folder: source.folder,
      name: source.name,
    }),
    ticked: false,
  };
}

function unreadableFileReason(
  cli: AgentKind,
  { file, reason }: AgentMcpUnreadableFile,
): string {
  return file === null
    ? `${cli}: ${reason}. Its servers there are not listed.`
    : `${cli} could not read ${file}: ${reason}. Its servers there are not listed.`;
}

/** A CLI that ignores its profile for MCP reads answers the same file under each; keep the first. An account connector is each profile's own. */
function dedupeSources<T extends { source: McpDiscoveredSource }>(
  found: readonly T[],
): T[] {
  const seen = new Set<string>();
  return found.filter(({ source }) => {
    const key = JSON.stringify([
      source.cli,
      source.file,
      source.scope,
      source.folder,
      source.name,
      source.scope === 'connector' ? source.profile : null,
    ]);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/** A moved source at one URL or command: the same name defined anew elsewhere is another server. */
function movedCopyKey(
  from: Pick<McpMovedFrom, 'cli' | 'profile' | 'scope' | 'folder' | 'name'>,
  identity: string,
): string {
  return `${movedKey(from)}\n${identity}`;
}

export function movedKey(
  from: Pick<McpMovedFrom, 'cli' | 'profile' | 'scope' | 'folder' | 'name'>,
): string {
  return JSON.stringify([
    from.cli,
    from.profile,
    from.scope,
    from.folder ?? null,
    from.name,
  ]);
}
