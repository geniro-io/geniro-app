import { randomUUID } from 'node:crypto';

import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { BadRequestException, ConflictException } from '@packages/common';

import type { RepositorySource, RunWire } from '../../agents/chat.types';
import {
  ChatService,
  type PlacedChatInput,
} from '../../agents/services/chat.service';
import { RunGroupsService } from '../../agents/services/run-groups.service';
import { librarySlugOf } from '../../agents/utils/run-kind';
import { MACHINE_EXCHANGE_FORMAT } from '../../machines/machines.types';
import {
  asHttp,
  MachineAnswerLost,
  MachineClient,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import {
  MachineLinks,
  type OpenLink,
} from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { machineIdOf } from '../../machines/utils/machine-location';
import type { PlaceSource } from '../../machines/utils/machine-state';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import {
  type PlacedTeamRunInput,
  type StartAgentRunInput,
  TeamExecutorService,
} from '../../teams/services/team-executor.service';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import type { Team } from '../../teams/teams.types';
import { everyMemberInAuto } from '../../teams/utils/unattended';
import {
  type CopyPage,
  CopyPageSchema,
  type MachineStart,
} from '../machine-chats.types';
import {
  type MacColumns,
  MachineCopiesService,
} from './machine-copies.service';
import {
  MachinePlacementService,
  type PlacedChat,
} from './machine-placement.service';
import { MachineSocketsService } from './machine-sockets.service';

const START_TIMEOUT_MS = 60_000;

type Placement = Awaited<ReturnType<ProjectScopeService['placeNewRun']>>;

interface Start {
  runId: string;
  link: OpenLink;
  source: RepositorySource | null | undefined;
  placement: Placement;
  mac: MacColumns;
  /** The start itself, once the machine said where the chat works. */
  ask: (placed: PlacedChat) => MachineStart;
}

/** Starts chats of this Mac on the user's other machines: the machine runs them, this Mac keeps a copy. */
@Injectable()
export class MachineStartsService implements OnModuleInit {
  private readonly logger = new Logger(MachineStartsService.name);
  private readonly starting = new Map<string, Promise<RunWire>>();
  /** Starts whose answer was lost: the chat may be there. */
  private readonly unheard = new Map<
    string,
    { machineId: string; mac: MacColumns; source: PlaceSource }
  >();

  constructor(
    private readonly links: MachineLinks,
    private readonly client: MachineClient,
    private readonly runs: MachineRuns,
    private readonly copies: MachineCopiesService,
    private readonly sockets: MachineSocketsService,
    private readonly placement: MachinePlacementService,
    private readonly chats: ChatService,
    private readonly teams: TeamExecutorService,
    private readonly scope: ProjectScopeService,
    private readonly groups: RunGroupsService,
    private readonly overlays: TeamOverlayService,
    private readonly library: TeamStoreService,
  ) {}

  onModuleInit(): void {
    this.chats.useRemoteStart((input) => this.chat(input));
    this.teams.useRemoteStarts({
      agent: (agentId, input) => this.agent(agentId, input),
      team: (slug, input) => this.team(slug, input),
    });
  }

  /** Looks for the chats whose start was asked of `machineId` and never answered. */
  async findUnheard(machineId: string): Promise<void> {
    for (const [runId, start] of this.unheard) {
      const link = this.links.open(machineId);
      if (start.machineId !== machineId || link === null) {
        continue;
      }
      try {
        const page = CopyPageSchema.parse(
          await this.client.json(link, {
            method: 'POST',
            path: `/v1/machine-exchange/chats/${runId}/copy`,
            body: {
              format: MACHINE_EXCHANGE_FORMAT,
              afterSeq: -1,
              messages: '',
              tables: {},
            },
            guest: false,
          }),
        );
        this.unheard.delete(runId);
        await this.copies.adopt(link, page, start);
        this.sockets.sync();
      } catch (error) {
        if (error instanceof MachineRefusal) {
          this.unheard.delete(runId);
        }
      }
    }
  }

  private async chat({
    location,
    repositorySource,
    configDir: _configDir,
    ...input
  }: PlacedChatInput): Promise<RunWire | null> {
    const machineId = placeOf(location);
    if (machineId === null) {
      return null;
    }
    if (input.resumeSessionId !== undefined) {
      throw new BadRequestException(
        'MACHINE_CANNOT_RESUME',
        'A conversation of this Mac can only go on here',
      );
    }
    const link = this.links.require(machineId);
    const placement = await this.placementOf(input);
    return this.start({
      runId: input.runId ?? randomUUID(),
      link,
      source: repositorySource,
      placement,
      mac: await this.macColumns(input, placement, {}),
      ask: (placed) => ({
        format: MACHINE_EXCHANGE_FORMAT,
        projectInstructions: placement.instructions,
        chat: {
          ...input,
          ...placedFields(placed),
          projectId: placed.projectId,
        },
      }),
    });
  }

  private async agent(
    agentId: string,
    { settings, location, repositorySource, ...input }: StartAgentRunInput,
  ): Promise<RunWire | null> {
    if (location === null) {
      return null;
    }
    const placement = await this.placementOf(input);
    const alone = await this.overlays.agentAlone(
      agentId,
      placement.projectId,
      settings,
    );
    const machineId = placeOf(location ?? alone.location);
    if (machineId === null) {
      return null;
    }
    const [member] = alone.team.members;
    return this.startTeam(input, repositorySource, machineId, placement, {
      slug: `agent:${alone.agentId}`,
      name: member?.name ?? alone.team.name,
      agentId: alone.agentId,
      team: alone.team,
      child: null,
    });
  }

  private async team(
    slug: string,
    { location, repositorySource, ...input }: PlacedTeamRunInput,
  ): Promise<RunWire | null> {
    const machineId = placeOf(location);
    if (machineId === null) {
      return null;
    }
    const placement = await this.placementOf(input);
    const { team } = await this.library.get(slug);
    const effective = await this.overlays.effective(
      slug,
      team,
      placement.projectId,
    );
    return this.startTeam(input, repositorySource, machineId, placement, {
      slug: effective.slug,
      name: effective.overlay?.name ?? effective.team.name,
      agentId: null,
      team: effective.team,
      child: effective.overlay?.child ?? null,
    });
  }

  private async startTeam(
    {
      membersInAuto,
      ...input
    }: Omit<PlacedTeamRunInput, 'location' | 'repositorySource'>,
    source: RepositorySource | null | undefined,
    machineId: string,
    placement: Placement,
    {
      slug,
      name,
      agentId,
      team,
      child,
    }: {
      slug: string;
      name: string;
      agentId: string | null;
      team: Team;
      child: string | null;
    },
  ): Promise<RunWire> {
    const link = this.links.require(machineId);
    const {
      given: _given,
      startedBy: _startedBy,
      taskId: _taskId,
      taskIdentifier: _taskIdentifier,
      workplace: _workplace,
      groupId: _groupId,
      ...asked
    } = input;
    return this.start({
      runId: input.runId ?? randomUUID(),
      link,
      source,
      placement,
      mac: await this.macColumns(input, placement, {
        teamId: librarySlugOf(slug),
        teamChild: child,
      }),
      ask: (placed) => ({
        format: MACHINE_EXCHANGE_FORMAT,
        projectInstructions: placement.instructions,
        team: {
          ...asked,
          ...placedFields(placed),
          projectId: placed.projectId,
          slug,
          name,
          agentId,
          team: travelling(
            membersInAuto === true ? everyMemberInAuto(team) : team,
          ),
        },
      }),
    });
  }

  /** One start for one id however often it is asked, as the machine answers it too. */
  private start(start: Start): Promise<RunWire> {
    const running = this.starting.get(start.runId);
    if (running !== undefined) {
      return running;
    }
    const started = this.startOnce(start).finally(() => {
      this.starting.delete(start.runId);
    });
    this.starting.set(start.runId, started);
    return started;
  }

  private async startOnce({
    runId,
    link,
    source,
    mac,
    ask,
  }: Start): Promise<RunWire> {
    if (!this.runs.has(runId)) {
      const from = placeSourceOf(source, link.name);
      let page: CopyPage;
      try {
        const placed = await this.placement.place(link, runId, from);
        const start = ask(placed);
        page = CopyPageSchema.parse(
          await this.client.json(link, {
            method: 'POST',
            path: '/v1/machine-exchange/chats',
            body: {
              ...start,
              ...(start.chat && { chat: { ...start.chat, runId } }),
              ...(start.team && { team: { ...start.team, runId } }),
            },
            guest: false,
            timeoutMs: START_TIMEOUT_MS,
          }),
        );
      } catch (error) {
        if (error instanceof MachineRefusal) {
          await this.placement.release(link, runId);
          throw asHttp(error);
        }
        if (error instanceof MachineAnswerLost) {
          this.unheard.set(runId, { machineId: link.id, mac, source: from });
        }
        throw error;
      }
      await this.copies.adopt(link, page, { mac, source: from });
      this.unheard.delete(runId);
      this.sockets.sync();
    }
    const [wire] = await this.chats.runWiresOf([runId]);
    if (wire === undefined) {
      throw new ConflictException('RUN_NOT_FOUND', 'the chat was not kept');
    }
    return wire;
  }

  private placementOf(input: {
    cwd: string;
    taskId?: string | null;
    projectId?: string | null;
  }): Promise<Placement> {
    return this.scope.placeNewRun({
      taskId: input.taskId ?? null,
      cwd: input.cwd,
      projectId: input.projectId,
    });
  }

  private async macColumns(
    input: {
      cwd: string;
      taskId?: string | null;
      taskIdentifier?: string | null;
      workplace?: string | null;
      groupId?: string | null;
    },
    placement: Placement,
    team: { teamId?: string | null; teamChild?: string | null },
  ): Promise<MacColumns> {
    return {
      project_id: placement.projectId,
      project_source: placement.source,
      task_id: input.taskId ?? null,
      task_identifier: input.taskIdentifier ?? null,
      workplace: input.workplace ?? null,
      group_id:
        input.groupId === undefined
          ? await this.groups.groupForNewRun({
              cwd: input.cwd,
              ...team,
              chosenProjectGroupId: placement.chosenProjectGroupId,
            })
          : input.groupId,
    };
  }
}

function placeOf(location: string | null | undefined): string | null {
  if (location === undefined || location === null) {
    return null;
  }
  const machineId = machineIdOf(location);
  if (machineId === null) {
    throw new BadRequestException(
      'LOCATION_UNKNOWN',
      `This chat cannot run in “${location}”`,
    );
  }
  return machineId;
}

function placedFields({ cwd, startSha }: PlacedChat) {
  return {
    cwd,
    startSha: startSha ?? undefined,
    startDirty: startSha === null ? undefined : false,
  };
}

/** What the machine clones, or why it cannot get this folder's code. */
function placeSourceOf(
  source: RepositorySource | null | undefined,
  machine: string,
): PlaceSource {
  if (!source?.repositoryUrl) {
    throw new BadRequestException(
      'MACHINE_NO_REPOSITORY',
      `${machine} takes the code from the repository this folder calls origin, and there is none`,
    );
  }
  if (source.ref === null) {
    throw new BadRequestException(
      'MACHINE_NO_BRANCH',
      `${machine} starts from a branch at origin, and this folder names none. Check a branch out, then start again`,
    );
  }
  if (!source.pushed) {
    throw new BadRequestException(
      'MACHINE_BRANCH_NOT_PUSHED',
      `${machine} takes the code from origin, and origin does not have all of ${source.ref} yet. Push the branch, then start again`,
    );
  }
  return {
    repositoryUrl: source.repositoryUrl,
    ref: source.ref,
    folder: source.folder,
  };
}

/** The team without what only this Mac has: account folders and the switches of its own MCP servers. */
function travelling(team: Team): Team {
  return {
    ...team,
    members: team.members.map(
      ({
        configDir: _configDir,
        mcpDisabled: _mcpDisabled,
        mcpAllowed: _mcpAllowed,
        pool,
        ...member
      }) => ({
        ...member,
        ...(pool === undefined
          ? {}
          : {
              pool: pool.map(({ configDir: _dir, ...slot }) => slot),
            }),
      }),
    ),
  };
}
