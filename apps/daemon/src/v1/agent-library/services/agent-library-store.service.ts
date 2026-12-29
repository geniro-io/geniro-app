import { lstat, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  InternalException,
  NotFoundException,
} from '@packages/common';

import { environment } from '../../../environments';
import {
  type FileWrite,
  recoverFilesTogether,
  type TogetherOptions,
  writeFilesTogether,
} from '../../../utils/write-files-together';
import { SINGLE_AGENT_NODE } from '../../agents/chat.types';
import { moveTeamToBackups } from '../../teams/utils/team-backup';
import { teamFileHash } from '../../teams/utils/team-hash';
import { withForAgent } from '../../teams/utils/team-overlay';
import {
  AGENT_SUFFIX,
  type AgentDefinition,
  AGENTS_DIR_NAME,
  type CreateSavedAgent,
  isBasedAgent,
  SAVED_AGENT_ID_RE,
  type SavedAgentList,
  type SavedAgentWire,
  type SaveSavedAgent,
  type UnreadableAgent,
} from '../agent-library.types';
import { type BrokenFile, KnownPlaces } from '../utils/known-places';
import { libraryLock } from '../utils/library-lock';
import {
  basedOnIt,
  baseRefusal,
  brokenEntry,
  elsewhereRefusal,
  type LibraryEntry,
  type LibraryLookup,
  type LibraryRefusal,
  lookUp,
  namesOf,
  placeRefusal,
  visibleIn,
} from '../utils/library-scope';
import { agentPartOf, basedAgent, entryOf } from '../utils/saved-agent-resolve';
import { parseAgentYaml, serializeAgentYaml } from '../utils/saved-agent-yaml';
import { AgentLibraryEventBus } from './agent-library-events.bus';

export interface StoredAgent {
  id: string;
  definition: AgentDefinition;
  source: string;
}

/** Every agent file as read at one moment. */
export interface AgentFiles {
  agents: Map<string, StoredAgent>;
  unreadable: UnreadableAgent[];
  /** The unreadable ones, as far as their files still say or said when they last loaded. */
  broken: LibraryEntry[];
}

export interface AgentLibraryOptions {
  /** Test seam; default `<userData>/agents`. */
  agentsDir?: string;
}

/**
 * The saved agents: `*.agent.yaml` files under the userData dir, the one
 * source of truth. An agent based on another keeps only its differences; its
 * base is laid under them on every read.
 */
@Injectable()
export class AgentLibraryStore {
  readonly directory: string;
  private readonly logger = new Logger(AgentLibraryStore.name);
  private readonly journal: string;
  private readonly places: KnownPlaces;
  private seen = new Map<string, string>();
  private recovery: Promise<void> | null = null;
  /** The note of the change {@link recover} took the files of back. */
  private interrupted: string | null = null;

  constructor(
    options: AgentLibraryOptions = {},
    private readonly events?: AgentLibraryEventBus,
  ) {
    this.directory =
      options.agentsDir ?? join(environment.userDataDir, AGENTS_DIR_NAME);
    this.journal = join(this.directory, '.writing.json');
    this.places = new KnownPlaces(join(this.directory, '.places.json'));
  }

  /**
   * Take back a change of either library a stop cut off, before anything reads
   * or writes them. One that cannot be put back is tried again by the next
   * write, which it refuses.
   */
  async recover(): Promise<void> {
    this.recovery ??= this.takeBackInterrupted().catch((error: unknown) => {
      this.recovery = null;
      this.logger.error(
        `an unfinished change of the library stays: ${messageOf(error)}`,
      );
      throw new InternalException(
        'LIBRARY_UNFINISHED',
        'An earlier change of your agents and teams was cut off and could not be taken back',
      );
    });
    return this.recovery;
  }

  /** Clean up what a change a stop cut off did beside its files. Cut off itself, it is done again on the next launch. */
  async settleInterrupted(
    cleanUp: (note: string) => Promise<void>,
  ): Promise<void> {
    await this.recover();
    if (this.interrupted !== null) {
      await cleanUp(this.interrupted);
      await rm(this.journal, { force: true });
      this.interrupted = null;
    }
  }

  private async takeBackInterrupted(): Promise<void> {
    const taken = await recoverFilesTogether(this.journal);
    if (taken === null) {
      return;
    }
    this.logger.warn(
      `took back an unfinished change of the library${taken.kept.length === 0 ? '' : `, all but what was written since: ${taken.kept.join(', ')}`}`,
    );
    this.interrupted = taken.note;
  }

  pathOf(id: string): string {
    if (!SAVED_AGENT_ID_RE.test(id)) {
      throw notFound(id);
    }
    return join(this.directory, `${id}${AGENT_SUFFIX}`);
  }

