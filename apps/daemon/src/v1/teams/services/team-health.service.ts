import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';

import { Injectable, Optional } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentMcpService } from '../../agents/services/agent-mcp.service';
import { AgentVersionService } from '../../agents/services/agent-version.service';
import { McpGatewayDirectory } from '../../agents/services/mcp-gateway-directory';
import { ModelsService } from '../../agents/services/models.service';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { resolveAgentBinary } from '../../agents/utils/agent-binary';
import { childProcessHandle } from '../../agents/utils/child-handle';
import { effortListed } from '../../agents/utils/effort-listed';
import { isExecutableOnPath } from '../../agents/utils/executable-on-path';
import { OLLAMA_MODEL_PREFIX } from '../../agents/utils/ollama';
import { resolveValidConfigDir } from '../../agents/utils/resolve-config-dir';
import type { AgentKind } from '../../runs/runs.types';
import type {
  HealthProblem,
  MemberHealth,
  Team,
  TeamAgentPoolMember,
  TeamHealth,
  TeamMember,
} from '../teams.types';
import { poolMembersOf } from '../utils/agent-pool';
import {
  blockingProblemsOf,
  type ConfigurationFacts,
  healthOf,
  type McpFacts,
  type MemberFacts,
  memberHealthOf,
  type TeamFacts,
} from '../utils/member-health';
import { triggerMemberId } from '../utils/team-roster';
import { TeamOverlayService } from './team-overlay.service';

type McpMode = 'none' | 'known' | 'probe';

interface InstallAnswer {
  state: 'installed' | 'missing' | 'unknown';
  version: string | null;
}

/** One gathering's memo: each CLI is asked once and each (agent, profile) listed once. */
interface Gathering {
  mcp: McpMode;
  projectId: string | null;
  installs: Map<AgentKind, Promise<InstallAnswer>>;
  listings: Map<string, Promise<McpFacts>>;
}

const NO_MCP: McpFacts = { servers: null, checking: false };

/**
 * Whether each team member is set up to run: its CLI is installed, its
 * profile folder exists, its model and effort are offered, its MCP servers
 * are healthy. The cheap path (every call) answers from memoized and cached
 * facts and never dials an MCP server; only `probe` asks `AgentMcpService` to
 * list, which is single-flight, cached and non-blocking.
 */
@Injectable()
export class TeamHealthService {
  constructor(
    private readonly overlays: TeamOverlayService,
    private readonly adapters: AgentAdapterRegistry,
    private readonly versions: AgentVersionService,
    private readonly mcp: AgentMcpService,
    private readonly processes: ProcessRegistry,
    private readonly models: ModelsService,
    @Optional() private readonly gateway?: McpGatewayDirectory,
  ) {}

  async health(
    slug: string,
    probe: boolean,
    projectId: string | null = null,
  ): Promise<TeamHealth> {
    const { team, home } = await this.teamOf(slug, projectId);
    const facts = await this.gather(
      team,
      team.members,
      probe ? 'probe' : 'known',
      home,
    );
    return healthOf(team, slug, facts, new Date().toISOString());
  }

  async memberHealth(
    slug: string,
    memberId: string,
    probe: boolean,
    projectId: string | null = null,
  ): Promise<MemberHealth> {
    const { team, home } = await this.teamOf(slug, projectId);
    const member = team.members.find((entry) => entry.id === memberId);
    if (member === undefined) {
      throw new NotFoundException(
        'MEMBER_NOT_FOUND',
        `Team '${slug}' has no member '${memberId}'`,
      );
    }
    const facts = await this.gather(
      team,
      [member],
      probe ? 'probe' : 'known',
      home,
    );
    return memberHealthOf(memberId, facts.get(memberId) as MemberFacts, member);
  }

  /** The team as `projectId` runs it; without one, the library's own copy in the project it lives in. */
  private async teamOf(
    slug: string,
    projectId: string | null,
  ): Promise<{ team: Team; home: string | null }> {
    if (projectId === null) {
      const written = await this.overlays.asWritten(slug);
      return { team: written.team, home: written.projectId };
    }
    const { team } = await this.overlays.effectiveBySlug(slug, projectId);
    return { team, home: projectId };
  }

  /**
   * The CLIs a team names (pool members included) that are not installed on
   * this Mac — what a chat team refuses for any member, where a library run
   * refuses only for the member it starts with.
   */
  async missingClis(team: Team): Promise<AgentKind[]> {
    const gathering: Gathering = {
      mcp: 'none',
      projectId: null,
      installs: new Map(),
      listings: new Map(),
    };
    const missing = new Set<AgentKind>();
    for (const member of team.members) {
      for (const settings of poolMembersOf(member)) {
        if (
          (await this.installOf(settings.agent, gathering)).state === 'missing'
        ) {
          missing.add(settings.agent);
        }
      }
    }
    return [...missing];
  }

  /** The problems that stop a run from starting; the cheap path only, no MCP read. */
  async blockingProblems(team: Team): Promise<HealthProblem[]> {
    return blockingProblemsOf(
      team,
      await this.gather(team, team.members, 'none'),
    );
  }

  private async gather(
    team: Team,
    members: readonly TeamMember[],
    mcp: McpMode,
    projectId: string | null = null,
  ): Promise<TeamFacts> {
    const lead = triggerMemberId(team);
    const gathering: Gathering = {
      mcp,
      projectId,
      installs: new Map(),
      listings: new Map(),
    };
    const entries = await Promise.all(
      members.map(async (member): Promise<[string, MemberFacts]> => [
        member.id,
        {
          configurations: await Promise.all(
            poolMembersOf(member).map((settings) =>
              this.configurationFacts(settings, gathering),
            ),
          ),
          leads: member.id === lead,
        },
      ]),
    );
    return new Map(entries);
  }

