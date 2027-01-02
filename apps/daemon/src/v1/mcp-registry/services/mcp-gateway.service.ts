import { realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';

import type { Client, Tool } from '@modelcontextprotocol/client';
import { Injectable, type OnModuleInit } from '@nestjs/common';

import {
  McpGatewayDirectory,
  type McpGatewayPlaceQuery,
  type McpGatewayProvider,
  type McpGatewaySameServer,
  type McpGatewayTurnNote,
  type McpGatewayTurnQuery,
  type McpGatewayTurnServers,
} from '../../agents/services/mcp-gateway-directory';
import { MCP_STEP_MEMBER, noteReason } from '../../agents/utils/mcp-gateway';
import { RunHomes } from '../../machines/services/run-homes.registry';
import { ProjectsService } from '../../projects/services/projects.service';
import type { RunHome } from '../../runs/runs.types';
import type {
  McpMovedFrom,
  McpServerStatus,
  McpSessionReading,
} from '../mcp-registry.types';
import {
  connectionProblem,
  gotNoAnswer,
  RateLimitedError,
} from '../utils/connection-problem';
import { discoveredKeyOf } from '../utils/mcp-cli-definition';
import {
  LIST_LINGER_MS,
  type McpServerLaunch,
  serverUnreachable,
} from './mcp-client-pool.service';
import { McpDiscoveryService, movedKey } from './mcp-discovery.service';
import type { McpListKind } from './mcp-server-lists.store';
import {
  connectionFailed,
  isOfferedStatus,
  isUnreached,
  McpServerRuntime,
  type McpServerState,
  switchesCliOff,
} from './mcp-server-runtime.service';
import {
  isForEveryProject,
  listOfMac,
  mcpServerId,
  McpServerStoreService,
  type StoredMcpServer,
} from './mcp-server-store.service';

/** A registry server a turn was given could not be reached; `message` says why. */
export class McpServerUnreachableError extends Error {
  constructor(
    readonly server: string,
    reason: string,
    options?: { cause?: unknown },
  ) {
    super(reason, options);
    this.name = 'McpServerUnreachableError';
  }
}

/** How a registry server a step names stands. */
export interface McpStepServerState {
  status: McpServerStatus | 'absent';
  detail: string | null;
  /** Whether the step was given it. */
  offered: boolean;
}

/** The tools a step may call on one server, each with whether the user vouched that it only reads; null lists the tools and calls none. */
export type McpStepGrant = ReadonlyMap<string, { vouched: boolean }> | null;

/** What one member of one run was offered, by registry name. */
interface Offered {
  cwd: string;
  /** The list a name resolves in: a project's, or one for every project. */
  servers: Map<string, string | null>;
  /** The CLI's own copies switched off for a server, by registry name. */
  copiesOff: Map<string, string[]>;
}

/** How long a CLI's list waits on a server before it gets the list known last. */
export const MCP_LIST_WAIT_MS = 1_500;

/**
 * How long a turn waits, at most, on the servers it reaches before it starts: a
 * moved one not reached since the daemon started, so a turn that finds it ready
 * already runs without its CLI copy, and one whose last connection failed,
 * tried once more before the run is warned about it.
 */
export const MCP_CLI_OFF_WAIT_MS = MCP_LIST_WAIT_MS;

/** How long a turn waits on a server nothing is known of yet: too short to be noticed. */
export const MCP_FIRST_CONTACT_WAIT_MS = 300;

/**
 * How long the lists of a server Geniro knows none of may take: one window per
 * server file and launch, shared by every list asked within it.
 */
export const MCP_FIRST_LIST_WAIT_MS = LIST_LINGER_MS;

const LATE = Symbol('late');

/** The two lists a turn's servers come from, a project's own before the other of its name. */
interface TurnLists {
  everywhere: string | null;
  project: string | null;
  /** The servers of `everywhere` the project switched off. */
  off: ReadonlySet<string>;
  /** Another Geniro's project: nothing here knows its name. */
  elsewhere: boolean;
}

/** Members' offers and runs' problems remembered at once; the oldest goes first. */
const REMEMBERED_LIMIT = 500;

/**
 * The gateway's side of the registry: which servers a turn gets and which CLI
 * copies it runs without, and a connected client for a server a turn was
 * given. A member is served only the servers its last turn was offered, and a run
 * is told of each problem once (`notesToTell`).
 */
@Injectable()
export class McpGatewayService implements McpGatewayProvider, OnModuleInit {
  private readonly offered = new Map<string, Offered>();
  /** The connection of each command server each agent's last call was served by. */
  private readonly sessionsSeen = new Map<string, number>();
  /** Each run's members' latest problems (see `problemKeys`), so a run is told of one once. */
  private readonly problems = new Map<
    string,
    Map<string, ReadonlySet<string>>
  >();
  private readonly firstWaits = new Map<string, number>();
  /** Each running step's tools by server. */
  private readonly steps = new Map<string, ReadonlyMap<string, McpStepGrant>>();
  firstListWaitMs = MCP_FIRST_LIST_WAIT_MS;
  cliOffWaitMs = MCP_CLI_OFF_WAIT_MS;
  firstContactWaitMs = MCP_FIRST_CONTACT_WAIT_MS;

  constructor(
    private readonly directory: McpGatewayDirectory,
    private readonly store: McpServerStoreService,
    private readonly runtime: McpServerRuntime,
    private readonly projects: ProjectsService,
    private readonly discovery: McpDiscoveryService,
    private readonly homes: RunHomes,
  ) {}

  onModuleInit(): void {
    this.directory.use(this);
  }

  async forTurn(query: McpGatewayTurnQuery): Promise<McpGatewayTurnServers> {
    if (query.readOnly) {
      this.remember(query.runId, query.memberId, {
        cwd: query.cwd,
        servers: new Map(),
        copiesOff: new Map(),
      });
      return { servers: [], cliOff: [], notes: [] };
    }
    const placed = await this.place(query, {
      duplicates: true,
      reach: { runId: query.runId },
      home: this.homes.of(query.runId),
    });
    this.remember(query.runId, query.memberId, {
      cwd: query.cwd,
      servers: placed.servers,
      copiesOff: placed.copiesOff,
    });
    return {
      servers: [...placed.servers.keys()].sort(),
      cliOff: placed.cliOff,
      notes: this.notesToTell(query.runId, query.memberId, placed.notes),
      sameServers: placed.sameServers,
    };
  }

  /**
   * The notes a turn is told of: none while every problem it has is one another
   * member of its run was already told of (the same server, the same reason; the
   * CLI copy does not count). A problem that leaves every member and comes back
   * is told again.
   */
  private notesToTell(
    runId: string,
    memberId: string,
    notes: McpGatewayTurnNote[],
  ): McpGatewayTurnNote[] {
    const members =
      this.problems.get(runId) ?? new Map<string, ReadonlySet<string>>();
    const known = new Set([...members.values()].flatMap((keys) => [...keys]));
    const mine = problemKeys(notes);
    members.set(memberId, mine);
    rememberBounded(this.problems, runId, members);
    return [...mine].some((key) => !known.has(key)) ? notes : [];
  }

  /**
   * Offer a plugin's step exactly these registry servers, a project's own before
   * a global one of its name, and of each only the tools named; null lists the
   * tools and calls none. Each is reached first: past here a server that gives no
   * answer shows only as its last list, or as one with no tools. Answers how each
   * stands; one that cannot be used is not offered. {@link endStep} takes the
   * offer back.
   */
  async offerStep(
    stepRunId: string,
    place: { cwd: string; projectId: string | null },
    tools: ReadonlyMap<string, McpStepGrant>,
  ): Promise<Map<string, McpStepServerState>> {
    const own =
      place.projectId === null
        ? []
        : await this.store.files(place.projectId).list();
    const everywhere = await this.store.files(null).list();
    const off = new Set(
      place.projectId === null
        ? []
        : await this.projects.mcpRegistryDisabled(place.projectId),
    );
    const servers = new Map<string, string | null>();
    const states = new Map<string, McpStepServerState>();
    await Promise.all(
      [...tools.keys()].map(async (name) => {
        const ofProject = own.find((stored) => stored.key === name);
        const stored = ofProject ?? everywhere.find(({ key }) => key === name);
        const projectId = ofProject === undefined ? null : place.projectId;
        if (stored === undefined) {
          states.set(name, { status: 'absent', detail: null, offered: false });
          return;
        }
        if (projectId === null && off.has(name)) {
          states.set(name, {
            status: 'disabled',
            detail: null,
            offered: false,
          });
          return;
        }
        let state = await this.runtime.stateOf(projectId, stored);
        if (isOfferedStatus(state.status)) {
          await this.runtime
            .check(projectId, name, place.cwd)
            .catch(() => undefined);
          state = await this.runtime.stateOf(projectId, stored);
        }
        const offered =
          isOfferedStatus(state.status) && state.status !== 'failed';
        states.set(name, {
          status: state.status,
          detail: state.detail,
          offered,
        });
        if (offered) {
          servers.set(name, projectId);
        }
      }),
    );
    this.steps.set(stepRunId, tools);
    this.remember(stepRunId, MCP_STEP_MEMBER, {
      cwd: place.cwd,
      servers,
      copiesOff: new Map(),
    });
    return states;
  }

  /** The registry servers a step of this project may name, a global one its project switched off left out. */
  async stepServerNames(projectId: string | null): Promise<string[]> {
    const own =
      projectId === null ? [] : await this.store.files(projectId).list();
    const off = new Set(
      projectId === null
        ? []
        : await this.projects.mcpRegistryDisabled(projectId),
    );
    const everywhere = (await this.store.files(null).list()).filter(
      ({ key }) => !off.has(key),
    );
    return [...new Set([...own, ...everywhere].map(({ key }) => key))];
  }

  /** The tools a running step may call on a server: null lists only, undefined is not a step's. */
  stepTools(stepRunId: string, name: string): McpStepGrant | undefined {
    return this.steps.get(stepRunId)?.get(name);
  }

  endStep(stepRunId: string): void {
    this.steps.delete(stepRunId);
    this.offered.delete(keyOf(stepRunId, MCP_STEP_MEMBER));
  }

  async forPlace(query: McpGatewayPlaceQuery): Promise<McpGatewayTurnServers> {
    const placed = await this.place(query, {
      duplicates: true,
      reach: null,
      home: null,
    });
    return {
      servers: [...placed.servers.keys()].sort(),
      cliOff: placed.cliOff,
      notes: placed.notes,
      duplicates: placed.duplicates,
    };
  }

  /**
   * The registry servers a turn in this place is offered, by name with the
   * project each resolves in, and the CLI copies it runs without. The two
   * sides are switched apart: a copy named in `movedFrom` and not set `on`
   * is off whether or not the Geniro server is given here (D13 aside — while
   * the Geniro copy is given but does not work through no choice of the
   * user's, the CLI copy stays on, and the turn is told). A copy is off only
   * while its CLI still defines it at the address it was named at. `reach`
   * (a turn, by its run) first reaches the servers {@link reachFirst} names,
   * and names a server it offers whose last connection in this launch failed.
   */
  private async place(
    query: McpGatewayPlaceQuery,
    options: {
      duplicates: boolean;
      reach: { runId: string } | null;
      home: RunHome | null;
    },
  ): Promise<{
    servers: Map<string, string | null>;
    cliOff: string[];
    copiesOff: Map<string, string[]>;
    notes: McpGatewayTurnNote[];
    duplicates: string[];
    sameServers: McpGatewaySameServer[];
  }> {
    const candidates = new Map<
      string,
      { projectId: string | null; stored: StoredMcpServer }
    >();
    const lists = await this.listsOf(query.projectId, options.home);
    for (const list of new Set([lists.everywhere, lists.project])) {
      for (const stored of await this.store.files(list).list()) {
        candidates.set(stored.key, { projectId: list, stored });
      }
    }
    const offPlace = (list: string | null, name: string): boolean => {
      const everywhere = isForEveryProject(list);
      return (
        query.memberDisabled.includes(
          mcpServerId(everywhere ? null : list, name),
        ) ||
        (everywhere && lists.off.has(name))
      );
    };
    const told = (
      list: string | null,
      note: Omit<McpGatewayTurnNote, 'project'>,
    ): Promise<McpGatewayTurnNote> =>
      withProject(
        this.projects,
        lists.elsewhere || isForEveryProject(list) ? null : list,
        note,
        projectNames,
      );
    if (options.reach !== null) {
      await this.reachFirst(query, options.reach.runId, candidates, offPlace);
    }
    const servers = new Map<string, string | null>();
    const switching: SwitchedCopy[] = [];
    const notes: McpGatewayTurnNote[] = [];
    const projectNames = new Map<string, string>();
    const working = new Map<string, string>();
    const linkedOn = new Map<string, string>();
    for (const [name, { projectId, stored }] of candidates) {
      const id = mcpServerId(projectId, name);
      const switchedOff = offPlace(projectId, name);
      if (
        options.reach === null &&
        !switchedOff &&
        (stored.value?.movedFrom?.length ?? 0) > 0
      ) {
        // A Move starts a check: the team's health names what it finds.
        await this.runtime.checkEnded(id);
      }
      const state = await this.runtime.stateOf(projectId, stored);
      const byUser = switchedOff || state.status === 'disabled';
      const offered = !byUser && isOfferedStatus(state.status);
      if (offered) {
        servers.set(name, projectId);
        if (stored.value !== null && state.status === 'ready') {
          working.set(discoveredKeyOf(stored.value), name);
        }
      }
      // A failure being tried again is not told yet: the turn keeps its last lists.
      const broken = !byUser && BROKEN.has(state.status) && !state.retrying;
      const reason = reasonOf(state);
      if (broken && !offered) {
        notes.push(await told(projectId, { server: name, copy: null, reason }));
      }
      const failedHere =
        options.reach !== null &&
        offered &&
        state.outcome?.ok === false &&
        !state.remembered &&
        !state.retrying;
      if (stored.value === null) {
        continue;
      }
      const identity = discoveredKeyOf(stored.value);
      for (const source of stored.value.movedFrom ?? []) {
        if (!sourceRunsHere(source, query)) {
          continue;
        }
        if (source.on === true) {
          if (offered && state.status === 'ready') {
            linkedOn.set(source.name, name);
          }
          continue;
        }
        if (byUser || (offered && switchesCliOff(state))) {
          switching.push({
            server: name,
            source,
            identity: source.match ?? identity,
          });
        } else if (broken) {
          notes.push(
            await told(projectId, { server: name, copy: source.name, reason }),
          );
        }
      }
      if (failedHere && !notes.some((note) => note.server === name)) {
        notes.push(await told(projectId, { server: name, copy: null, reason }));
      }
    }
    const copies = await this.copiesHere(
      query,
      switching,
      options.duplicates && working.size > 0,
    );
    const cliOff = new Set<string>();
    const copiesOff = new Map<string, string[]>();
    for (const { server, source, identity } of switching) {
      if (
        DECLARED.has(source.scope) ||
        copies.get(movedKey({ ...source, profile: query.configDir }))
          ?.identity === identity
      ) {
        cliOff.add(source.name);
        if (servers.has(server)) {
          copiesOff.set(server, [
            ...(copiesOff.get(server) ?? []),
            source.name,
          ]);
        }
      }
    }
    const same = new Map<string, Set<string>>();
    const besideServer = (server: string, copy: string): void => {
      same.set(server, (same.get(server) ?? new Set()).add(copy));
    };
    for (const [copy, server] of linkedOn) {
      besideServer(server, copy);
    }
    for (const copy of copies.values()) {
      const server = working.get(copy.identity);
      if (server !== undefined && !cliOff.has(copy.name)) {
        besideServer(server, copy.name);
      }
    }
    const sameServers = [...same]
      .map(([server, names]) => ({ server, copies: [...names].sort() }))
      .sort((a, b) => a.server.localeCompare(b.server));
    return {
      servers,
      cliOff: [...cliOff].sort(),
      copiesOff,
      notes: dedupeNotes(notes),
      duplicates: [
        ...new Set(sameServers.flatMap(({ copies }) => copies)),
      ].sort(),
      sameServers,
    };
  }

  private async listsOf(
    projectId: string | null,
    home: RunHome | null,
  ): Promise<TurnLists> {
    if (home !== null) {
      const everywhere = listOfMac(home.geniroId);
      return {
        everywhere,
        project: home.projectId ?? everywhere,
        off: new Set(),
        elsewhere: true,
      };
    }
    return {
      everywhere: null,
      project: projectId,
      off: new Set(
        projectId === null
          ? []
          : await this.projects.mcpRegistryDisabled(projectId),
      ),
      elsewhere: false,
    };
  }

  /**
   * Before the turn starts, reach each moved server whose CLI copy it would
   * load and that was not reached since this launch — the first turn after the
   * app starts again, or right after a Move — and try again each server whose
   * last connection failed: one that refused only while this run has not been
   * warned about it, one that gave no answer on every turn.
   * The turn waits no longer than {@link patienceFor} allows, counted from when
   * the check began, and {@link cliOffWaitMs} in all; a check not done by then
   * goes on behind it, and a later turn reads what it found.
   */
  private async reachFirst(
    query: McpGatewayPlaceQuery,
    runId: string,
    candidates: ReadonlyMap<
      string,
      { projectId: string | null; stored: StoredMcpServer }
    >,
    offPlace: (projectId: string | null, name: string) => boolean,
  ): Promise<void> {
    const until = Date.now() + this.cliOffWaitMs;
    const triedAgain = new Set<string>();
    // The second round tries again what the first one reached and failed.
    for (const round of [1, 2]) {
      const waits: Promise<void>[] = [];
      for (const [name, { projectId, stored }] of candidates) {
        const id = mcpServerId(projectId, name);
        if (triedAgain.has(id) || offPlace(projectId, name)) {
          continue;
        }
        const state = await this.runtime.stateOf(projectId, stored);
        if (connectionFailed(state)) {
          triedAgain.add(id);
          // A silent server costs a turn nothing, so every turn tries it again.
          if (
            !gotNoAnswer(state.outcome?.error ?? null) &&
            this.wasTold(runId, name, reasonOf(state))
          ) {
            continue;
          }
        } else if (
          round === 2 ||
          !isUnreached(state) ||
          !(stored.value?.movedFrom ?? []).some(
            (source) => source.on !== true && sourceRunsHere(source, query),
          )
        ) {
          continue;
        }
        const since = this.runtime.checkingSince(id);
        const check =
          since === undefined
            ? this.runtime
                .check(projectId, name, query.cwd)
                .catch(() => undefined)
            : this.runtime.checkEnded(id);
        waits.push(
          waitUntil(
            check,
            Math.min(until, (since ?? Date.now()) + this.patienceFor(state)),
          ),
        );
      }
      await Promise.all(waits);
    }
  }

  /** How long, from the start of its check, a turn waits on a server in this state. */
  private patienceFor(state: McpServerState): number {
    if (state.outcome === null) {
      return this.firstContactWaitMs;
    }
    return gotNoAnswer(state.outcome.error) ? 0 : this.cliOffWaitMs;
  }

  /** Whether a member of this run was already told this server fails this way. */
  private wasTold(runId: string, server: string, reason: string): boolean {
    const key = problemKey(server, reason);
    return [...(this.problems.get(runId)?.values() ?? [])].some((keys) =>
      keys.has(key),
    );
  }

  /** The servers this place's CLI profile defines now, read only when something hangs on it. */
  private async copiesHere(
    query: McpGatewayPlaceQuery,
    switching: readonly SwitchedCopy[],
    always: boolean,
  ): Promise<Map<string, { identity: string; name: string }>> {
    if (
      !always &&
      switching.every(({ source }) => DECLARED.has(source.scope))
    ) {
      return new Map();
    }
    const folders = [
      ...new Set(
        switching.flatMap(({ source }) =>
          source.folder === null || source.folder === undefined
            ? []
            : [source.folder],
        ),
      ),
    ];
    return this.discovery.copyIdentities(query.agent, query.configDir, folders);
  }

  /** The CLI's own copies this member's last turn ran without, for each server it was offered in their place. */
  copiesOff(runId: string, memberId: string): ReadonlyMap<string, string[]> {
    return this.offered.get(keyOf(runId, memberId))?.copiesOff ?? new Map();
  }

  /** The registry names this member's last turn was offered. */
  offeredNames(runId: string, memberId: string): string[] {
    return [
      ...(this.offered.get(keyOf(runId, memberId))?.servers.keys() ?? []),
    ];
  }

  /**
   * Run `work` on the named server for this member, or null when its turn was
   * not offered it.
   */
  async use<T>(
    runId: string,
    memberId: string,
    name: string,
    work: (client: Client, launch: McpServerLaunch) => Promise<T>,
  ): Promise<{ value: T; session?: McpSessionReading } | null> {
    const launch = await this.launchFor(runId, memberId, name);
    if (launch === null) {
      return null;
    }
    let generation: number | null = null;
    const value = await this.reach(name, launch, (client, served) => {
      generation = served;
      return work(client, launch);
    });
    if (launch.command === undefined || generation === null) {
      return { value };
    }
    const seenKey = `${keyOf(runId, memberId)}\u0000${name}`;
    const seen = this.sessionsSeen.get(seenKey);
    rememberBounded(this.sessionsSeen, seenKey, generation);
    return {
      value,
      session: {
        generation,
        changed: seen !== undefined && seen !== generation,
      },
    };
  }

  /**
   * The tools of an offered server, listed by `list` when it answers within
   * `waitMs` — or within {@link MCP_FIRST_LIST_WAIT_MS} once, when Geniro
   * knows no list of it. A server that answers later, cannot be reached, or
   * failed its last connection gets the list it gave last, across launches —
   * empty when it never gave one — at once, and the listing goes on behind the
   * answer, so a slow server never holds a CLI's start for long. A call to a
   * tool of a server that stopped answering is answered with the reason. Null
   * when the turn was not offered it.
   */
  tools(
    runId: string,
    memberId: string,
    name: string,
    list: (client: Client) => Promise<Tool[]>,
    waitMs = MCP_LIST_WAIT_MS,
  ): Promise<{ value: Tool[] } | null> {
    return this.listed(runId, memberId, name, 'tools', list, [], waitMs);
  }

  /**
   * Any other list a CLI asks for while it starts (prompts, resources), on the
   * same terms as {@link tools}; `kind` null (a later page) is never kept, and
   * `empty` stands in for a list never given.
   */
  list<T>(
    runId: string,
    memberId: string,
    name: string,
    kind: McpListKind | null,
    list: (client: Client) => Promise<T>,
    empty: T,
    waitMs = MCP_LIST_WAIT_MS,
  ): Promise<{ value: T } | null> {
    return this.listed(runId, memberId, name, kind, list, empty, waitMs);
  }

  private async listed<T>(
    runId: string,
    memberId: string,
    name: string,
    kind: McpListKind | null,
    list: (client: Client) => Promise<T>,
    empty: T,
    waitMs: number,
  ): Promise<{ value: T } | null> {
    const launch = await this.launchFor(runId, memberId, name);
    if (launch === null) {
      return null;
    }
    const last =
      kind === null ? null : (this.runtime.knownList(launch, kind) as T | null);
    const known = (): { value: T } => ({ value: last ?? empty });
    const kept =
      kind === null ? undefined : this.runtime.keptInFolder(launch, kind);
    if (kept !== undefined) {
      return { value: kept as T };
    }
    const listing = this.reach(name, launch, list, true).then((value) => {
      if (kind !== null) {
        this.runtime.rememberList(launch, kind, value);
      }
      return value;
    });
    // The pool records how the listing went; nobody waits on it past here.
    const behind = (): void => {
      listing.catch(() => undefined);
    };
    if (waitMs <= 0 || this.runtime.lastFailed(launch)) {
      behind();
      return known();
    }
    const wait = last === null ? this.firstWait(launch, waitMs) : waitMs;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<typeof LATE>((resolve) => {
      timer = setTimeout(() => resolve(LATE), wait);
    });
    try {
      const value = await Promise.race([listing, late]);
      if (value === LATE) {
        behind();
        return known();
      }
      return { value };
    } catch (error) {
      if (
        error instanceof McpServerUnreachableError ||
        error instanceof RateLimitedError
      ) {
        return known();
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /** What is left of this server's one long window, and never less than `waitMs`. */
  private firstWait(launch: McpServerLaunch, waitMs: number): number {
    const key = `${launch.id}\u0000${launch.definition}`;
    const now = Date.now();
    let deadline = this.firstWaits.get(key);
    if (deadline === undefined) {
      deadline = now + this.firstListWaitMs;
      this.firstWaits.set(key, deadline);
    }
    return Math.max(deadline - now, waitMs);
  }

  private async launchFor(
    runId: string,
    memberId: string,
    name: string,
  ): Promise<McpServerLaunch | null> {
    const offered = this.offered.get(keyOf(runId, memberId));
    if (offered === undefined || !offered.servers.has(name)) {
      return null;
    }
    return this.runtime.launch(
      offered.servers.get(name) ?? null,
      name,
      offered.cwd,
    );
  }

  private async reach<T>(
    name: string,
    launch: McpServerLaunch,
    work: (client: Client, generation: number) => Promise<T>,
    listOnly = false,
  ): Promise<T> {
    try {
      return await this.runtime.use(launch, work, {
        listOnly,
      });
    } catch (error) {
      if (serverUnreachable(error)) {
        throw new McpServerUnreachableError(name, connectionProblem(error), {
          cause: error,
        });
      }
      throw error;
    }
  }

  private remember(runId: string, memberId: string, offered: Offered): void {
    rememberBounded(this.offered, keyOf(runId, memberId), offered);
  }
}

/** A copy to switch off, the registry server it moved to, and the address it was named at. */
interface SwitchedCopy {
  server: string;
  source: McpMovedFrom;
  identity: string;
}

/** Copies the user tied to a server by hand: a CLI's plugin or account connector, matched by name alone. */
const DECLARED: ReadonlySet<McpMovedFrom['scope']> = new Set([
  'plugin',
  'connector',
]);

/** A Geniro server that does not work through no choice of the user's. */
const BROKEN: ReadonlySet<McpServerStatus> = new Set([
  'needs_sign_in',
  'keys_missing',
  'not_approved',
  'invalid',
  'failed',
]);

function statusWords(status: McpServerStatus): string {
  return status.replace(/_/g, ' ');
}

/** Why a server does not work, as a note says it. */
function reasonOf(state: Pick<McpServerState, 'status' | 'detail'>): string {
  return noteReason(state.detail ?? statusWords(state.status));
}

/** Wait for a check until `until`; one not done by then goes on without the caller. */
async function waitUntil(check: Promise<void>, until: number): Promise<void> {
  const left = until - Date.now();
  if (left <= 0) {
    return;
  }
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    check,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, left);
    }),
  ]);
  clearTimeout(timer);
}

