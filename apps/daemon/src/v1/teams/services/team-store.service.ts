import { lstat, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  InternalException,
  NotFoundException,
} from '@packages/common';
import { parseDocument } from 'yaml';

import { environment } from '../../../environments';
import { atomicWrite } from '../../../utils/atomic-file';
import type {
  FileWrite,
  TogetherOptions,
} from '../../../utils/write-files-together';
import {
  type AgentDefinition,
  isBasedAgent,
  type SavedAgent,
} from '../../agent-library/agent-library.types';
import {
  type AgentFiles,
  AgentLibraryStore,
} from '../../agent-library/services/agent-library-store.service';
import {
  type BrokenFile,
  KnownPlaces,
} from '../../agent-library/utils/known-places';
import { libraryLock } from '../../agent-library/utils/library-lock';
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
} from '../../agent-library/utils/library-scope';
import {
  agentPartOf,
  basedAgent,
} from '../../agent-library/utils/saved-agent-resolve';
import { serializeAgentYaml } from '../../agent-library/utils/saved-agent-yaml';
import { checkRepeatedBlocks } from '../../agents/utils/instruction-policy';
import type { AgentKind } from '../../runs/runs.types';
import {
  type BasedTeamDefinition,
  type OwnTeamDefinition,
  SLUG_RE,
  type StoredTeamSummary,
  type Team,
  TEAM_AGENT_KINDS,
  TEAM_PORTRAIT_SIZE,
  TEAM_SLUG_MAX_LENGTH,
  type TeamChanges,
  type TeamLocation,
  type TeamMember,
  type TeamOverlayMember,
  type TeamWire,
  type UnreadableTeam,
} from '../teams.types';
import {
  canSwitch,
  changeWithSwitches,
  type NamesOfAccount,
  offOf,
  withEverySwitch,
} from '../utils/picked-connections';
import {
  backUpFile,
  backUpTeam,
  moveTeamToBackups,
  TEAM_BACKUP_DIR,
} from '../utils/team-backup';
import {
  parseTeamDefinition,
  serializeBasedTeam,
  serializeOwnTeam,
  type TeamDocument,
} from '../utils/team-definition';
import { teamDifferencesOf } from '../utils/team-differences';
import { teamFileHash } from '../utils/team-hash';
import {
  TEAM_SCHEMA_FILE_NAME,
  teamJsonSchema,
} from '../utils/team-json-schema';
import { TEAM_SUFFIX, TEAMS_DIR_NAME } from '../utils/team-library-paths';
import {
  changedMember,
  settingsAsleep,
  withForAgent,
} from '../utils/team-overlay';
import {
  type AgentReader,
  ledTeam,
  resolveBasedTeam,
  type ResolvedTeam,
  resolveOwnTeam,
} from '../utils/team-resolve';
import { triggerMemberId } from '../utils/team-roster';
import { isReservedTeamSlug, slugifyTeamName } from '../utils/team-slug';
import { differenceOf, refOf, sameJson, splitTeam } from '../utils/team-split';
import { assertValidTeam } from '../utils/team-validate';
import { serializeTeamYaml } from '../utils/team-yaml';
import { avatarIdsIn, AvatarStoreService } from './avatar-store.service';
import type { TeamLibraryEventBus } from './team-library-events.bus';

export { TEAM_SUFFIX, TEAMS_DIR_NAME };

/** What a library file was named before the rename; an import of one still takes its slug from the name. */
export const LEGACY_TEAM_SUFFIX = '.geniro.yaml';

/**
 * Tally a team's members by agent kind for the library summary. Only kinds
 * actually present appear, ordered by `TEAM_AGENT_KINDS` so the card badges
 * render in a stable order regardless of member order.
 */
function agentCountsOf(team: Team): { kind: AgentKind; count: number }[] {
  const counts = new Map<AgentKind, number>();
  for (const member of team.members) {
    counts.set(member.agent, (counts.get(member.agent) ?? 0) + 1);
  }
  return TEAM_AGENT_KINDS.flatMap((kind) => {
    const count = counts.get(kind);
    return count ? [{ kind, count }] : [];
  });
}

function portraitOf(team: Team): StoredTeamSummary['portrait'] {
  return team.members
    .slice(0, TEAM_PORTRAIT_SIZE)
    .map(({ id, name, avatar }) => ({ id, name, avatar }));
}

function statedNameOf(source: string): string | null {
  const doc = parseDocument(source);
  const name = doc.errors.length === 0 ? doc.get('name') : null;
  return typeof name === 'string' && name.trim() !== '' ? name : null;
}

export interface TeamStoreOptions {
  /** Library directory override (test seam); default `<userData>/teams`. */
  teamsDir?: string;
}

/** Both libraries as read at one moment. */
export interface TeamFiles {
  teams: Map<string, { document: TeamDocument; source: string }>;
  unreadable: Map<string, string>;
  /** The unreadable ones, as far as their files still say or said when they last loaded. */
  broken: LibraryEntry[];
  agents: AgentFiles;
}

/** Entries {@link TeamStoreService.landNew} writes, their ids free in the library. */
export interface NewLibraryEntries {
  agents: { id: string; definition: AgentDefinition }[];
  teams: {
    slug: string;
    document: Extract<TeamDocument, { kind: 'own' | 'based' }>;
  }[];
}

/** A team as it runs, with the file text a backup or a diff keeps of it: every member whole. */
export interface WholeTeam {
  team: Team;
  source: string;
  hash: string;
  /** When the newest of the files it is made of was written; null when one could not be asked. */
  modifiedAt: number | null;
}

/** The own file of a team based on another. */
export interface BasedTeamFile {
  definition: BasedTeamDefinition;
  source: string;
  hash: string;
}

export interface NewBasedTeam {
  name: string;
  basedOn: string;
  projectId: string | null;
  changes?: TeamChanges;
}

/** One team file as a write would leave it; `before` is null for a file the write makes. */
export interface TeamFilePreview {
  slug: string;
  before: string | null;
  after: string;
}

export interface NewTeamPlace {
  projectId?: string | null;
}

/**
 * The central team library: `*.team.yaml` files under the userData dir, the
 * source of truth (never SQLite). A file names saved agents and what differs
 * about them; a team based on another keeps only its differences. Every read
 * answers the whole `Team` put together from them, and a save takes one apart
 * again, checking that it reads back exactly as sent before anything is
 * written. Team and agent files of one change land together or not at all.
 */
@Injectable()
export class TeamStoreService {
  private readonly logger = new Logger(TeamStoreService.name);
  private readonly dir: string;
  readonly agents: AgentLibraryStore;
  private readonly places: KnownPlaces;

  /** Each library file as last seen here, by slug: what tells an outside edit from our own write. */
  private seen = new Map<string, string>();

  constructor(
    options: TeamStoreOptions = {},
    private readonly avatars?: AvatarStoreService,
    private readonly events?: TeamLibraryEventBus,
    agents?: AgentLibraryStore,
  ) {
    this.dir =
      options.teamsDir ?? join(environment.userDataDir, TEAMS_DIR_NAME);
    this.agents =
      agents ??
      new AgentLibraryStore(
        options.teamsDir === undefined
          ? {}
          : { agentsDir: `${options.teamsDir}-agents` },
      );
    this.places = new KnownPlaces(
      join(this.agents.directory, '.team-places.json'),
    );
  }

  private async fileSignature(slug: string): Promise<string | null> {
    try {
      const { ino, size, mtimeMs } = await stat(this.fileFor(slug));
      return `${ino}:${size}:${mtimeMs}`;
    } catch {
      return null;
    }
  }

  private async fileSignatures(): Promise<Map<string, string>> {
    const signatures = new Map<string, string>();
    for (const entry of await readdir(this.dir)) {
      if (!entry.endsWith(TEAM_SUFFIX)) {
        continue;
      }
      const slug = entry.slice(0, -TEAM_SUFFIX.length);
      const signature = SLUG_RE.test(slug)
        ? await this.fileSignature(slug)
        : null;
      if (signature !== null) {
        signatures.set(slug, signature);
      }
    }
    return signatures;
  }

