import { EntityManager } from '@mikro-orm/sqlite';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConflictException } from '@packages/common';
import { ZodError } from 'zod';

import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { librarySlugOf } from '../../agents/utils/run-kind';
import type {
  SyncAnswer,
  SyncedMachine,
  SyncedPart,
} from '../../machines/adapters/synced-part';
import {
  MachineClient,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import {
  MachineLinks,
  type OpenLink,
} from '../../machines/services/machine-links.service';
import { machineLocation } from '../../machines/utils/machine-location';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Run } from '../../runs/entity/run.entity';

export const SYNCED_PARTS = Symbol('SYNCED_PARTS');

/** Changes come in bursts: one look serves them. */
const SOON_MS = 1_000;
/** Everything is told of as it happens; this is for what was missed. */
const LOOK_AGAIN_MS = 10 * 60_000;
/** A chat does not wait longer for a machine that takes its time. */
const START_WAITS_MS = 20_000;
const REQUEST_TIMEOUT_MS = 60_000;
/** A look that gave something looks once more at what came of it. */
const LOOKS_AT_MOST = 3;

/** Whose places a chat about to start needs there; a row of it is not written yet. */
export interface StartingPlace {
  projectId: string | null;
  teamSlug: string | null;
}

/** How one line of a machine's setup stands. */
export interface SyncLine {
  /** The id of its first part. */
  id: string;
  title: string;
  state: 'waiting' | 'working' | 'done' | 'failed';
  /** What is there. */
  holds: string[];
  stayed: string[];
  problem: string | null;
}

type PartState = Pick<SyncLine, 'state' | 'problem' | 'stayed'> & {
  holds: string | null;
};

interface Round {
  promise: Promise<void>;
}

interface Machine {
  /** The connection its parts were last looked at over. */
  session: string | null;
  states: Map<string, PartState>;
  starting: Set<StartingPlace>;
  running: Round | null;
  /** Asked for while one runs: it may have passed what changed since. */
  next: Round | null;
  /** The parts the next look is for, by id. */
  due: Set<string>;
  soon: NodeJS.Timeout | null;
  /** For what was given there and ends by itself, by part. */
  later: Map<string, NodeJS.Timeout>;
  /** By part, over which connection and as of which change here the machine was found to have it all. */
  told: Map<string, string>;
  /** By part, the look at it that is on its way: what an older one gives never lands on top of a newer one's. */
  looking: Map<string, Promise<unknown>>;
}

/**
 * Keeps what the user has on this Mac in step with every machine its chats run
 * on: memory, knowledge, MCP servers, the rules of the CLIs. It knows the
 * order and no part by name. Nothing is remembered of a machine but how it
 * went: what it has is asked each time.
 */
