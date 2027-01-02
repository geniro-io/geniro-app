import { randomUUID } from 'node:crypto';

import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { BadRequestException, ConflictException } from '@packages/common';

import { type RunWire, SINGLE_AGENT_NODE } from '../../agents/chat.types';
import {
  ChatService,
  type PlacedChatInput,
} from '../../agents/services/chat.service';
import { CommitAttributionService } from '../../agents/services/commit-attribution.service';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { RunGroupsService } from '../../agents/services/run-groups.service';
import { librarySlugOf } from '../../agents/utils/run-kind';
import {
  MachineSync,
  type StartingPlace,
} from '../../machine-sync/services/machine-sync.service';
import { MachineStartDao } from '../../machines/dao/machine-start.dao';
import type { MachineStartRecord } from '../../machines/entity/machine-start.entity';
import { MACHINE_EXCHANGE_FORMAT } from '../../machines/machines.types';
import {
  asHttp,
  MachineClient,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import {
  MachineLinks,
  type OpenLink,
} from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { machineIdOf } from '../../machines/utils/machine-location';
import type { CodeSource } from '../../machines/utils/machine-state';
import { withoutOwnAccount } from '../../machines/utils/travelling-agent';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import { isTerminalRunStatus } from '../../runs/runs.types';
import {
  type PlacedTeamRunInput,
  type StartAgentRunInput,
  TeamExecutorService,
} from '../../teams/services/team-executor.service';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import type { Team } from '../../teams/teams.types';
import {
  everyMemberInAuto,
  isUnattendedApproval,
  membersThatNeverAsk,
} from '../../teams/utils/unattended';
import { CopyPageSchema, type MachineStart } from '../machine-chats.types';
import { MachineCodeService, type PlacedChat } from './machine-code.service';
import {
  type MacColumns,
  MachineCopiesService,
} from './machine-copies.service';
import { MachineSocketsService } from './machine-sockets.service';
import { TravellingFiles } from './travelling-files.service';

const START_TIMEOUT_MS = 60_000;
/** Within this a machine may still be making a chat it was asked for, so "no such chat" is no answer yet. */
const STILL_STARTING_MS = 2 * START_TIMEOUT_MS;
const LOOK_AGAIN_MS = 2_000;
const MAX_LOOK_AGAIN_MS = 60_000;

type Placement = Awaited<ReturnType<ProjectScopeService['placeNewRun']>>;

interface Start {
  runId: string;
  link: OpenLink;
  /** Who works it: an agent, a team or a bare CLI. */
  worker: string;
  /** The folder of this Mac its code comes from. */
  folder: string;
  freshCopy: boolean;
  mac: MacColumns;
  /** The start itself, once the machine said where the chat works. */
  ask: (placed: PlacedChat) => Omit<MachineStart, 'home' | 'note'>;
  place: StartingPlace;
}

/** Starts chats of this Mac on the user's other machines: the machine runs them, this Mac keeps a copy. */
@Injectable()
export class MachineStartsService implements OnModuleInit {
  private readonly logger = new Logger(MachineStartsService.name);
  private readonly starting = new Map<string, Promise<RunWire>>();
  private looking: Promise<void> | null = null;
  private lookAgain: NodeJS.Timeout | null = null;
  private looks = 0;

  constructor(
    private readonly links: MachineLinks,
    private readonly client: MachineClient,
    private readonly runs: MachineRuns,
    private readonly copies: MachineCopiesService,
    private readonly sockets: MachineSocketsService,
    private readonly code: MachineCodeService,
    private readonly chats: ChatService,
    private readonly teams: TeamExecutorService,
    private readonly scope: ProjectScopeService,
    private readonly groups: RunGroupsService,
    private readonly overlays: TeamOverlayService,
    private readonly library: TeamStoreService,
    private readonly asked: MachineStartDao,
    private readonly profile: ProfileIdentityService,
    private readonly commits: CommitAttributionService,
    private readonly sync: MachineSync,
    private readonly files: TravellingFiles,
  ) {}

  onModuleInit(): void {
    this.chats.useRemoteStart((input) => this.chat(input));
    this.teams.useRemoteStarts({
      agent: (agentId, input) => this.agent(agentId, input),
      team: (slug, input) => this.team(slug, input),
    });
  }

  /** Looks for the chats whose start was asked and never heard of, while there are any and their machines answer. */
  findUnheard(): Promise<void> {
    this.looking ??= this.lookForUnheard()
      .catch((error: unknown) => {
        this.logger.warn(`could not look for lost starts: ${String(error)}`);
      })
      .finally(() => {
        this.looking = null;
      });
    return this.looking;
  }

  stop(): void {
    if (this.lookAgain !== null) {
      clearTimeout(this.lookAgain);
    }
  }

  private async lookForUnheard(): Promise<void> {
    let left = false;
    for (const start of await this.asked.unfound()) {
      if (this.starting.has(start.id)) {
        continue;
      }
      if (this.links.isRemoved(start.machineId)) {
        await this.asked.forget(start.id);
        continue;
      }
      const link = this.links.open(start.machineId);
      if (link !== null && !(await this.isSettled(link, start))) {
        left = true;
      }
    }
    if (!left) {
      this.looks = 0;
      return;
    }
    this.lookAgain ??= setTimeout(
      () => {
        this.lookAgain = null;
        void this.findUnheard();
      },
      Math.min(LOOK_AGAIN_MS * 2 ** this.looks, MAX_LOOK_AGAIN_MS),
    ).unref();
    this.looks += 1;
  }

  /** Whether the start needs no more looking for: its copy is here, or the machine never made the chat. */
  private async isSettled(
    link: OpenLink,
    {
      id: runId,
      taskId,
      mac,
      source,
      unattended,
      createdAt,
    }: MachineStartRecord,
  ): Promise<boolean> {
    try {
      if (!this.runs.has(runId)) {
        await this.copies.adopt(link, await this.copies.whole(link, runId), {
          mac: JSON.parse(mac) as MacColumns,
          source: JSON.parse(source) as CodeSource,
          unattended: JSON.parse(unattended ?? '[]') as string[],
        });
        this.sockets.sync();
      }
      await (taskId === null
        ? this.asked.forget(runId)
        : this.asked.markFound(runId));
      return true;
    } catch (error) {
      if (
        error instanceof MachineRefusal &&
        error.status === 404 &&
        Date.now() - createdAt.getTime() > STILL_STARTING_MS
      ) {
        await this.asked.forget(runId);
        await this.code.release(link, runId);
        return true;
      }
      this.logger.warn(`${runId} is not found yet: ${String(error)}`);
      return false;
    }
  }

  private async chat({
    location,
    configDir: _configDir,
    freshCopy = false,
    schedule,
    ...input
  }: PlacedChatInput): Promise<RunWire | null> {
    const machineId = placeOf(location);
    const earlier = await this.unheardOf(input, machineId);
    if (machineId === null || earlier !== null) {
      return earlier;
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
      worker: input.agentKind,
      folder: input.cwd,
      freshCopy,
      mac: await this.macColumns({ ...input, schedule }, placement, {}),
      place: { projectId: placement.projectId, teamSlug: null },
      ask: (placed) => ({
        format: MACHINE_EXCHANGE_FORMAT,
        projectInstructions: instructionsThere(placement, placed),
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
    { settings, location, ...input }: StartAgentRunInput,
  ): Promise<RunWire | null> {
    if (location === null) {
      return this.unheardOf(input, null);
    }
    const placement = await this.placementOf(input);
    const alone = await this.overlays.agentAlone(
      agentId,
      placement.projectId,
      settings,
    );
    const machineId = placeOf(location ?? alone.location);
    const earlier = await this.unheardOf(input, machineId);
    if (machineId === null || earlier !== null) {
      return earlier;
    }
    const [member] = alone.team.members;
    return this.startTeam(input, machineId, placement, {
      slug: `agent:${alone.agentId}`,
      name: member?.name ?? alone.team.name,
      agentId: alone.agentId,
      team: alone.team,
      child: null,
    });
  }

  private async team(
    slug: string,
    { location, ...input }: PlacedTeamRunInput,
  ): Promise<RunWire | null> {
    const machineId = placeOf(location);
    const earlier = await this.unheardOf(input, machineId);
    if (machineId === null || earlier !== null) {
      return earlier;
    }
    const placement = await this.placementOf(input);
    const { team } = await this.library.get(slug);
    const effective = await this.overlays.effective(
      slug,
      team,
      placement.projectId,
    );
    return this.startTeam(input, machineId, placement, {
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
      freshCopy = false,
      schedule,
      ...input
    }: Omit<PlacedTeamRunInput, 'location'>,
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
      taskId: _taskId,
      taskIdentifier: _taskIdentifier,
      workplace: _workplace,
      groupId: _groupId,
      ...asked
    } = input;
    const commitIdentity = await this.commits.snapshot(
      placement.projectId,
      team.commitAttribution,
    );
    return this.start({
      runId: input.runId ?? randomUUID(),
      link,
      worker: slug,
      folder: input.cwd,
      freshCopy,
      mac: await this.macColumns({ ...input, schedule }, placement, {
        teamId: librarySlugOf(slug),
        teamChild: child,
      }),
      place: {
        projectId: placement.projectId,
        teamSlug: librarySlugOf(slug),
      },
      ask: (placed) => ({
        format: MACHINE_EXCHANGE_FORMAT,
        projectInstructions: instructionsThere(placement, placed),
        team: {
          ...asked,
          ...placedFields(placed),
          projectId: placed.projectId,
          slug,
          name,
          agentId,
          commitIdentity,
          team: travelling(
            membersInAuto === true ? everyMemberInAuto(team) : team,
          ),
        },
      }),
    });
  }

  /**
   * What a start went to another place for and was never heard of: looked for
   * there before the same press, or its card, is started in `machineId`.
   */
  private async unheardOf(
    { runId, taskId }: { runId?: string; taskId?: string | null },
    machineId: string | null,
  ): Promise<RunWire | null> {
    const running = runId === undefined ? undefined : this.starting.get(runId);
    if (running !== undefined) {
      return running;
    }
    const earlier =
      runId !== undefined
        ? await this.asked.read(runId)
        : typeof taskId === 'string'
          ? await this.asked.ofCard(taskId)
          : null;
    if (earlier === null || earlier.machineId === machineId) {
      return null;
    }
    if (!earlier.found && !this.links.isRemoved(earlier.machineId)) {
      const link = this.links.require(earlier.machineId);
      if (!(await this.isSettled(link, earlier))) {
        throw new ConflictException(
          'MACHINE_START_UNHEARD',
          `${link.name} has not said yet whether this was started there. Try again in a moment.`,
        );
      }
    }
    const [wire] = await this.chats.runWiresOf([earlier.id]);
    if (wire !== undefined && runId !== undefined) {
      return wire;
    }
    if (
      wire !== undefined &&
      wire.archivedAt === null &&
      !isTerminalRunStatus(wire.status)
    ) {
      throw new ConflictException(
        'MACHINE_START_FOUND',
        `This was started on ${wire.machine?.name ?? 'your server'} already, and works there. Stop it there to start it in another place.`,
      );
    }
    await this.asked.forget(earlier.id);
    return null;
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

  private async startOnce(start: Start): Promise<RunWire> {
    const runId = (await this.unheardOfCard(start)) ?? start.runId;
    if (this.runs.has(runId)) {
      await this.asked.forget(runId);
    } else if ((await this.chats.runWiresOf([runId])).length === 0) {
      await this.askFor(runId, start);
    }
    const [wire] = await this.chats.runWiresOf([runId]);
    if (wire === undefined) {
      throw new ConflictException('RUN_NOT_FOUND', 'the chat was not kept');
    }
    return wire;
  }

  /**
   * The chat an earlier start of this card may have made with nobody told.
   * Asked under the id it went out with, the machine answers with the one it has.
   */
  private async unheardOfCard({
    link,
    worker,
    mac,
  }: Start): Promise<string | null> {
    const earlier =
      typeof mac.task_id === 'string'
        ? await this.asked.ofCard(mac.task_id)
        : null;
    if (earlier === null) {
      return null;
    }
    const [wire] = await this.chats.runWiresOf([earlier.id]);
    if (
      earlier.machineId === link.id &&
      earlier.worker === worker &&
      (wire?.archivedAt ?? null) === null
    ) {
      return earlier.id;
    }
    if (earlier.found) {
      await this.asked.forget(earlier.id);
    }
    return null;
  }

  private async askFor(
    runId: string,
    { link, worker, folder, freshCopy, mac, ask, place }: Start,
  ): Promise<void> {
    let reached: 'placing' | 'asking' | 'copying' = 'placing';
    const [step, code] = await Promise.allSettled([
      this.sync.inStep(link, place),
      this.code.place(link, runId, {
        folder,
        freshCopy,
        projectId: place.projectId,
      }),
    ]);
    try {
      if (step.status === 'rejected') {
        await this.code.release(link, runId);
        throw step.reason;
      }
      if (code.status === 'rejected') {
        throw code.reason;
      }
      const { lacking } = step.value;
      const placed = code.value;
      const asked = ask(placed);
      const unattended = unattendedOf(asked);
      const note =
        lacking.length === 0
          ? null
          : `Not all of this had come from the Mac to ${link.name} when the chat began: ${lacking.join(', ')}. The rest comes by itself. Settings → Machines says why.`;
      const start = {
        ...asked,
        note,
        projectInstructions: joined(asked.projectInstructions, note),
        ...(asked.team && {
          team: {
            ...asked.team,
            prompt: await this.files.textFor(
              link,
              runId,
              asked.team.prompt,
              mac.task_id ?? null,
            ),
          },
        }),
        home: {
          geniroId: await this.profile.ownId(),
          projectId: place.projectId,
        },
      };
      await this.asked.save({
        id: runId,
        machineId: link.id,
        taskId: mac.task_id ?? null,
        worker,
        mac: JSON.stringify(mac),
        source: JSON.stringify(placed.source),
        unattended: JSON.stringify(unattended),
      });
      reached = 'asking';
      const page = CopyPageSchema.parse(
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
      reached = 'copying';
      await this.copies.adopt(link, page, {
        mac,
        source: placed.source,
        unattended,
      });
    } catch (error) {
      // The start is dropped only where no chat can have been made of it: a 5xx may follow the making.
      if (
        error instanceof MachineRefusal &&
        (reached === 'placing' || (reached === 'asking' && error.status < 500))
      ) {
        await this.asked.forget(runId);
        await this.code.release(link, runId);
      } else {
        setImmediate(() => void this.findUnheard());
      }
      throw error instanceof MachineRefusal ? asHttp(error) : error;
    } finally {
      if (step.status === 'fulfilled') {
        step.value.end();
      }
    }
    await this.asked.forget(runId);
    this.sockets.sync();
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
      schedule?: PlacedChatInput['schedule'];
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
      schedule_id: input.schedule?.scheduleId ?? null,
      schedule_fire_id: input.schedule?.fireId ?? null,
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

/** Who works without a question, as the user of this Mac started it. */
function unattendedOf({ chat, team }: ReturnType<Start['ask']>): string[] {
  if (team !== undefined) {
    return membersThatNeverAsk(team.team);
  }
  return isUnattendedApproval(chat?.approval) ? [SINGLE_AGENT_NODE] : [];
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

function placedFields({ cwd, startSha, startDirty }: PlacedChat) {
  return { cwd, startSha, startDirty };
}

/** What the agent there is told of the project, with what of the folder stayed on this Mac. */
function instructionsThere(
  { instructions }: Placement,
  { left, settings }: PlacedChat,
): string | null {
  const stayed =
    left.length === 0
      ? null
      : `This chat works on a copy of a folder on the user’s Mac. These files of it were not copied: ${named(left)}. If the work needs one, say so. The user can let settings files travel in Geniro on the Mac, in Settings → Machines.`;
  const beside =
    settings.length === 0
      ? null
      : `These files hold settings and keys of the user, copied beside the code for this chat alone: ${named(settings)}. Never commit them or put what they hold into another file, even when git no longer ignores them.`;
  return joined(instructions, stayed, beside);
}

function joined(...parts: readonly (string | null)[]): string | null {
  const said = parts.filter((part) => part !== null);
  return said.length === 0 ? null : said.join('\n\n');
}

const NAMED_FILES = 20;

function named(paths: readonly string[]): string {
  const more = paths.length - NAMED_FILES;
  return (
    paths.slice(0, NAMED_FILES).join(', ') +
    (more > 0 ? ` and ${more} more` : '')
  );
}

/** The team without what only this Mac has. */
function travelling(team: Team): Team {
  return { ...team, members: team.members.map(withoutOwnAccount) };
}