  /** Announce a write of our own, noting the file first so no watcher reports it again. */
  private async announce(slug: string): Promise<void> {
    const signature = await this.fileSignature(slug);
    if (signature === null) {
      this.seen.delete(slug);
    } else {
      this.seen.set(slug, signature);
    }
    this.events?.publish({ slug });
  }

  /** Note the library as it stands, so only later changes are announced. */
  async noteLibraryFiles(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await this.agents.recover().catch(() => undefined);
    this.seen = await this.fileSignatures();
    await mkdir(this.agents.directory, { recursive: true });
    await this.agents.noteFiles();
  }

  /** Announce each file added, changed or removed since the library was last seen. */
  async announceOutsideChanges(): Promise<void> {
    const found = await this.fileSignatures();
    const changed = new Set(
      [...this.seen.keys(), ...found.keys()].filter(
        (slug) => this.seen.get(slug) !== found.get(slug),
      ),
    );
    this.seen = found;
    for (const slug of changed) {
      this.events?.publish({ slug });
    }
    await this.agents.announceOutsideChanges();
  }

  /** Where the library's files live. */
  get directory(): string {
    return this.dir;
  }

  private fileFor(slug: string): string {
    if (!SLUG_RE.test(slug)) {
      throw new BadRequestException(
        'TEAM_SLUG_INVALID',
        `Team slug must match ${SLUG_RE}: ${slug}`,
      );
    }
    return join(this.dir, `${slug}${TEAM_SUFFIX}`);
  }

  /**
   * Where one team's file sits on disk — the library directory and the
   * file itself.
   *
   * The public face of {@link fileFor}, so a caller that has to NAME the file
   * (the builder's chat panel, which hands an agent the directory as its cwd
   * and the path as the thing it edits) gets the same slug guard every write
   * here goes through, rather than joining a path of its own.
   *
   * Pure path arithmetic: it neither creates the directory nor checks that the
   * file is there, because every caller is already holding the team it
   * read through {@link get}.
   */
  locate(slug: string): TeamLocation {
    return { directory: this.dir, path: this.fileFor(slug) };
  }

  /**
   * Write the library's JSON Schema (`teamJsonSchema`) beside the
   * teams and answer its path — the structure reference an editing agent
   * is pointed at.
   *
   * Rewritten on every call rather than once, so the file on disk always
   * describes the schema of the daemon that is running: an app update that
   * adds a field reaches the next chat that opens, with no version to track.
   */
  async writeSchemaReference(): Promise<string> {
    await mkdir(this.dir, { recursive: true });
    const path = join(this.dir, TEAM_SCHEMA_FILE_NAME);
    await atomicWrite(path, teamJsonSchema());
    return path;
  }

  /** Every team of the library that loads, newest-updated first. */
  async list(): Promise<StoredTeamSummary[]> {
    const { teams, unreadable } = await this.readLibrary();
    for (const { path, reason } of unreadable) {
      this.logger.warn(`skipping unreadable team ${path}: ${reason}`);
    }
    // Newest-updated first (ISO strings compare chronologically); slug breaks
    // ties so same-mtime files keep a stable order between listings.
    return teams.sort(
      (a, b) =>
        b.updatedAt.localeCompare(a.updatedAt) || a.slug.localeCompare(b.slug),
    );
  }

  /** The files {@link list} leaves out, each with why it does not load. */
  async listUnreadable(): Promise<UnreadableTeam[]> {
    const { unreadable } = await this.readLibrary();
    return unreadable.sort((a, b) => a.slug.localeCompare(b.slug));
  }