@Injectable()
export class MachineSync implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MachineSync.name);
  private readonly machines = new Map<string, Machine>();
  private readonly listeners = new Set<() => void>();
  private readonly stops: (() => void)[] = [];
  /** How often each part changed here since the start. */
  private readonly changes = new Map<string, number>();
  /** What the listeners last heard: most looks change nothing. */
  private said = '';

  constructor(
    private readonly em: EntityManager,
    private readonly links: MachineLinks,
    private readonly client: MachineClient,
    private readonly profile: ProfileIdentityService,
    private readonly projects: ProjectDao,
    @Inject(SYNCED_PARTS)
    private readonly parts: readonly SyncedPart<unknown, unknown>[],
  ) {}

  onApplicationBootstrap(): void {
    this.stops.push(
      this.links.onChanged(() => this.linksChanged()),
      ...this.parts.map((part) =>
        part.onChanged(() => {
          this.changes.set(part.id, this.changesOf(part.id) + 1);
          this.changedHere([part.id]);
        }),
      ),
    );
    const timer = setInterval(() => this.changedHere(), LOOK_AGAIN_MS);
    timer.unref();
    this.stops.push(() => clearInterval(timer));
  }

  onModuleDestroy(): void {
    for (const stop of this.stops) {
      stop();
    }
    for (const machine of this.machines.values()) {
      stopWaiting(machine);
    }
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The machine says a chat there wrote something of the Mac `home`. */
  async changedThere(machineId: string, home: string): Promise<void> {
    if (home === (await this.profile.ownId())) {
      this.soon(machineId);
    }
  }

  linesOf(machineId: string): SyncLine[] {
    const states = this.machines.get(machineId)?.states;
    const lines = new Map<string, SyncLine>();
    for (const { id, title } of this.parts) {
      const state = states?.get(id);
      if (state === undefined) {
        continue;
      }
      const line = lines.get(title);
      lines.set(title, {
        id: line?.id ?? id,
        title,
        state: worse(line?.state, state.state),
        holds: [
          ...(line?.holds ?? []),
          ...(state.holds === null ? [] : [state.holds]),
        ],
        stayed: [...(line?.stayed ?? []), ...state.stayed],
        problem: line?.problem ?? state.problem,
      });
    }
    return [...lines.values()];
  }

  /** Looks now, whether or not anything is known to have changed. */
  again(machineId: string): Promise<void> {
    const link = this.links.open(machineId);
    return link === null ? Promise.resolve() : this.round(link);
  }

  /** Looks a moment later, once for all that is told of meanwhile. */
  soon(machineId: string, parts = this.ids()): void {
    const machine = this.machines.get(machineId);
    if (machine === undefined) {
      return;
    }
    parts.forEach((id) => machine.due.add(id));
    machine.soon ??= setTimeout(() => {
      machine.soon = null;
      const link = this.links.open(machineId);
      if (link !== null) {
        void this.round(link, []);
      }
    }, SOON_MS);
    machine.soon.unref();
  }

  /**
   * Before a chat starts there: the machine has what this Mac has now, for the
   * places of that chat too. A machine that cannot be brought in step does not
   * keep the chat from starting: `lacking` names what is not there in full, for
   * the chat to say. `end` ends the start's own claim on the places.
   */
  async inStep(
    link: OpenLink,
    place: StartingPlace,
  ): Promise<{ lacking: string[]; end: () => void }> {
    const { starting } = this.machineOf(link.id);
    starting.add(place);
    // What it was told before this place was known says nothing of it.
    for (const part of this.parts) {
      if (part.mustHold) {
        this.changes.set(part.id, this.changesOf(part.id) + 1);
      }
    }
    let timer: NodeJS.Timeout | undefined;
    let isOver = false;
    await Promise.race([
      this.round(link).then(() => {
        isOver = true;
      }),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, START_WAITS_MS);
      }),
    ]);
    clearTimeout(timer);
    await this.hold(link).catch((error: unknown) => {
      starting.delete(place);
      throw error;
    });
    return {
      lacking: this.linesOf(link.id).flatMap(({ title, state }) =>
        isOver && state === 'done' ? [] : [title],
      ),
      end: () => starting.delete(place),
    };
  }

  /**
   * Before this Mac begins a turn there: what the user forbade here is
   * forbidden there. Refuses when that cannot be brought about.
   */
  async hold(link: OpenLink): Promise<void> {
    const machine = this.machineOf(link.id);
    for (const part of this.parts) {
      if (part.mustHold && !this.isTold(machine, link, part.id)) {
        await this.lookAt(
          part,
          link,
          await this.profile.ownId(),
          await this.describe(link, machine),
          machine,
        ).catch(() => null);
        if (!this.isTold(machine, link, part.id)) {
          throw new ConflictException(
            'MACHINE_RULES_NOT_THERE',
            `${link.name} could not be told what you switched off here, so nothing was sent to it. Try again in a moment.`,
          );
        }
      }
    }
  }

  private isTold({ told }: Machine, link: OpenLink, partId: string): boolean {
    return told.get(partId) === this.standing(link, partId);
  }

  private standing({ session }: OpenLink, partId: string): string {
    return `${session} ${this.changesOf(partId)}`;
  }

  private changesOf(partId: string): number {
    return this.changes.get(partId) ?? 0;
  }

  private linksChanged(): void {
    const known = new Set(this.links.all().map(({ id }) => id));
    for (const [id, machine] of this.machines) {
      if (!known.has(id)) {
        stopWaiting(machine);
        this.machines.delete(id);
      }
    }
    for (const id of known) {
      const link = this.links.open(id);
      if (link !== null && this.machineOf(id).session !== link.session) {
        this.machineOf(id).session = link.session;
        void this.round(link);
      }
    }
  }

  private changedHere(parts = this.ids()): void {
    for (const id of this.machines.keys()) {
      this.soon(id, parts);
    }
  }

  private ids(): string[] {
    return this.parts.map(({ id }) => id);
  }

  private machineOf(machineId: string): Machine {
    const known = this.machines.get(machineId);
    if (known !== undefined) {
      return known;
    }
    const machine: Machine = {
      session: null,
      states: new Map(),
      starting: new Set(),
      running: null,
      next: null,
      due: new Set(),
      soon: null,
      later: new Map(),
      told: new Map(),
      looking: new Map(),
    };
    this.machines.set(machineId, machine);
    return machine;
  }

  /** One round that begins after this call, for these parts and those due; never rejects. */
  private round(link: OpenLink, parts = this.ids()): Promise<void> {
    const machine = this.machineOf(link.id);
    parts.forEach((id) => machine.due.add(id));
    if (machine.running === null) {
      const running = {
        promise: this.look(link, machine).finally(() => {
          machine.running = null;
          this.announce();
        }),
      };
      machine.running = running;
      this.announce();
      return running.promise;
    }
    machine.next ??= {
      promise: machine.running.promise.then(() => {
        machine.next = null;
        const now = this.links.open(link.id);
        return now === null ? undefined : this.round(now, []);
      }),
    };
    return machine.next.promise;
  }

  private async look(link: OpenLink, machine: Machine): Promise<void> {
    const { states, due } = machine;
    machine.due = new Set();
    for (const { id } of this.parts) {
      if (!states.has(id)) {
        states.set(id, NOT_YET);
      }
    }
    try {
      const home = await this.profile.ownId();
      const about = await this.describe(link, machine);
      for (const part of this.parts) {
        if (due.has(part.id)) {
          const again = await this.lookAt(part, link, home, about, machine);
          this.lookAgainAt(again, part.id, link.id, machine);
        }
      }
    } catch (error) {
      this.logger.warn(`a machine was not looked at: ${wordsOf(error)}`);
    }
  }

  private lookAt(
    part: SyncedPart<unknown, unknown>,
    link: OpenLink,
    home: string,
    about: SyncedMachine,
    machine: Machine,
  ): Promise<number | null> {
    const { looking } = machine;
    const look = (): Promise<number | null> =>
      this.lookNow(part, link, home, about, machine);
    const mine = (looking.get(part.id) ?? Promise.resolve()).then(look, look);
    looking.set(part.id, mine);
    return mine;
  }

  private async lookNow(
    part: SyncedPart<unknown, unknown>,
    link: OpenLink,
    home: string,
    known: SyncedMachine,
    machine: Machine,
  ): Promise<number | null> {
    const { states, told } = machine;
    const standing = this.standing(link, part.id);
    // Read after `standing`: a place that came meanwhile is told of too, or told anew.
    const about = part.mustHold ? await this.describe(link, machine) : known;
    const before = states.get(part.id) ?? NOT_YET;
    if (before.state !== 'done') {
      states.set(part.id, { ...before, state: 'working' });
      this.announce();
    }
    let next: number | null = null;
    const path = `/v1/machine-sync/homes/${home}/${part.id}`;
    try {
      let answer: SyncAnswer<unknown>;
      let looks = 0;
      do {
        const there = part.thereSchema.parse(
          await this.client.json(link, {
            method: 'GET',
            path,
            guest: false,
            timeoutMs: REQUEST_TIMEOUT_MS,
          }),
        );
        answer = await part.answer(there, about);
        for (const given of answer.gives) {
          await this.client.json(link, {
            method: 'PUT',
            path,
            body: { given },
            guest: false,
            timeoutMs: REQUEST_TIMEOUT_MS,
          });
        }
        looks += 1;
      } while (answer.gives.length > 0 && looks < LOOKS_AT_MOST);
      const isDone = answer.gives.length === 0;
      if (isDone) {
        told.set(part.id, standing);
      }
      next = answer.again ?? (isDone ? null : Date.now() + SOON_MS);
      states.set(part.id, {
        state: isDone ? 'done' : 'working',
        holds: answer.holds,
        stayed: [...answer.stayed],
        problem: null,
      });
    } catch (error) {
      if (this.links.open(link.id) === null) {
        states.set(part.id, { ...before, state: 'waiting' });
        throw error;
      }
      this.logger.warn(`${part.id} is not in step: ${wordsOf(error)}`);
      states.set(part.id, {
        ...before,
        state: 'failed',
        problem: problemOf(error),
      });
    }
    this.announce();
    return next;
  }

  private lookAgainAt(
    at: number | null,
    partId: string,
    machineId: string,
    { later }: Machine,
  ): void {
    clearTimeout(later.get(partId));
    later.delete(partId);
    if (at !== null) {
      const wait = Math.min(Math.max(at - Date.now(), 0), LOOK_AGAIN_MS);
      const timer = setTimeout(() => this.soon(machineId, [partId]), wait);
      later.set(partId, timer.unref());
    }
  }

  private async describe(
    { id, geniroId, name }: OpenLink,
    { starting }: Machine,
  ): Promise<SyncedMachine> {
    const em = this.em.fork();
    const runs = await em.find(
      Run,
      { location: machineLocation(id) },
      { fields: ['projectId', 'teamId', 'archivedAt'], filters: false },
    );
    const known = [
      ...runs.map(({ projectId, teamId, archivedAt }) => ({
        projectId,
        teamSlug: librarySlugOf(teamId),
        isOpen: archivedAt === null,
      })),
      ...[...starting].map((place) => ({ ...place, isOpen: true })),
    ];
    const places = known.filter(({ isOpen }) => isOpen);
    const projectIds = new Set(places.map(({ projectId }) => projectId));
    const teams = new Set(places.map(({ teamSlug }) => teamSlug));
    return {
      id,
      geniroId,
      name,
      projects: (await this.projects.listRefs(em))
        .filter((project) => projectIds.has(project.id))
        .map((project) => ({ id: project.id, name: project.name }))
        .toSorted((a, b) => a.id.localeCompare(b.id)),
      teams: [...teams].filter((slug) => slug !== null).toSorted(),
      known: {
        projectIds: [
          ...new Set(known.flatMap(({ projectId }) => projectId ?? [])),
        ],
        teams: [...new Set(known.flatMap(({ teamSlug }) => teamSlug ?? []))],
      },
      chats: places.length,
    };
  }

  private announce(): void {
    const now = JSON.stringify(
      [...this.machines.keys()].map((id) => [id, this.linesOf(id)]),
    );
    if (now === this.said) {
      return;
    }
    this.said = now;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

function stopWaiting({ soon, later }: Machine): void {
  for (const timer of [soon, ...later.values()]) {
    clearTimeout(timer ?? undefined);
  }
}

const NOT_YET: PartState = {
  state: 'waiting',
  holds: null,
  stayed: [],
  problem: null,
};

const ORDER = ['done', 'waiting', 'working', 'failed'] as const;

function worse(
  a: SyncLine['state'] | undefined,
  b: SyncLine['state'],
): SyncLine['state'] {
  return a === undefined || ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a;
}

/** What the user can do about a part that failed. */
function problemOf(error: unknown): string {
  if (error instanceof ZodError) {
    return 'This Mac does not understand what Geniro on this server answered. Update both to the same version, then try again.';
  }
  if (!(error instanceof MachineRefusal)) {
    return wordsOf(error);
  }
  if (error.status === 404) {
    return 'Geniro on this server is older and does not take it yet.';
  }
  if (error.code === 'SYNC_GIVEN_UNKNOWN') {
    return `Geniro on this server does not know something this Mac sent. Update both to the same version, then try again. It said: ${error.message}`;
  }
  return error.status < 500
    ? error.message
    : 'Geniro on this server failed to take it. Try again. If it stays, the reason is in its log there: sudo journalctl -u geniro -n 50';
}

function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