  async files(): Promise<AgentFiles> {
    await this.recover().catch(() => undefined);
    const agents = new Map<string, StoredAgent>();
    const unreadable: UnreadableAgent[] = [];
    const broken: BrokenFile[] = [];
    for (const id of await this.ids()) {
      let source: string | null = null;
      try {
        source = await readFile(this.pathOf(id), 'utf8');
        agents.set(id, { id, definition: parseAgentYaml(source), source });
      } catch (error) {
        // A link to a file that is gone still holds its name.
        if (
          (error as NodeJS.ErrnoException).code !== 'ENOENT' ||
          (await this.exists(id))
        ) {
          unreadable.push({
            id,
            path: this.pathOf(id),
            reason: messageOf(error),
          });
          broken.push({
            id,
            said: source === null ? null : brokenEntry(id, source),
          });
        }
      }
    }
    return {
      agents,
      unreadable,
      broken: await this.places.settle(
        [...agents.values()].map(({ id, definition }) =>
          entryOf(id, definition),
        ),
        broken,
      ),
    };
  }

  async list(): Promise<SavedAgentList> {
    const files = await this.files();
    const agents: SavedAgentWire[] = [];
    const unreadable = [...files.unreadable];
    for (const id of files.agents.keys()) {
      try {
        agents.push(this.wireOf(files, id));
      } catch (error) {
        unreadable.push({
          id,
          path: this.pathOf(id),
          reason: messageOf(error),
        });
      }
    }
    return {
      agents: agents.sort((a, b) => a.agent.name.localeCompare(b.agent.name)),
      unreadable,
    };
  }

  async get(id: string): Promise<SavedAgentWire> {
    return this.wireOf(await this.files(), id);
  }

  /** What `id` is with its base applied. Refuses `AGENT_NOT_FOUND`, `AGENT_YAML_INVALID`, `AGENT_BASE_UNREADABLE` and `BASE_ELSEWHERE`. */
  wireOf(files: AgentFiles, id: string): SavedAgentWire {
    const stored = files.agents.get(id);
    if (stored === undefined) {
      const broken = files.unreadable.find((entry) => entry.id === id);
      if (broken !== undefined) {
        throw new BadRequestException(
          'AGENT_YAML_INVALID',
          `The file of agent '${id}' cannot be read: ${broken.reason}`,
        );
      }
      throw notFound(id);
    }
    const { definition } = stored;
    if (!isBasedAgent(definition)) {
      return {
        id,
        hash: teamFileHash(stored.source),
        projectId: definition.project ?? null,
        basedOn: null,
        insteadOf: definition.insteadOf ?? null,
        callable: definition.callable ?? false,
        location: definition.location ?? null,
        agent: agentPartOf(definition),
        changes: null,
        settingsAsleep: false,
      };
    }
    const base = files.agents.get(definition.basedOn);
    if (base === undefined || isBasedAgent(base.definition)) {
      throw new BadRequestException(
        'AGENT_BASE_UNREADABLE',
        `${definition.name} is based on '${definition.basedOn}', whose file ${baseFault(files, definition.basedOn)}`,
      );
    }
    this.refuse(
      elsewhereRefusal(
        entryOf(base.id, base.definition),
        definition.project ?? null,
      ),
    );
    const laid = basedAgent(
      agentPartOf(base.definition),
      definition.name,
      definition.changes,
    );
    return {
      id,
      hash: teamFileHash(`${stored.source}\0${base.source}`),
      projectId: definition.project ?? null,
      basedOn: definition.basedOn,
      insteadOf: null,
      callable:
        definition.changes.callable ?? base.definition.callable ?? false,
      location:
        definition.changes.location === undefined
          ? (base.definition.location ?? null)
          : definition.changes.location,
      agent: laid.agent,
      changes: definition.changes,
      settingsAsleep: laid.settingsAsleep,
    };
  }

  entriesOf(files: AgentFiles): LibraryEntry[] {
    return [...files.agents.values()]
      .map(({ id, definition }) => entryOf(id, definition))
      .concat(files.broken);
  }

  /** The agents a chat, a card or a list in `projectId` may take. */
  async visibleIn(projectId: string | null): Promise<SavedAgentWire[]> {
    const files = await this.files();
    const { agents } = await this.list();
    const shown = new Set(
      visibleIn(this.entriesOf(files), projectId).map((entry) => entry.id),
    );
    return agents.filter((agent) => shown.has(agent.id));
  }

  /** What the name `id` means in `projectId`; `preferred` is the project's own agent. */
  async lookUp(
    id: string,
    projectId: string | null,
    preferred: string | null,
  ): Promise<LibraryLookup> {
    const files = await this.files();
    return lookUp(this.entriesOf(files), id, projectId, preferred);
  }