  private async configurationFacts(
    settings: TeamAgentPoolMember,
    gathering: Gathering,
  ): Promise<ConfigurationFacts> {
    const { agent } = settings;
    const adapter = this.adapters.for(agent);
    const config = adapter.getConfig();
    const install = await this.installOf(agent, gathering);
    const profileSupported = config.configDir.unavailableReason === null;
    const configDir = profileSupported ? (settings.configDir ?? null) : null;
    let profile: string | null = null;
    let profileMissing = false;
    if (configDir !== null) {
      try {
        profile = resolveValidConfigDir(configDir);
      } catch {
        profileMissing = true;
      }
    }
    const runnable = install.state !== 'missing' && !profileMissing;
    const model = settings.model ?? null;
    const effort = settings.effort ?? null;
    return {
      agent,
      agentLabel: config.identity.displayName,
      configDir,
      profileMissing,
      cli: install.state,
      model,
      modelOffered:
        runnable && model !== null
          ? this.modelOffered(agent, profile, install.version, model)
          : null,
      effort,
      effortOffered: effort === null ? null : effortListed(adapter, effort),
      mcpDisabled: settings.mcpDisabled ?? [],
      mcpAllowed:
        config.mcp.allowListUnavailableReason === null
          ? (settings.mcpAllowed ?? null)
          : null,
      mcp: runnable ? await this.mcpOf(agent, profile, gathering) : NO_MCP,
      ...(runnable && gathering.mcp !== 'none'
        ? await this.geniroFacts(settings, profile, gathering)
        : {}),
    };
  }

  /** What Geniro's servers mean for this configuration's turns: copies off, servers not working, servers loaded twice. */
  private async geniroFacts(
    settings: TeamAgentPoolMember,
    profile: string | null,
    gathering: Gathering,
  ): Promise<
    Pick<
      ConfigurationFacts,
      'mcpOffOnGeniroTurns' | 'geniroNotes' | 'mcpDuplicates'
    >
  > {
    const place = await this.gateway
      ?.forPlace({
        projectId: gathering.projectId,
        agent: settings.agent,
        configDir: profile,
        cwd: homedir(),
        memberDisabled: settings.mcpRegistryDisabled ?? [],
      })
      .catch(() => null);
    return place === null || place === undefined
      ? {}
      : {
          mcpOffOnGeniroTurns: place.cliOff,
          geniroNotes: place.notes ?? [],
          mcpDuplicates: place.duplicates ?? [],
        };
  }

  private installOf(
    agent: AgentKind,
    gathering: Gathering,
  ): Promise<InstallAnswer> {
    let answer = gathering.installs.get(agent);
    if (answer === undefined) {
      answer = this.versions
        .resolve(agent, {
          onSpawn: (child, spawnInfo) =>
            this.processes.register(
              `health:version:${randomUUID()}`,
              childProcessHandle(child, spawnInfo),
            ),
        })
        .then(
          (version): InstallAnswer => ({
            state:
              version !== null
                ? 'installed'
                : isExecutableOnPath(resolveAgentBinary(agent))
                  ? 'unknown'
                  : 'missing',
            version,
          }),
          (): InstallAnswer => ({ state: 'unknown', version: null }),
        );
      gathering.installs.set(agent, answer);
    }
    return answer;
  }

  /**
   * Answered only from a list already filed. A list with no entry the CLI
   * itself reported is a documented fallback, not the CLI's word, so it
   * proves nothing about a model.
   */
  private modelOffered(
    agent: AgentKind,
    profile: string | null,
    version: string | null,
    model: string,
  ): boolean | null {
    if (model.startsWith(OLLAMA_MODEL_PREFIX)) {
      return null;
    }
    const listed = this.models.cachedModels(agent, profile, version);
    if (listed === null || !listed.some((entry) => entry.source === 'cli')) {
      return null;
    }
    return listed.some(
      (entry) => entry.id === model || entry.resolvedModel === model,
    );
  }

  private mcpOf(
    agent: AgentKind,
    profile: string | null,
    gathering: Gathering,
  ): Promise<McpFacts> {
    if (gathering.mcp === 'none') {
      return Promise.resolve(NO_MCP);
    }
    if (gathering.mcp === 'known') {
      return Promise.resolve(this.knownMcp(agent, profile));
    }
    const key = `${agent}\u0000${profile ?? ''}`;
    let listing = gathering.listings.get(key);
    if (listing === undefined) {
      listing = this.mcp.list(agent, null, { configDir: profile }).then(
        (answer): McpFacts =>
          answer.unavailableReason === null
            ? {
                servers: answer.servers.filter(
                  (server) => !this.mcp.isOffEverywhere(agent, server.name),
                ),
                checking: answer.pending,
                checkedAt: answer.pending ? null : new Date().toISOString(),
              }
            : NO_MCP,
        (): McpFacts => this.knownMcp(agent, profile),
      );
      gathering.listings.set(key, listing);
    }
    return listing;
  }

  private knownMcp(agent: AgentKind, profile: string | null): McpFacts {
    const known = this.mcp.knownStatus(agent, profile);
    return {
      servers: known.servers,
      checking: false,
      checkedAt: known.checkedAt,
    };
  }
}
