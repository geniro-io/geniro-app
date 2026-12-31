import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import { RunDao } from '../../agents/dao/run.dao';
import { ResourceCardService } from '../../agents/services/resource-card.service';
import { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import { RunHomes } from '../../machines/services/run-homes.registry';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import { ProjectsService } from '../../projects/services/projects.service';
import type {
  CliProfileDirs,
  McpAgentPlaceArgs,
  McpAgentReadArgs,
  McpAgentRefusal,
  McpRegistryServer,
} from '../mcp-registry.types';
import {
  foundViewsOf,
  type McpAgentFoundView,
  type McpAgentServerView,
  serverViewOf,
} from '../utils/mcp-agent-view';
import { McpDiscoveryService } from './mcp-discovery.service';
import { McpRegistryService } from './mcp-registry.service';
import {
  listOfMac,
  McpServerStoreService,
  type StoredMcpServer,
} from './mcp-server-store.service';

/** A server an agent's call names, found in its list. */
export interface McpAgentServer {
  projectId: string | null;
  /** The project's name, for a project's own server. */
  projectName: string | null;
  stored: StoredMcpServer;
}

/** What `read_mcp_servers` hands an agent. */
export interface McpAgentList {
  project: string | null;
  servers: McpAgentServerView[];
  found?: {
    servers: McpAgentFoundView[];
    unreadable: { cli: string; reason: string }[];
  };
}

/**
 * The agent's side of Geniro's MCP registry: which list a call means (the
 * global one, the run's own project, or a project it names), the reads
 * `read_mcp_servers` and `check_mcp_server` answer, and the CLI profiles a
 * discovery reads. Every write goes through a card (`mcp-server-cards.ts`)
 * into `McpRegistryService`, the routes' own service.
 */
@Injectable()
export class McpAgentToolsService {
  constructor(
    private readonly registry: McpRegistryService,
    private readonly discovery: McpDiscoveryService,
    private readonly store: McpServerStoreService,
    private readonly projects: ProjectsService,
    private readonly scopes: ProjectScopeService,
    private readonly em: EntityManager,
    private readonly runs: RunDao,
    private readonly settings: AppSettingsSnapshotService,
    private readonly resources: ResourceCardService,
    private readonly homes: RunHomes,
  ) {}

  /** A chat another Geniro of the user's started works with the servers kept there; here they are only read. */
  keptElsewhere(runId: string): McpAgentRefusal | null {
    return this.homes.of(runId) === null
      ? null
      : {
          ok: false,
          code: 'MCP_SERVERS_ON_THE_MAC',
          message:
            "this chat's MCP servers are kept in Geniro on the user's Mac and come here from it: ask the user to change them there, in Settings → MCP servers. A change reaches this chat by itself",
        };
  }

  /** The lists a chat of another Geniro's has here, its project's own first. */
  private listsFromElsewhere(
    runId: string,
    scope?: McpAgentPlaceArgs['scope'],
  ): string[] | null {
    const home = this.homes.of(runId);
    return (
      home && [
        ...(home.projectId === null || scope === 'global'
          ? []
          : [home.projectId]),
        ...(scope === 'project' ? [] : [listOfMac(home.geniroId)]),
      ]
    );
  }

  /** The run's own project, the one its memory and instructions follow; null for none. */
  async runProjectId(runId: string): Promise<string | null> {
    const run = await this.runs.getById(runId, this.em.fork());
    return run === null
      ? null
      : ((await this.scopes.projectOfRun(run))?.id ?? null);
  }

  /** A project's name, or a refusal for one that does not exist. */
  async projectName(
    projectId: string,
  ): Promise<{ ok: true; name: string } | McpAgentRefusal> {
    try {
      return { ok: true, name: (await this.projects.get(projectId)).name };
    } catch (error) {
      if (error instanceof NotFoundException) {
        return {
          ok: false,
          code: 'PROJECT_NOT_FOUND',
          message: `no project has the id ${projectId}`,
        };
      }
      throw error;
    }
  }

  /**
   * The list a write names: the global one, the project the call names, or
   * the run's own project. Refused when it asks for a project and none applies.
   */
  async listFor(
    runId: string,
    place: Pick<McpAgentPlaceArgs, 'scope' | 'project'>,
  ): Promise<
    | { ok: true; projectId: string | null; projectName: string | null }
    | McpAgentRefusal
  > {
    if (place.scope === 'global') {
      return place.project === undefined
        ? { ok: true, projectId: null, projectName: null }
        : {
            ok: false,
            code: 'INVALID_ARGS',
            message:
              'a global server names no project: leave project out, or set scope to project',
          };
    }
    const projectId = place.project ?? (await this.runProjectId(runId));
    if (projectId === null) {
      return {
        ok: false,
        code: 'NO_PROJECT',
        message:
          'this chat belongs to no project: name one with project (its id), or use scope global',
      };
    }
    const named = await this.projectName(projectId);
    return named.ok ? { ok: true, projectId, projectName: named.name } : named;
  }

  /**
   * The server a call names. With no scope, the run's project's own server of
   * that name first (it shadows a global one on that project's turns), then the
   * global one.
   */
  async serverFor(
    runId: string,
    place: McpAgentPlaceArgs,
  ): Promise<{ ok: true; server: McpAgentServer } | McpAgentRefusal> {
    const candidates: {
      projectId: string | null;
      projectName: string | null;
    }[] = [];
    const elsewhere = this.listsFromElsewhere(runId, place.scope);
    if (elsewhere !== null) {
      candidates.push(
        ...elsewhere.map((projectId) => ({ projectId, projectName: null })),
      );
    } else if (place.scope === undefined && place.project === undefined) {
      const own = await this.runProjectId(runId);
      if (own !== null) {
        const named = await this.projectName(own);
        if (named.ok) {
          candidates.push({ projectId: own, projectName: named.name });
        }
      }
      candidates.push({ projectId: null, projectName: null });
    } else {
      const list = await this.listFor(runId, place);
      if (!list.ok) {
        return list;
      }
      candidates.push(list);
    }
    for (const candidate of candidates) {
      const stored = await this.store
        .files(candidate.projectId)
        .get(place.name);
      if (stored !== null) {
        return { ok: true, server: { ...candidate, stored } };
      }
    }
    return {
      ok: false,
      code: 'MCP_SERVER_NOT_FOUND',
      message: `no MCP server named ${place.name} in ${[
        ...new Set(
          candidates.map((c) =>
            c.projectName === null
              ? 'the global list'
              : `project ${c.projectName}`,
          ),
        ),
      ].join(' or ')} — read_mcp_servers lists them`,
    };
  }

  /** The user's CLI profiles a discovery reads beside each CLI's default one. */
  profiles(): CliProfileDirs {
    const seen = new Set<string>();
    const out: CliProfileDirs = [];
    for (const profile of this.settings.read()?.settings.configProfiles ?? []) {
      const key = `${profile.agent}\n${profile.dir}`;
      if (profile.dir.startsWith('/') && !seen.has(key)) {
        seen.add(key);
        out.push({ agentKind: profile.agent, dir: profile.dir });
      }
    }
    return out;
  }

  profileName(dir: string): string {
    return this.resources.profileName(dir);
  }

  /** `read_mcp_servers`: the global list and one project's, and on request the CLIs' servers not moved yet. */
  async read(
    runId: string,
    args: McpAgentReadArgs,
  ): Promise<{ ok: true; list: McpAgentList } | McpAgentRefusal> {
    const elsewhere = this.listsFromElsewhere(runId);
    if (elsewhere !== null) {
      return {
        ok: true,
        list: { project: null, servers: await this.readLists(elsewhere) },
      };
    }
    const projectId = args.project ?? (await this.runProjectId(runId));
    let projectName: string | null = null;
    if (projectId !== null) {
      const named = await this.projectName(projectId);
      if (!named.ok) {
        if (args.project !== undefined) {
          return named;
        }
      } else {
        projectName = named.name;
      }
    }
    const listed = await this.registry.list(
      projectName === null ? null : projectId,
    );
    const off = new Set(listed.projectDisabled);
    const servers = listed.servers.map((server) =>
      this.viewOf(
        server,
        projectName,
        server.scope === 'global' && projectName !== null
          ? off.has(server.name)
          : null,
      ),
    );
    const list: McpAgentList = { project: projectName, servers };
    if (args.includeCli === true) {
      list.found = foundViewsOf(await this.discovery.list(this.profiles()));
    }
    return { ok: true, list };
  }

  /** `check_mcp_server`: connect to one approved server now and say what it answered. */
  async check(
    runId: string,
    place: McpAgentPlaceArgs,
  ): Promise<{ ok: true; server: McpAgentServerView } | McpAgentRefusal> {
    const found = await this.serverFor(runId, place);
    if (!found.ok) {
      return found;
    }
    const { projectId, projectName, stored } = found.server;
    if (stored.state !== 'approved') {
      return {
        ok: false,
        code: 'MCP_SERVER_NOT_APPROVED',
        message: `${place.name} is ${stored.state === 'changed' ? 'changed since the user approved it' : 'not approved'}: nothing of it runs until the user approves it (save_mcp_server, or Review on the Connections page)`,
      };
    }
    const chatFolder =
      this.homes.of(runId) === null
        ? undefined
        : (await this.runs.getById(runId, this.em.fork()))?.cwd;
    const checked = await this.registry.check(projectId, place.name, {
      ...(chatFolder ? { chatFolder } : {}),
    });
    return { ok: true, server: this.viewOf(checked, projectName, null) };
  }

  private async readLists(lists: readonly string[]) {
    const views: McpAgentServerView[] = [];
    for (const list of lists) {
      for (const { key } of await this.store.files(list).list()) {
        if (!views.some(({ name }) => name === key)) {
          views.push(
            this.viewOf(await this.registry.get(list, key), null, null),
          );
        }
      }
    }
    return views;
  }

  private viewOf(
    server: McpRegistryServer,
    projectName: string | null,
    offInProject: boolean | null,
  ): McpAgentServerView {
    return serverViewOf(
      server,
      server.scope === 'project' ? projectName : null,
      offInProject,
      (dir) => this.profileName(dir),
    );
  }
}