  create(input: CreateSavedAgent): Promise<SavedAgentWire> {
    return libraryLock.run(async () => {
      const files = await this.files();
      const projectId = input.projectId ?? null;
      const definition = definitionOf(input, projectId);
      this.refuse(
        isBasedAgent(definition)
          ? baseRefusal(this.entriesOf(files), {
              id: null,
              basedOn: definition.basedOn,
              projectId,
            })
          : null,
      );
      const id = this.freeId(files, definition.name);
      await this.commit([
        { path: this.pathOf(id), content: serializeAgentYaml(definition) },
      ]);
      return this.get(id);
    });
  }

  save(id: string, input: SaveSavedAgent): Promise<SavedAgentWire> {
    return libraryLock.run(async () => {
      const files = await this.files();
      const before = this.wireOf(files, id);
      if (input.baseHash !== undefined && input.baseHash !== before.hash) {
        throw new ConflictException(
          'AGENT_CHANGED',
          `${before.agent.name} changed since this copy was read — reload it before saving`,
        );
      }
      const stored = files.agents.get(id)!;
      const projectId =
        input.projectId === undefined ? before.projectId : input.projectId;
      const entries = this.entriesOf(files);
      if (projectId !== before.projectId) {
        this.refuse(placeRefusal(entries, id, projectId));
        if (before.basedOn !== null) {
          this.refuse(
            baseRefusal(entries, { id, basedOn: before.basedOn, projectId }),
          );
        }
      }
      const definition = savedDefinition(stored.definition, input, projectId);
      if (isBasedAgent(definition) && isBasedAgent(stored.definition)) {
        definition.changes = withForAgent(
          definition.changes,
          stored.definition.changes,
          this.wireOf(files, definition.basedOn).agent.agent,
        );
      }
      await this.commit([
        {
          path: this.pathOf(id),
          content: serializeAgentYaml(definition, stored.source),
        },
      ]);
      return this.get(id);
    });
  }

  /** Give an agent based on another everything it runs with now, and its old base's place in its own project. */
  makeIndependent(id: string): Promise<SavedAgentWire> {
    return libraryLock.run(async () => {
      const files = await this.files();
      const wire = this.wireOf(files, id);
      if (wire.basedOn === null) {
        return wire;
      }
      const definition: AgentDefinition = {
        ...wire.agent,
        ...(wire.projectId === null
          ? {}
          : { project: wire.projectId, insteadOf: wire.basedOn }),
        ...(wire.callable ? { callable: true } : {}),
        ...(wire.location === null ? {} : { location: wire.location }),
      };
      await this.commit([
        { path: this.pathOf(id), content: serializeAgentYaml(definition) },
      ]);
      return this.get(id);
    });
  }

  /** Take an agent's file into `agents/.backups/`; the caller has checked nobody uses it. */
  remove(id: string): Promise<void> {
    return libraryLock.run(async () => {
      const files = await this.files();
      if (!files.agents.has(id)) {
        if (!files.unreadable.some((entry) => entry.id === id)) {
          throw notFound(id);
        }
      }
      const based = basedOnIt(this.entriesOf(files), id);
      if (based.length > 0) {
        throw new ConflictException(
          'AGENT_HAS_BASED',
          `${namesOf(based)} ${based.length === 1 ? 'is' : 'are'} based on it`,
        );
      }
      await moveTeamToBackups(this.directory, id, this.pathOf(id));
      await this.announce([id]);
    });
  }

  /** Move a deleted project's agents to the backups. Only under the library lock. */
  async retireProject(projectId: string): Promise<string[]> {
    const gone = this.entriesOf(await this.files())
      .filter((entry) => entry.projectId === projectId)
      .map((entry) => entry.id);
    for (const id of gone) {
      await moveTeamToBackups(this.directory, id, this.pathOf(id));
    }
    await this.announce(gone);
    return gone;
  }

  /** Write files of both libraries as one change, then say which agents moved. Only under the library lock. */
  async commit(
    writes: readonly FileWrite[],
    options: Omit<TogetherOptions, 'journal'> = {},
  ): Promise<void> {
    await this.recover();
    try {
      await writeFilesTogether(writes, { ...options, journal: this.journal });
    } catch (error) {
      // What could not be put back is still in the journal.
      this.recovery = null;
      throw error;
    }
    await this.announce(
      writes
        .filter(({ path }) => path.endsWith(AGENT_SUFFIX))
        .map(({ path }) =>
          path.slice(this.directory.length + 1, -AGENT_SUFFIX.length),
        ),
    );
  }