/**
 * A note as a turn is told it: a project's own server names its project. The
 * project's name is read once per turn, through `names`; a global server's note
 * carries no project.
 */
async function withProject(
  projects: ProjectsService,
  projectId: string | null,
  note: Omit<McpGatewayTurnNote, 'project'>,
  names: Map<string, string>,
): Promise<McpGatewayTurnNote> {
  if (projectId === null) {
    return note;
  }
  let name = names.get(projectId);
  if (name === undefined) {
    name = (await projects.get(projectId)).name;
    names.set(projectId, name);
  }
  return { ...note, project: { id: projectId, name } };
}

/** One note per server and copy. */
function dedupeNotes(
  notes: readonly McpGatewayTurnNote[],
): McpGatewayTurnNote[] {
  const seen = new Set<string>();
  return notes.filter((note) => {
    const key = `${note.server}\u0000${note.copy ?? ''}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/** One key per problem a turn's notes name: the server and the reason it does not work. */
function problemKeys(
  notes: readonly McpGatewayTurnNote[],
): ReadonlySet<string> {
  return new Set(notes.map((note) => problemKey(note.server, note.reason)));
}

function problemKey(server: string, reason: string): string {
  return JSON.stringify([server, reason]);
}

/** Sets `key` as the newest entry of a map kept at `REMEMBERED_LIMIT`, dropping the oldest. */
function rememberBounded<V>(map: Map<string, V>, key: string, value: V): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > REMEMBERED_LIMIT) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    map.delete(oldest);
  }
}

function keyOf(runId: string, memberId: string): string {
  return `${runId}\u0000${memberId}`;
}

/**
 * Whether a moved source is the copy this turn's CLI would load: same CLI, same
 * profile, and — for a folder's own server — a turn inside that folder.
 */
function sourceRunsHere(
  source: McpMovedFrom,
  query: McpGatewayPlaceQuery,
): boolean {
  if (source.cli !== query.agent) {
    return false;
  }
  if (samePath(source.profile, query.configDir) === false) {
    return false;
  }
  const folder = source.folder ?? null;
  if (folder === null) {
    return true;
  }
  const cwd = canonical(query.cwd);
  const root = canonical(folder);
  return cwd === root || cwd.startsWith(root + sep);
}

function samePath(a: string | null, b: string | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return canonical(a) === canonical(b);
}

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}