  private async readLibrary(): Promise<{
    teams: StoredTeamSummary[];
    unreadable: UnreadableTeam[];
  }> {
    await mkdir(this.dir, { recursive: true });
    const files = await this.files();
    const teams: StoredTeamSummary[] = [];
    const entries = this.entriesOf(files);
    const unreadable: UnreadableTeam[] = [];
    for (const slug of await this.slugs()) {
      const path = join(this.dir, `${slug}${TEAM_SUFFIX}`);
      let updatedAt: string;
      try {
        updatedAt = (await stat(path)).mtime.toISOString();
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw error;
        }
        continue;
      }
      const nameUsable =
        SLUG_RE.test(slug) && slug.length <= TEAM_SLUG_MAX_LENGTH;
      try {
        if (!nameUsable) {
          throw new Error(
            `Rename “${slug}${TEAM_SUFFIX}” to use this team: its file name may hold only letters, digits, - and _, ${TEAM_SLUG_MAX_LENGTH} at most.`,
          );
        }
        const { team, projectId, basedOn, insteadOf, differences } =
          this.wireOf(files, slug);
        teams.push({
          slug,
          name: team.name,
          description: team.description ?? null,
          memberCount: team.members.length,
          stageCount: team.stages?.length ?? 0,
          agentCounts: agentCountsOf(team),
          portrait: portraitOf(team),
          updatedAt,
          projectId,
          basedOn,
          insteadOf,
          differences,
        });
      } catch (error) {
        const source = await readFile(path, 'utf8').catch(() => null);
        if (source === null) {
          continue;
        }
        const stood = entries.find(({ id }) => id === slug);
        unreadable.push({
          slug,
          name: statedNameOf(source) ?? slug,
          path,
          nameUsable,
          reason: messageOf(error),
          updatedAt,
          projectId: stood?.projectId ?? null,
          basedOn: stood?.basedOn ?? null,
        });
      }
    }
    return { teams, unreadable };
  }

  /** Every team and agent file, read together. */
  async files(): Promise<TeamFiles> {
    const agents = await this.agents.files();
    const teams: TeamFiles['teams'] = new Map();
    const unreadable = new Map<string, string>();
    const broken: BrokenFile[] = [];
    await Promise.all(
      (await this.slugs()).map(async (slug) => {
        const path = join(this.dir, `${slug}${TEAM_SUFFIX}`);
        const source = await readFile(path, 'utf8').catch(
          async (error: unknown) => {
            // A link to a file that is gone still holds its name.
            if (
              (error as NodeJS.ErrnoException).code !== 'ENOENT' ||
              (await this.exists(path))
            ) {
              unreadable.set(slug, messageOf(error));
              broken.push({ id: slug, said: null });
            }
            return null;
          },
        );
        if (source === null) {
          return;
        }
        try {
          teams.set(slug, { document: parseTeamDefinition(source), source });
        } catch (error) {
          unreadable.set(slug, messageOf(error));
          broken.push({ id: slug, said: brokenEntry(slug, source) });
        }
      }),
    );
    return {
      teams,
      unreadable,
      broken: await this.places.settle(
        [...teams].map(([slug, { document }]) => entryOfTeam(slug, document)),
        broken,
      ),
      agents,
    };
  }

  entriesOf(files: TeamFiles): LibraryEntry[] {
    return [...files.teams]
      .map(([slug, { document }]) => entryOfTeam(slug, document))
      .concat(files.broken)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  private agentReader(files: TeamFiles): AgentReader {
    return (id) => this.agents.wireOf(files.agents, id).agent;
  }

  private ownTeamOf(
    files: TeamFiles,
    slug: string,
  ): ResolvedTeam & { sources: string[] } {
    const held = files.teams.get(slug);
    if (held === undefined || held.document.kind === 'based') {
      throw new BadRequestException(
        'TEAM_BASE_UNREADABLE',
        held === undefined && files.unreadable.has(slug)
          ? `the file of its base team '${slug}' cannot be read: ${files.unreadable.get(slug)}`
          : `its base team '${slug}' ${held === undefined ? 'is gone' : 'is itself based on another'}`,
      );
    }
    if (held.document.kind === 'inline') {
      return {
        team: held.document.team,
        uses: {},
        under: held.document.team.members,
        sources: [held.source],
      };
    }
    const { definition } = held.document;
    this.checkUses(
      files,
      definition.project ?? null,
      definition.members.map(({ uses }) => uses),
    );
    return {
      ...resolveOwnTeam(definition, this.agentReader(files)),
      sources: [
        held.source,
        ...definition.members.map((ref) => this.agentHash(files, ref.uses)),
      ],
    };
  }

  /** The team a based one stands on, refused when either lives where the other may not reach. */
  private baseTeamOf(
    files: TeamFiles,
    { basedOn, project, changes }: BasedTeamDefinition,
  ): ResolvedTeam & { sources: string[] } {
    const base = this.ownTeamOf(files, basedOn);
    this.refuse(
      elsewhereRefusal(
        entryOfTeam(basedOn, files.teams.get(basedOn)!.document),
        project ?? null,
      ),
    );
    this.checkUses(files, project ?? null, [
      ...new Set((changes.add ?? []).map(({ uses }) => uses)),
    ]);
    return base;
  }

  private agentHash(files: TeamFiles, id: string): string {
    return this.agents.wireOf(files.agents, id).hash;
  }

  /**
   * One team put together from its files. Refuses `TEAM_NOT_FOUND`,
   * `TEAM_YAML_INVALID`, `TEAM_BASE_UNREADABLE`, an agent it names that cannot
   * be read, a base or an agent that lives in another project, and `TEAM_CHANGES_UNREAD`. A based team whose lead is gone comes
   * without a trigger, so its page can pick one.
   */
  wireOf(files: TeamFiles, slug: string): TeamWire {
    const held = files.teams.get(slug);
    if (held === undefined) {
      const reason = files.unreadable.get(slug);
      if (reason !== undefined) {
        throw new BadRequestException('TEAM_YAML_INVALID', reason);
      }
      throw this.notFound(slug);
    }
    const { document } = held;
    const { projectId, basedOn, insteadOf } = entryOfTeam(slug, document);
    const place = { projectId, basedOn, insteadOf };
    if (document.kind !== 'based') {
      const own = this.ownTeamOf(files, slug);
      return {
        slug,
        team: own.team,
        hash: hashOf(own.sources),
        ...place,
        uses: own.uses,
        memberChanges:
          document.kind === 'own'
            ? Object.fromEntries(
                document.definition.members.flatMap((ref) =>
                  ref.changes === undefined ? [] : [[ref.id, ref.changes]],
                ),
              )
            : {},
        changes: null,
        differences: null,
        under: {
          name: null,
          lead: null,
          members: own.under,
          baseCount: 0,
          uses: {},
          instructionBlocks: [],
          extraInstructions: {},
        },
        orphans: [],
        asleep: asleepIn(files, document, this.agentReader(files)),
      };
    }
    const { definition } = document;
    if (definition.unread !== undefined) {
      throw new BadRequestException(
        'TEAM_CHANGES_UNREAD',
        `what ${definition.name} changes could not be read when it was made: ${definition.unread}`,
      );
    }
    const base = this.baseTeamOf(files, definition);
    const resolved = resolveBasedTeam(
      { slug, name: definition.name, projectId },
      base,
      definition.changes,
      this.agentReader(files),
    );
    return {
      slug,
      team: resolved.team,
      hash: hashOf([
        held.source,
        ...base.sources,
        ...(definition.changes.add ?? []).map((ref) =>
          this.agentHash(files, ref.uses),
        ),
      ]),
      ...place,
      uses: resolved.uses,
      memberChanges: {},
      changes: resolved.changes,
      differences: teamDifferencesOf(
        base.team,
        resolved.team,
        resolved.changes,
      ),
      under: {
        name: base.team.name,
        lead: triggerMemberId(base.team),
        members: resolved.under,
        baseCount: base.team.members.length,
        uses: base.uses,
        instructionBlocks: base.team.instructionBlocks,
        extraInstructions: extrasOf(files.teams.get(definition.basedOn)),
      },
      orphans: resolved.orphans,
      asleep: Object.entries(resolved.changes.members ?? {}).flatMap(
        ([id, change]) => {
          const under = base.team.members.find((member) => member.id === id);
          return under !== undefined && settingsAsleep(change, under.agent)
            ? [id]
            : [];
        },
      ),
    };
  }

  /**
   * The name a team's file states, read without the schema, so a file that
   * no longer validates still answers it. Null when the YAML itself does not
   * parse or names nothing; a missing file is still the store's 404.
   */
  async nameOf(slug: string): Promise<string | null> {
    return statedNameOf(await this.readSource(this.fileFor(slug), slug));
  }

  async get(slug: string): Promise<TeamWire> {
    this.fileFor(slug);
    return this.wireOf(await this.files(), slug);
  }

  /** The team with the text a diff, a backup or a review reads it as, or null when its file is gone. */
  async whole(slug: string): Promise<WholeTeam | null> {
    if (!(await this.exists(this.fileFor(slug)))) {
      return null;
    }
    const files = await this.files();
    const { team, hash } = this.wireOf(files, slug);
    // After the text: a write landing in between reads as newer than it.
    const written = await Promise.all(
      this.pathsOf(files, slug).map((path) =>
        stat(path)
          .then(({ mtimeMs }) => mtimeMs)
          .catch(() => null),
      ),
    );
    return {
      team,
      hash,
      source: serializeTeamYaml(team),
      modifiedAt: written.includes(null)
        ? null
        : Math.max(...(written as number[])),
    };
  }

  /** Every file `slug` is made of: its own, the one it is based on and its agents'. */
  private pathsOf(files: TeamFiles, slug: string): string[] {
    const document = files.teams.get(slug)?.document;
    const own = this.fileFor(slug);
    if (document === undefined || document.kind === 'inline') {
      return [own];
    }
    const { definition } = document;
    return 'basedOn' in definition
      ? [
          own,
          ...this.pathsOf(files, definition.basedOn),
          ...(definition.changes.add ?? []).map(({ uses }) =>
            this.agents.pathOf(uses),
          ),
        ]
      : [
          own,
          ...definition.members.map(({ uses }) => this.agents.pathOf(uses)),
        ];
  }

  /** What the name `slug` means in `projectId`; `preferred` is the project's own team. */
  async lookUp(
    slug: string,
    projectId: string | null,
    preferred: string | null,
  ): Promise<LibraryLookup> {
    const files = await this.files();
    return lookUp(this.entriesOf(files), slug, projectId, preferred);
  }

  /** The team `slug` files its documents and memory with: the one it is based on, else itself; null when there is no such team. */
  async baseSlugOf(slug: string): Promise<string | null> {
    if (!(await this.has(slug))) {
      return null;
    }
    const document = (await this.files()).teams.get(slug)?.document;
    return document?.kind === 'based' ? document.definition.basedOn : slug;
  }

  /** The teams based on `slug`. */
  async basedOn(slug: string): Promise<LibraryEntry[]> {
    return basedOnIt(this.entriesOf(await this.files()), slug);
  }

  /**
   * Create a new team; slug derived from the name when not supplied. Members
   * become saved agents of the team's own project, or the same agent the
   * library already holds. An explicit slug that is taken is refused
   * TEAM_EXISTS, a derived one takes the next suffix.
   */
  async create(
    team: Team,
    slug?: string,
    place: NewTeamPlace = {},
  ): Promise<TeamWire> {
    assertValidTeam(team);
    checkRepeatedBlocks(team.instructionBlocks);
    if (slug !== undefined && isReservedTeamSlug(slug)) {
      throw new BadRequestException(
        'TEAM_SLUG_RESERVED',
        `'${slug}' is a route of the teams API and cannot be a team slug`,
      );
    }
    return libraryLock.run(async () => {
      const files = await this.files();
      const landed = slug ?? (await this.freeDerivedSlug(team.name));
      if (await this.exists(this.fileFor(landed))) {
        throw new ConflictException(
          'TEAM_EXISTS',
          `Team '${landed}' already exists`,
        );
      }
      const projectId = place.projectId ?? null;
      const { writes } = this.planOf(files, landed, team, {
        before: null,
        source: null,
        projectId,
        insteadOf: null,
      });
      return this.land(landed, writes);
    });
  }

  /** Put a team together with the agents the library already holds, as the page's New team does. */
  async createOf(
    definition: OwnTeamDefinition,
    slug?: string,
  ): Promise<TeamWire> {
    return libraryLock.run(async () => {
      const files = await this.files();
      const landed = slug ?? (await this.freeDerivedSlug(definition.name));
      this.checkDefinition(files, definition);
      return this.land(landed, [
        { path: this.fileFor(landed), content: serializeOwnTeam(definition) },
      ]);
    });
  }

  /**
   * Write agents and teams that came with a file, all or none. `plan` works
   * out from the library as it stands what is written. `first` is part of
   * the same change: nobody can read or start the new entries before it is
   * done, and its failure leaves nothing of them.
   */
  async landNew(
    plan: (files: TeamFiles) => NewLibraryEntries,
    options: Pick<TogetherOptions, 'first' | 'undoFirst'> & {
      /** Told after the plan; see `AgentLibraryStore.settleInterrupted`. */
      note?: () => string | undefined;
    } = {},
  ): Promise<void> {
    await libraryLock.run(async () => {
      const files = await this.files();
      const { agents, teams } = plan(files);
      const nextAgents = new Map(files.agents.agents);
      for (const { id, definition } of agents) {
        nextAgents.set(id, {
          id,
          definition,
          source: serializeAgentYaml(definition),
        });
      }
      const nextTeams = new Map(files.teams);
      for (const { slug, document } of teams) {
        nextTeams.set(slug, {
          document,
          source:
            document.kind === 'own'
              ? serializeOwnTeam(document.definition)
              : serializeBasedTeam(document.definition),
        });
      }
      const after: TeamFiles = {
        ...files,
        teams: nextTeams,
        agents: { ...files.agents, agents: nextAgents },
      };
      for (const { id } of agents) {
        this.agents.wireOf(after.agents, id);
      }
      for (const { slug, document } of teams) {
        if (document.kind === 'own') {
          this.checkDefinition(after, document.definition);
        } else {
          this.checkBased(after, slug, document.definition);
        }
      }
      const writes: FileWrite[] = [
        ...agents.map(({ id }) => ({
          path: this.agents.pathOf(id),
          content: nextAgents.get(id)!.source,
        })),
        ...teams.map(({ slug }) => ({
          path: this.fileFor(slug),
          content: nextTeams.get(slug)!.source,
        })),
      ];
      await this.agents.commit(writes, { ...options, note: options.note?.() });
      for (const { slug } of teams) {
        await this.announce(slug);
      }
    });
  }

  /** A team based on another, with nothing of its own yet unless `changes` says. */
  async createBased(
    input: NewBasedTeam,
    /** A slug to take, or the next free one after it. */
    wanted?: string,
    baseToCome?: Team,
  ): Promise<TeamWire> {
    return libraryLock.run(async () => {
      const files = await this.files();
      this.refuse(
        baseRefusal(this.entriesOf(files), {
          id: null,
          basedOn: input.basedOn,
          projectId: input.projectId,
        }),
      );
      const landed = await this.freeDerivedSlug(wanted ?? input.name);
      return this.landBased(
        files,
        landed,
        newBasedTeam(input),
        null,
        baseToCome,
      );
    });
  }

  /**
   * Save a whole team, preserving the comments of its file. Who a member is
   * goes to its agent; each setting goes back where its value came from.
   *
   * With `baseHash`, a team any of whose files changed since that version is
   * refused (`TEAM_CHANGED`). A team based on another is refused
   * `TEAM_IS_BASED`: it is saved by its differences ({@link saveChanges}).
   */
  async save(slug: string, team: Team, baseHash?: string): Promise<TeamWire> {
    assertValidTeam(team);
    return libraryLock.run(async () => {
      const files = await this.files();
      this.assertBase(files, slug, baseHash);
      return this.land(slug, this.savePlanOf(files, slug, team).writes);
    });
  }

  /**
   * What saving `team` as `slug` would change beside that team, by name: the
   * other teams that would read differently, and the agents it changes that are
   * not this team's alone. `unchecked` = a team that could be reached cannot
   * be read.
   */
  async reachOfSave(
    slug: string,
    team: Team,
  ): Promise<{ teams: string[]; agents: string[]; unchecked: boolean }> {
    assertValidTeam(team);
    return libraryLock.run(async () => {
      const files = await this.files();
      const { after } = this.savePlanOf(files, slug, team);
      const agentIn = (library: TeamFiles, id: string) =>
        this.agents.wireOf(library.agents, id).agent;
      const wireIn = (library: TeamFiles, other: string): TeamWire | null => {
        try {
          return this.wireOf(library, other);
        } catch {
          return null;
        }
      };
      const changed = [...files.agents.agents.keys()].filter((id) => {
        try {
          return !sameJson(agentIn(files, id), agentIn(after, id));
        } catch {
          return false;
        }
      });
      const teams: string[] = [];
      const theirs = new Set<string>();
      let unchecked =
        changed.length > 0
          ? files.unreadable.size > 0
          : files.broken.some(({ basedOn }) => basedOn === slug);
      for (const [other, { document }] of files.teams) {
        if (other === slug) {
          continue;
        }
        const now = wireIn(files, other);
        const next = wireIn(after, other);
        if (now === null) {
          unchecked ||=
            changed.length > 0 ||
            (document.kind === 'based' && document.definition.basedOn === slug);
          continue;
        }
        if (next === null || !sameJson(now.team, next.team)) {
          teams.push(now.team.name);
          Object.values(now.uses).forEach((id) => theirs.add(id));
        }
      }
      const own = new Set(Object.values(wireIn(after, slug)?.uses ?? {}));
      return {
        teams: teams.sort((a, b) => a.localeCompare(b)),
        agents: changed
          .filter((id) => theirs.has(id) || !own.has(id))
          .map((id) => agentIn(files, id).name)
          .sort((a, b) => a.localeCompare(b)),
        unchecked,
      };
    });
  }

  /** What `save` writes for a whole team, and the library as it reads once landed. */
  private savePlanOf(
    files: TeamFiles,
    slug: string,
    team: Team,
  ): { writes: FileWrite[]; after: TeamFiles } {
    const held = files.teams.get(slug);
    if (held?.document.kind === 'based') {
      throw new BadRequestException(
        'TEAM_IS_BASED',
        `${held.document.definition.name} is based on '${held.document.definition.basedOn}': change that team, or what this one keeps of its own`,
      );
    }
    checkRepeatedBlocks(team.instructionBlocks, () =>
      held === undefined
        ? []
        : this.ownTeamOf(files, slug).team.instructionBlocks,
    );
    const document = held?.document;
    const place = document === undefined ? null : entryOfTeam(slug, document);
    return this.planOf(files, slug, team, {
      before: document?.kind === 'own' ? document.definition : null,
      source: document?.kind === 'own' ? (held?.source ?? null) : null,
      projectId: place?.projectId ?? null,
      insteadOf: place?.insteadOf ?? null,
    });
  }

  /** Save which agents a team has, how each differs here and the rest of its own file. */
  async saveDefinition(
    slug: string,
    definition: OwnTeamDefinition,
    baseHash?: string,
  ): Promise<TeamWire> {
    return libraryLock.run(async () => {
      const files = await this.files();
      this.assertBase(files, slug, baseHash);
      const held = files.teams.get(slug);
      if (held === undefined) {
        throw this.notFound(slug);
      }
      if (held.document.kind !== 'own') {
        throw new BadRequestException(
          'TEAM_IS_BASED',
          'Only a team of its own is saved this way',
        );
      }
      const before = held.document.definition;
      const refs = new Map(before.members.map((ref) => [ref.id, ref]));
      const next: OwnTeamDefinition = {
        ...definition,
        ...(before.project === undefined ? {} : { project: before.project }),
        ...(before.insteadOf === undefined
          ? {}
          : { insteadOf: before.insteadOf }),
        members: definition.members.map((ref) =>
          ref.changes === undefined
            ? ref
            : {
                ...ref,
                changes: withForAgent(
                  ref.changes,
                  refs.get(ref.id)?.changes,
                  this.agentReader(files)(ref.uses).agent,
                ),
              },
        ),
      };
      this.checkDefinition(files, next);
      return this.land(slug, [
        {
          path: this.fileFor(slug),
          content: serializeOwnTeam(next, held.source),
        },
      ]);
    });
  }

  /** Save everything a based team keeps of its own. */
  async saveChanges(
    slug: string,
    changes: TeamChanges,
    baseHash?: string,
  ): Promise<TeamWire> {
    return libraryLock.run(async () => {
      const files = await this.files();
      this.assertBase(files, slug, baseHash);
      const held = this.basedOf(files, slug);
      return this.landBased(
        files,
        slug,
        { ...held.definition, changes },
        held.source,
      );
    });
  }

  /**
   * Put switches in place of every list of picked connections in both
   * libraries: what a list left out is switched off by name, so nothing that
   * was off turns on, and what an account gets later loads as it does for every
   * agent. An agent with an account `namesOf` could not read keeps its lists,
   * and so do all that stand on it. Answers the files written, each copied to
   * its library's backups first; one unreadable file and nothing is written.
   */
  async switchPicked(namesOf: NamesOfAccount): Promise<string[]> {
    return libraryLock.run(async () => {
      const files = await this.files();
      if (files.unreadable.size > 0 || files.agents.unreadable.length > 0) {
        return [];
      }
      const definitionOf = (id: string): AgentDefinition | undefined =>
        files.agents.agents.get(id)?.definition;
      const rootOf = (id: string): string => {
        const definition = definitionOf(id);
        return definition !== undefined && isBasedAgent(definition)
          ? definition.basedOn
          : id;
      };
      const agentIds = [...files.agents.agents.keys()];
      const slugs = [...files.teams.keys()];
      const teams = new Map(
        slugs.map((slug) => [slug, this.wireOf(files, slug)]),
      );
      const waiting = new Set<string>();
      for (const id of agentIds) {
        if (!canSwitch(this.agents.wireOf(files.agents, id).agent, namesOf)) {
          waiting.add(rootOf(id));
        }
      }
      for (const { team, uses } of teams.values()) {
        for (const member of team.members) {
          const agentId = uses[member.id];
          if (agentId !== undefined && !canSwitch(member, namesOf)) {
            waiting.add(rootOf(agentId));
          }
        }
      }
      const moves = (agentId: string | undefined): boolean =>
        agentId !== undefined && !waiting.has(rootOf(agentId));

      const agents = new Map(files.agents.agents);
      const after: TeamFiles = {
        ...files,
        teams: new Map(files.teams),
        agents: { ...files.agents, agents },
      };
      const putAgent = (id: string, definition: AgentDefinition): void => {
        const held = files.agents.agents.get(id)!;
        if (!sameJson(definition, held.definition)) {
          agents.set(id, {
            id,
            definition,
            source: serializeAgentYaml(definition, held.source),
          });
        }
      };
      const moving = agentIds.filter(moves);
      for (const id of moving) {
        const definition = definitionOf(id)!;
        if (!isBasedAgent(definition)) {
          putAgent(id, withEverySwitch(definition, namesOf));
        }
      }
      for (const id of moving) {
        const definition = definitionOf(id)!;
        if (isBasedAgent(definition)) {
          const base = this.agents.wireOf(after.agents, definition.basedOn);
          putAgent(id, {
            ...definition,
            changes: changeWithSwitches(
              definition.changes,
              this.agents.wireOf(files.agents, id).agent,
              (changes) =>
                basedAgent(base.agent, definition.name, changes).agent,
              namesOf,
            ),
          });
        }
      }
      const changeOf = (
        slug: string,
        id: string,
        change: TeamOverlayMember | undefined,
        under: TeamMember | undefined,
      ): TeamOverlayMember | undefined => {
        const wire = teams.get(slug)!;
        const before = wire.team.members.find((member) => member.id === id);
        if (
          before === undefined ||
          under === undefined ||
          !moves(wire.uses[id])
        ) {
          return change;
        }
        const next = changeWithSwitches(
          change ?? {},
          before,
          (laid) => changedMember(under, laid),
          namesOf,
        );
        return change === undefined && Object.keys(next).length === 0
          ? undefined
          : next;
      };
      for (const [slug, { document, source }] of files.teams) {
        if (document.kind !== 'own') {
          continue;
        }
        const { under } = this.wireOf(after, slug);
        const definition: OwnTeamDefinition = {
          ...document.definition,
          members: document.definition.members.map(({ changes, ...ref }) => {
            const next = changeOf(
              slug,
              ref.id,
              changes,
              under.members.find((member) => member.id === ref.id),
            );
            return next === undefined ? ref : { ...ref, changes: next };
          }),
        };
        if (!sameJson(definition, document.definition)) {
          after.teams.set(slug, {
            document: { kind: 'own', definition },
            source: serializeOwnTeam(definition, source),
          });
        }
      }
      for (const [slug, { document, source }] of files.teams) {
        if (document.kind !== 'based') {
          continue;
        }
        const { under } = this.wireOf(after, slug);
        const held = document.definition.changes.members ?? {};
        const members = Object.fromEntries(
          [
            ...new Set([
              ...Object.keys(held),
              ...under.members.map((member) => member.id),
            ]),
          ].flatMap((id) => {
            const next = changeOf(
              slug,
              id,
              held[id],
              under.members.find((member) => member.id === id),
            );
            return next === undefined ? [] : [[id, next]];
          }),
        );
        if (!sameJson(members, held)) {
          const definition: BasedTeamDefinition = {
            ...document.definition,
            changes: { ...document.definition.changes, members },
          };
          after.teams.set(slug, {
            document: { kind: 'based', definition },
            source: serializeBasedTeam(definition, source),
          });
        }
      }

      const assertSame = (
        name: string,
        before: Omit<TeamMember, 'id'>,
        now: Omit<TeamMember, 'id'>,
      ): void => {
        const expected = withEverySwitch(before, namesOf);
        if (
          !sameJson(offOf(expected), offOf(now)) ||
          [now, ...(now.pool ?? [])].some(
            (runner) => runner.mcpAllowed !== undefined,
          )
        ) {
          throw new InternalException(
            'PICKED_CONNECTIONS_NOT_MOVED',
            `${name} would not keep the connections it has off`,
          );
        }
      };
      for (const id of moving) {
        assertSame(
          id,
          this.agents.wireOf(files.agents, id).agent,
          this.agents.wireOf(after.agents, id).agent,
        );
      }
      for (const [slug, { team, uses }] of teams) {
        const now = this.wireOf(after, slug).team.members;
        team.members.forEach((member, at) => {
          if (moves(uses[member.id])) {
            assertSame(`${slug}: ${member.id}`, member, now[at]!);
          }
        });
      }

      const changedAgents = agentIds.filter(
        (id) => agents.get(id) !== files.agents.agents.get(id),
      );
      const changedTeams = slugs.filter(
        (slug) => after.teams.get(slug) !== files.teams.get(slug),
      );
      for (const id of changedAgents) {
        await backUpFile(
          join(this.agents.directory, TEAM_BACKUP_DIR),
          id,
          files.agents.agents.get(id)!.source,
        );
      }
      for (const slug of changedTeams) {
        await backUpTeam(this.dir, slug, files.teams.get(slug)!.source);
      }
      if (changedAgents.length + changedTeams.length > 0) {
        await this.agents.commit([
          ...changedAgents.map((id) => ({
            path: this.agents.pathOf(id),
            content: agents.get(id)!.source,
          })),
          ...changedTeams.map((slug) => ({
            path: this.fileFor(slug),
            content: after.teams.get(slug)!.source,
          })),
        ]);
        for (const slug of changedTeams) {
          await this.announce(slug);
        }
      }
      return [...changedAgents, ...changedTeams];
    });
  }

  /** Every saved agent and every team's member as it runs; what cannot be put together is left out. */
  async everyRunner(): Promise<Omit<TeamMember, 'id'>[]> {
    const files = await this.files();
    const read = <T>(work: () => T[]): T[] => {
      try {
        return work();
      } catch {
        return [];
      }
    };
    return [
      ...[...files.agents.agents.keys()].flatMap((id) =>
        read(() => [this.agents.wireOf(files.agents, id).agent]),
      ),
      ...[...files.teams.keys()].flatMap((slug) =>
        read<Omit<TeamMember, 'id'>>(
          () => this.wireOf(files, slug).team.members,
        ),
      ),
    ];
  }

  /** The file of a team based on another as it stands, or null when `slug` is not one. */
  changesOf(files: TeamFiles, slug: string): BasedTeamFile | null {
    const held = files.teams.get(slug);
    return held?.document.kind !== 'based'
      ? null
      : {
          definition: held.document.definition,
          source: held.source,
          hash: teamFileHash(held.source),
        };
  }

  /**
   * What a team based on `base` runs once `changes` are saved, where `base`
   * may be a version of that team nothing has saved yet; throws as a save would.
   */
  previewChanges(
    files: TeamFiles,
    child: { slug: string; name: string; projectId: string | null },
    base: { slug: string; team: Team },
    changes: TeamChanges,
  ): Team {
    this.checkUses(files, child.projectId, [
      ...new Set((changes.add ?? []).map((ref) => ref.uses)),
    ]);
    return ledTeam(
      resolveBasedTeam(
        child,
        { team: base.team, uses: this.ownTeamOf(files, base.slug).uses },
        this.asSaved(files, child.slug, base.team, changes),
        this.agentReader(files),
      ).team,
    );
  }

  /** The file {@link createBased} would make of the same input, over a `base` nothing may have saved yet. */
  async previewNewFile(
    files: TeamFiles,
    input: NewBasedTeam,
    wanted: string,
    base: Team,
  ): Promise<TeamFilePreview> {
    const slug = await this.freeDerivedSlug(wanted);
    return {
      slug,
      before: null,
      after: serializeBasedTeam(
        this.definitionAsSaved(files, slug, base, newBasedTeam(input)),
      ),
    };
  }

  /** The file {@link replaceChanges} would leave of `held`. */
  previewFile(
    files: TeamFiles,
    slug: string,
    held: BasedTeamFile,
    changes: TeamChanges,
    base: Team,
  ): TeamFilePreview {
    return {
      slug,
      before: held.source,
      after: serializeBasedTeam(
        this.definitionAsSaved(files, slug, base, {
          ...held.definition,
          changes,
        }),
        held.source,
      ),
    };
  }

  /**
   * Replace what a based team keeps of its own, against the version of its own
   * file the caller read (`TEAM_OVERLAY_CHANGED`), after a copy of that file.
   */
  async replaceChanges(
    slug: string,
    changes: TeamChanges,
    fileHash: string,
    /** The base as it is about to be written with it, whose CLIs the settings were chosen for. */
    baseToCome?: Team,
  ): Promise<{ hash: string; backup: string; before: string }> {
    return libraryLock.run(async () => {
      const files = await this.files();
      const held = this.changesOf(files, slug);
      if (held === null || held.hash !== fileHash) {
        throw new ConflictException(
          'TEAM_OVERLAY_CHANGED',
          `What '${slug}' keeps of its own changed since this copy was read — read it again before saving`,
        );
      }
      const backup = await backUpTeam(this.dir, slug, held.source);
      await this.landBased(
        files,
        slug,
        { ...held.definition, changes },
        held.source,
        baseToCome,
      );
      const written = await this.readSource(this.fileFor(slug), slug);
      return { hash: teamFileHash(written), backup, before: held.source };
    });
  }

  /** Undo a write this process just made, while the file still holds it; answers whether it did. */
  async putBack(
    slug: string,
    source: string | null,
    onlyIfHash: string,
  ): Promise<boolean> {
    return libraryLock.run(async () => {
      const path = this.fileFor(slug);
      const now = await readFile(path, 'utf8').catch(() => null);
      if (now === null || teamFileHash(now) !== onlyIfHash) {
        return false;
      }
      if (source === null) {
        await rm(path, { force: true });
      } else {
        await atomicWrite(path, source);
      }
      await this.announce(slug);
      return true;
    });
  }

  /** The teams and agents of a deleted project, moved to the backups. */
  async retireProject(
    projectId: string,
  ): Promise<{ teams: string[]; agents: string[] }> {
    return libraryLock.run(async () => {
      const files = await this.files();
      const teams = this.entriesOf(files).flatMap((entry) =>
        entry.projectId === projectId ? [entry.id] : [],
      );
      for (const slug of teams) {
        await moveTeamToBackups(this.dir, slug, this.fileFor(slug));
        await this.announce(slug);
      }
      return { teams, agents: await this.agents.retireProject(projectId) };
    });
  }

  /** Every project a team or an agent lives in. */
  async projectsNamed(): Promise<string[]> {
    const files = await this.files();
    return [
      ...new Set(
        [
          ...this.entriesOf(files),
          ...this.agents.entriesOf(files.agents),
        ].flatMap(({ projectId }) => projectId ?? []),
      ),
    ].sort();
  }

  /** Rename a team, or move it to one project or to every project. */
  async place(
    slug: string,
    next: { name?: string; projectId?: string | null },
    baseHash?: string,
  ): Promise<TeamWire> {
    return libraryLock.run(async () => {
      const files = await this.files();
      this.assertBase(files, slug, baseHash);
      const held = files.teams.get(slug);
      if (held === undefined) {
        throw this.notFound(slug);
      }
      const entries = this.entriesOf(files);
      const entry = entryOfTeam(slug, held.document);
      const projectId =
        next.projectId === undefined ? entry.projectId : next.projectId;
      if (projectId !== entry.projectId) {
        this.refuse(placeRefusal(entries, slug, projectId));
        if (entry.basedOn !== null) {
          this.refuse(
            baseRefusal(entries, {
              id: slug,
              basedOn: entry.basedOn,
              projectId,
            }),
          );
        }
      }
      if (held.document.kind === 'inline') {
        const team = {
          ...held.document.team,
          ...(next.name === undefined ? {} : { name: next.name }),
        };
        return this.land(
          slug,
          this.planOf(files, slug, team, {
            before: null,
            source: null,
            projectId,
            insteadOf: projectId === null ? null : entry.insteadOf,
          }).writes,
        );
      }
      const { project: _, ...rest } = held.document.definition;
      const moved = {
        ...rest,
        ...(next.name === undefined ? {} : { name: next.name }),
        ...(projectId === null ? {} : { project: projectId }),
      };
      if ('basedOn' in moved) {
        return this.landBased(files, slug, moved, held.source);
      }
      if (projectId === null) {
        delete moved.insteadOf;
      }
      this.checkDefinition(files, moved);
      return this.land(slug, [
        {
          path: this.fileFor(slug),
          content: serializeOwnTeam(moved, held.source),
        },
      ]);
    });
  }

  /**
   * Give a based team everything it runs with now, so it follows its base no
   * more. In its own project it goes on standing in the base's place.
   */
  async makeIndependent(
    slug: string,
    /** What it takes along from its base, done once nothing refuses the cut and before it. */
    takeAlong: (basedOn: string) => Promise<void> = () => Promise.resolve(),
  ): Promise<TeamWire> {
    return libraryLock.run(async () => {
      const files = await this.files();
      const wire = this.wireOf(files, slug);
      if (wire.basedOn === null) {
        return wire;
      }
      const agentOf = this.agentReader(files);
      const { members, triggers: _t, ...rest } = wire.team;
      const definition: OwnTeamDefinition = {
        ...rest,
        ...(wire.projectId === null
          ? {}
          : { project: wire.projectId, insteadOf: wire.basedOn }),
        lead: triggerMemberId(wire.team)!,
        members: members.map((member) => {
          const uses = wire.uses[member.id]!;
          const change = differenceOf(
            { id: member.id, ...agentOf(uses) },
            member,
          );
          if (change === null) {
            throw new BadRequestException(
              'TEAM_NOT_SPLIT',
              `${member.name} runs here without a setting its agent has, which only a team based on another can say. Set it on the agent, or here, first.`,
            );
          }
          return refOf(member.id, uses, change);
        }),
      };
      const landed = resolveOwnTeam(definition, agentOf).team;
      if (!sameJson(landed, wire.team)) {
        throw new InternalException(
          'TEAM_NOT_SPLIT',
          `${wire.team.name} would not run the same on its own`,
        );
      }
      this.checkDefinition(files, definition);
      await takeAlong(wire.basedOn);
      return this.land(slug, [
        { path: this.fileFor(slug), content: serializeOwnTeam(definition) },
      ]);
    });
  }

  private basedOf(
    files: TeamFiles,
    slug: string,
  ): { definition: BasedTeamDefinition; source: string } {
    const held = files.teams.get(slug);
    if (held === undefined) {
      throw this.notFound(slug);
    }
    if (held.document.kind !== 'based') {
      throw new BadRequestException(
        'TEAM_NOT_BASED',
        `Team '${slug}' is not based on another`,
      );
    }
    return { definition: held.document.definition, source: held.source };
  }

  private refuse(refusal: LibraryRefusal | null): void {
    if (refusal !== null) {
      throw new BadRequestException(
        refusal.code,
        `${refusal.message.charAt(0).toUpperCase()}${refusal.message.slice(1)}`,
      );
    }
  }

  private assertBase(
    files: TeamFiles,
    slug: string,
    baseHash: string | undefined,
  ): void {
    this.fileFor(slug);
    if (baseHash === undefined) {
      return;
    }
    if (!files.teams.has(slug) && !files.unreadable.has(slug)) {
      throw new ConflictException(
        'TEAM_CHANGED',
        `Team '${slug}' was deleted since this copy was read`,
      );
    }
    let hash: string | null;
    try {
      hash = this.wireOf(files, slug).hash;
    } catch {
      hash = null;
    }
    if (hash !== baseHash) {
      throw new ConflictException(
        'TEAM_CHANGED',
        `Team '${slug}' changed since this copy was read — reload it before saving`,
      );
    }
  }

  /** The agents a team may take: shared ones, and its own project's. */
  private checkUses(
    files: TeamFiles,
    projectId: string | null,
    uses: readonly string[],
  ): void {
    const twice = uses.find((id, at) => uses.indexOf(id) !== at);
    if (twice !== undefined) {
      throw new BadRequestException(
        'TEAM_AGENT_TWICE',
        `${this.agents.wireOf(files.agents, twice).agent.name} is in the team twice`,
      );
    }
    for (const id of uses) {
      const agent = this.agents.wireOf(files.agents, id);
      if (agent.projectId !== null && agent.projectId !== projectId) {
        throw new BadRequestException(
          'TEAM_AGENT_ELSEWHERE',
          `${agent.agent.name} lives in one project, so only a team of that project can have it`,
        );
      }
    }
  }

  private checkDefinition(
    files: TeamFiles,
    definition: OwnTeamDefinition,
  ): void {
    this.checkUses(
      files,
      definition.project ?? null,
      definition.members.map((ref) => ref.uses),
    );
    assertValidTeam(resolveOwnTeam(definition, this.agentReader(files)).team);
  }

  private checkBased(
    files: TeamFiles,
    slug: string,
    definition: BasedTeamDefinition,
  ): Team {
    const base = this.baseTeamOf(files, definition);
    return ledTeam(
      resolveBasedTeam(
        { slug, name: definition.name, projectId: definition.project ?? null },
        base,
        definition.changes,
        this.agentReader(files),
      ).team,
    );
  }

  /** What a based team changes and the saved agents behind it, by the ids its members run under; as written, with no agents, while it cannot be put together. */
  private changesHere(
    files: TeamFiles,
    slug: string,
  ): {
    changes: TeamChanges;
    uses: Record<string, string>;
    baseUses: Record<string, string>;
  } {
    const document = files.teams.get(slug)?.document;
    if (document?.kind !== 'based') {
      return { changes: {}, uses: {}, baseUses: {} };
    }
    try {
      const { changes, uses, under } = this.wireOf(files, slug);
      return { changes: changes ?? {}, uses, baseUses: under.uses };
    } catch {
      return { changes: document.definition.changes, uses: {}, baseUses: {} };
    }
  }

  /** `changes` as the file of `slug` will hold them: each member's settings noted against the CLI it runs. */
  private asSaved(
    files: TeamFiles,
    slug: string,
    base: Team,
    changes: TeamChanges,
  ): TeamChanges {
    if (changes.members === undefined) {
      return changes;
    }
    const here = this.changesHere(files, slug);
    const added = new Map(
      (changes.add ?? []).map(({ id, uses }) => [id, uses]),
    );
    // A member is known by its saved agent: it may run under another id than the file's, and two agents may have had one id.
    const runIdOf = (id: string): string => {
      const agent = added.get(id) ?? here.baseUses[id];
      return (
        Object.keys(here.uses).find((other) => here.uses[other] === agent) ?? id
      );
    };
    const cliOf = new Map(
      base.members.map((member) => [member.id, member.agent]),
    );
    for (const ref of changes.add ?? []) {
      if (!cliOf.has(ref.id)) {
        cliOf.set(ref.id, this.agentReader(files)(ref.uses).agent);
      }
    }
    return {
      ...changes,
      members: Object.fromEntries(
        Object.entries(changes.members).map(([id, change]) => {
          const cli = cliOf.get(id);
          return [
            id,
            cli === undefined
              ? change
              : withForAgent(change, here.changes.members?.[runIdOf(id)], cli),
          ];
        }),
      ),
    };
  }

  private definitionAsSaved(
    files: TeamFiles,
    slug: string,
    base: Team,
    definition: BasedTeamDefinition,
  ): BasedTeamDefinition {
    return {
      ...definition,
      changes: this.asSaved(files, slug, base, definition.changes),
    };
  }

  private landBased(
    files: TeamFiles,
    slug: string,
    definition: BasedTeamDefinition,
    source: string | null,
    baseToCome?: Team,
  ): Promise<TeamWire> {
    const before = this.changesHere(files, slug).changes;
    checkRepeatedBlocks(
      definition.changes.instructionBlocks ?? [],
      () => before.instructionBlocks ?? [],
    );
    const base = baseToCome ?? this.ownTeamOf(files, definition.basedOn).team;
    const next = this.definitionAsSaved(files, slug, base, definition);
    this.checkBased(files, slug, next);
    return this.land(slug, [
      { path: this.fileFor(slug), content: serializeBasedTeam(next, source) },
    ]);
  }

  /** A whole team taken apart into its file and its agents', refused unless it reads back exactly as sent. */
  private planOf(
    files: TeamFiles,
    slug: string,
    team: Team,
    held: {
      before: OwnTeamDefinition | null;
      source: string | null;
      projectId: string | null;
      insteadOf: string | null;
    },
  ): { writes: FileWrite[]; after: TeamFiles } {
    const split = splitTeam(held.before, this.agentReader(files), team);
    const taken = new Set(split.members.flatMap(({ uses }) => uses ?? []));
    const writes: FileWrite[] = [];
    const nextAgents = new Map(files.agents.agents);
    const newIds = new Map<string, string>();
    const place = held.projectId === null ? {} : { project: held.projectId };
    for (const { id, memberId, agent } of split.agents) {
      if (id !== null) {
        const stored = files.agents.agents.get(id)!;
        const definition = agentAfter(
          stored.definition,
          agent,
          (base) => this.agents.wireOf(files.agents, base).agent,
        );
        const content = serializeAgentYaml(definition, stored.source);
        nextAgents.set(id, { id, definition, source: content });
        writes.push({ path: this.agents.pathOf(id), content });
        continue;
      }
      const same = [...files.agents.agents.values()].find(
        (stored) =>
          !taken.has(stored.id) &&
          !isBasedAgent(stored.definition) &&
          [null, held.projectId].includes(stored.definition.project ?? null) &&
          sameJson(agentPartOf(stored.definition), agent),
      );
      const newId =
        same?.id ?? this.agents.freeId(files.agents, agent.name, taken);
      taken.add(newId);
      newIds.set(memberId, newId);
      if (same === undefined) {
        const definition = { ...agent, ...place };
        const content = serializeAgentYaml(definition);
        nextAgents.set(newId, { id: newId, definition, source: content });
        writes.push({ path: this.agents.pathOf(newId), content });
      }
    }
    const definition: OwnTeamDefinition = {
      ...split.shell,
      ...place,
      ...(held.insteadOf === null ? {} : { insteadOf: held.insteadOf }),
      members: split.members.map(({ id, uses, changes }) =>
        refOf(id, uses ?? newIds.get(id)!, changes),
      ),
    };
    const after: TeamFiles = {
      ...files,
      agents: { ...files.agents, agents: nextAgents },
    };
    this.checkDefinition(after, definition);
    const back = resolveOwnTeam(definition, this.agentReader(after)).team;
    if (!sameJson(back, team)) {
      throw new InternalException(
        'TEAM_NOT_SPLIT',
        `Team '${slug}' would not read back as it was sent, so nothing was written`,
      );
    }
    const content = serializeOwnTeam(definition, held.source);
    // The team last: cut off between the two, no file names an agent that is not there yet.
    return {
      writes: [...writes, { path: this.fileFor(slug), content }],
      after: {
        ...after,
        teams: new Map(files.teams).set(slug, {
          document: { kind: 'own', definition },
          source: content,
        }),
      },
    };
  }

  private async land(
    slug: string,
    writes: readonly FileWrite[],
  ): Promise<TeamWire> {
    const before = await Promise.all(
      writes.map(({ path }) => readFile(path, 'utf8').catch(() => null)),
    );
    await this.agents.commit(writes);
    await this.announce(slug);
    const kept = new Set(
      writes.flatMap(({ content }) => [...avatarIdsIn(content)]),
    );
    if ((before.at(-1) ?? null) !== null) {
      void this.avatars?.sweep(
        new Set(
          before
            .flatMap((source) => [...avatarIdsIn(source)])
            .filter((id) => !kept.has(id)),
        ),
      );
    }
    return this.get(slug);
  }

  /**
   * Delete a team by the name the library lists its file under, whatever that
   * name holds. The file moves to `.backups/`, and one that cannot be moved
   * stays where it is. Its pictures stay with it: the copy names them.
   */
  async delete(slug: string): Promise<void> {
    await libraryLock.run(async () => {
      if (!(await this.slugs()).includes(slug)) {
        throw this.notFound(slug);
      }
      const based = await this.basedOn(slug);
      if (based.length > 0) {
        throw new ConflictException(
          'TEAM_HAS_BASED',
          `${namesOf(based)} ${based.length === 1 ? 'is' : 'are'} based on it`,
        );
      }
      try {
        await moveTeamToBackups(
          this.dir,
          slug,
          join(this.dir, `${slug}${TEAM_SUFFIX}`),
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          throw this.notFound(slug);
        }
        throw new BadRequestException(
          'TEAM_COPY_FAILED',
          `Not deleted, because no copy of its file could be kept: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
    await this.announce(slug);
  }

  private notFound(slug: string): NotFoundException {
    return new NotFoundException(
      'TEAM_NOT_FOUND',
      `No team '${slug}' in the library`,
    );
  }

  private async readSource(path: string, slug: string): Promise<string> {
    try {
      return await readFile(path, 'utf8');
    } catch {
      throw this.notFound(slug);
    }
  }

  /**
   * Whether the library holds a team under exactly `slug`. Read off the file
   * names, since the Mac's disk opens `dev-team` for `Dev-Team` too.
   */
  async has(slug: string): Promise<boolean> {
    return SLUG_RE.test(slug) && (await this.slugs()).includes(slug);
  }

  /** Every library team by its file name, one whose file no longer reads included. */
  async slugs(): Promise<string[]> {
    const files = await readdir(this.dir).catch((error: unknown): string[] => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    });
    return files
      .filter((file) => file.endsWith(TEAM_SUFFIX))
      .map((file) => file.slice(0, -TEAM_SUFFIX.length));
  }

  private async exists(path: string): Promise<boolean> {
    try {
      await lstat(path);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * The slug {@link create} would derive for `name` if it ran now — the same
   * reserved-base and `-N` walk as {@link createDerivedSlug}, asked by `stat`
   * and writing nothing. It describes the present only: a create landing
   * between this answer and the write takes the slug, and the later
   * `create(team, slug)` is refused `TEAM_EXISTS`.
   */
  async freeDerivedSlug(name: string): Promise<string> {
    for (const candidate of derivedSlugCandidates(slugifyTeamName(name))) {
      if (!(await this.exists(this.fileFor(candidate)))) {
        return candidate;
      }
    }
    throw new InternalException(
      'TEAM_SLUG_EXHAUSTED',
      'derived slug candidates never run out',
    );
  }
}

/**
 * The slugs a derived name is tried under, in order — the one walk
 * {@link TeamStoreService.createDerivedSlug} and `freeDerivedSlug` share,
 * so the slug a card names is the slug a create would pick.
 */
function* derivedSlugCandidates(base: string): Generator<string> {
  yield isReservedTeamSlug(base) ? `${base}-1` : base;
  for (let attempt = 2; ; attempt++) {
    yield `${base}-${attempt}`;
  }
}

export function entryOfTeam(
  slug: string,
  document: TeamDocument,
): LibraryEntry {
  if (document.kind === 'inline') {
    return {
      id: slug,
      name: document.team.name,
      projectId: document.place.project ?? null,
      basedOn: null,
      insteadOf: document.place.insteadOf ?? null,
    };
  }
  const { definition } = document;
  return {
    id: slug,
    name: definition.name,
    projectId: definition.project ?? null,
    basedOn: 'basedOn' in definition ? definition.basedOn : null,
    insteadOf: 'basedOn' in definition ? null : (definition.insteadOf ?? null),
  };
}

function asleepIn(
  _files: TeamFiles,
  document: TeamDocument,
  agentOf: AgentReader,
): string[] {
  return document.kind !== 'own'
    ? []
    : document.definition.members
        .filter((ref) => settingsAsleep(ref.changes, agentOf(ref.uses).agent))
        .map((ref) => ref.id);
}

function extrasOf(
  held: { document: TeamDocument } | undefined,
): Record<string, string> {
  return held?.document.kind === 'own'
    ? Object.fromEntries(
        held.document.definition.members.flatMap((ref) => {
          const text = ref.changes?.extraInstructions?.trim();
          return text ? [[ref.id, text]] : [];
        }),
      )
    : {};
}

function newBasedTeam(input: NewBasedTeam): BasedTeamDefinition {
  return {
    name: input.name,
    ...(input.projectId === null ? {} : { project: input.projectId }),
    basedOn: input.basedOn,
    changes: input.changes ?? {},
  };
}

function hashOf(sources: readonly string[]): string {
  return teamFileHash(sources.join('\0'));
}

/** The definition an agent's file takes when a team's change rewrote it: one based on another keeps the change as its own. */
function agentAfter(
  before: AgentDefinition,
  agent: SavedAgent,
  baseOf: (id: string) => SavedAgent,
): AgentDefinition {
  if (!isBasedAgent(before)) {
    const { name: _n, ...place } = placeOfAgent(before);
    return { ...agent, ...place };
  }
  const base = baseOf(before.basedOn);
  const change = differenceOf(
    { id: 'agent', ...base, name: agent.name },
    {
      id: 'agent',
      ...agent,
      role: base.role,
      character: base.character,
      avatar: base.avatar,
      commitEmail: base.commitEmail,
    },
  );
  if (change === null) {
    throw new BadRequestException(
      'TEAM_NOT_SPLIT',
      `${before.name} is based on ${base.name}, whose own instructions and settings it cannot replace here. Change ${base.name}, or make ${before.name} independent.`,
    );
  }
  const own = <K extends 'role' | 'character' | 'avatar' | 'commitEmail'>(
    key: K,
  ): Partial<Pick<SavedAgent, K>> =>
    sameJson(agent[key], base[key]) || agent[key] === undefined
      ? {}
      : ({ [key]: agent[key] } as Partial<Pick<SavedAgent, K>>);
  return {
    ...before,
    name: agent.name,
    changes: {
      ...change,
      ...own('role'),
      ...own('character'),
      ...own('avatar'),
      ...own('commitEmail'),
      ...(before.changes.callable === undefined
        ? {}
        : { callable: before.changes.callable }),
    },
  };
}

function placeOfAgent(before: AgentDefinition): {
  name: string;
  project?: string;
  insteadOf?: string;
  callable?: boolean;
} {
  if (isBasedAgent(before)) {
    return { name: before.name };
  }
  const { name, project, insteadOf, callable } = before;
  return {
    name,
    ...(project === undefined ? {} : { project }),
    ...(insteadOf === undefined ? {} : { insteadOf }),
    ...(callable === undefined ? {} : { callable }),
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