  freeId(
    files: AgentFiles,
    name: string,
    taken: ReadonlySet<string> = new Set(),
  ): string {
    const base =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64) || 'agent';
    // A chat's own agent answers to that id in every run.
    const held = new Set(
      [
        SINGLE_AGENT_NODE,
        ...files.agents.keys(),
        ...files.unreadable.map((entry) => entry.id),
        ...taken,
      ].map((id) => id.toLowerCase()),
    );
    for (let attempt = 1; ; attempt += 1) {
      const id = attempt === 1 ? base : `${base}-${attempt}`;
      if (!held.has(id)) {
        return id;
      }
    }
  }

  private async exists(id: string): Promise<boolean> {
    return lstat(this.pathOf(id)).then(
      () => true,
      () => false,
    );
  }

  private async ids(): Promise<string[]> {
    const names = await readdir(this.directory).catch(
      (error: unknown): string[] => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return [];
        }
        throw error;
      },
    );
    return names
      .filter((name) => name.endsWith(AGENT_SUFFIX))
      .map((name) => name.slice(0, -AGENT_SUFFIX.length))
      .filter((id) => SAVED_AGENT_ID_RE.test(id))
      .sort();
  }

  private refuse(refusal: LibraryRefusal | null): void {
    if (refusal !== null) {
      throw new BadRequestException(refusal.code, sentence(refusal.message));
    }
  }

  private async signature(id: string): Promise<string | null> {
    try {
      const { ino, size, mtimeMs } = await stat(this.pathOf(id));
      return `${ino}:${size}:${mtimeMs}`;
    } catch {
      return null;
    }
  }

  private async announce(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      const signature = await this.signature(id);
      if (signature === null) {
        this.seen.delete(id);
      } else {
        this.seen.set(id, signature);
      }
      this.events?.publish({ id });
    }
  }

  async noteFiles(): Promise<void> {
    this.seen = await this.signatures();
  }

  /** Announce every file written or removed outside the app since the last look. */
  async announceOutsideChanges(): Promise<void> {
    const now = await this.signatures();
    const before = this.seen;
    this.seen = now;
    for (const id of new Set([...before.keys(), ...now.keys()])) {
      if (before.get(id) !== now.get(id)) {
        this.events?.publish({ id });
      }
    }
  }

  private async signatures(): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (const id of await this.ids()) {
      const signature = await this.signature(id);
      if (signature !== null) {
        found.set(id, signature);
      }
    }
    return found;
  }
}

function definitionOf(
  input: CreateSavedAgent,
  projectId: string | null,
): AgentDefinition {
  const place = projectId === null ? {} : { project: projectId };
  if (input.basedOn !== undefined) {
    if (input.name === undefined || input.agent !== undefined) {
      throw new BadRequestException(
        'AGENT_INVALID',
        'An agent based on another takes a name and no settings of its own yet',
      );
    }
    return { name: input.name, ...place, basedOn: input.basedOn, changes: {} };
  }
  if (input.agent === undefined) {
    throw new BadRequestException('AGENT_INVALID', 'Name the agent to save');
  }
  return {
    ...input.agent,
    ...place,
    ...(input.callable === true ? { callable: true } : {}),
    ...(input.location ? { location: input.location } : {}),
  };
}

function savedDefinition(
  before: AgentDefinition,
  input: SaveSavedAgent,
  projectId: string | null,
): AgentDefinition {
  const place = projectId === null ? {} : { project: projectId };
  if (isBasedAgent(before)) {
    const changes = input.changes ?? before.changes;
    return {
      name: input.name ?? before.name,
      ...place,
      basedOn: before.basedOn,
      changes: {
        ...changes,
        ...(input.callable === undefined ? {} : { callable: input.callable }),
        ...(input.location === undefined ? {} : { location: input.location }),
      },
    };
  }
  const callable = input.callable ?? before.callable ?? false;
  const location =
    input.location === undefined ? before.location : input.location;
  return {
    ...(input.agent ?? agentPartOf(before)),
    ...(input.name === undefined ? {} : { name: input.name }),
    ...place,
    ...(before.insteadOf === undefined || projectId === null
      ? {}
      : { insteadOf: before.insteadOf }),
    ...(callable ? { callable: true } : {}),
    ...(location ? { location } : {}),
  };
}

function baseFault(files: AgentFiles, id: string): string {
  const broken = files.unreadable.find((entry) => entry.id === id);
  if (broken !== undefined) {
    return `cannot be read: ${broken.reason}`;
  }
  return files.agents.has(id) ? 'is itself based on another' : 'is gone';
}

function notFound(id: string): NotFoundException {
  return new NotFoundException('AGENT_NOT_FOUND', `No agent '${id}'`);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}
