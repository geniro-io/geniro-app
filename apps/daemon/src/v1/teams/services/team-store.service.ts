import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  InternalException,
  NotFoundException,
} from '@packages/common';
import { parseDocument } from 'yaml';

import { environment } from '../../../environments';
import { atomicCreate, atomicWrite } from '../../../utils/atomic-file';
import { checkRepeatedBlocks } from '../../agents/utils/instruction-policy';
import type { AgentKind } from '../../runs/runs.types';
import {
  SLUG_RE,
  type Team,
  TEAM_AGENT_KINDS,
  TEAM_PORTRAIT_SIZE,
  TEAM_SLUG_MAX_LENGTH,
  type TeamLocation,
  type TeamSummary,
  type TeamWire,
  TeamYamlSchema,
  type UnreadableTeam,
} from '../teams.types';
import { moveTeamToBackups } from '../utils/team-backup';
import { teamFileHash } from '../utils/team-hash';
import {
  TEAM_SCHEMA_FILE_NAME,
  teamJsonSchema,
} from '../utils/team-json-schema';
import { TEAM_SUFFIX, TEAMS_DIR_NAME } from '../utils/team-library-paths';
import { isReservedTeamSlug, slugifyTeamName } from '../utils/team-slug';
import { assertValidTeam } from '../utils/team-validate';
import {
  parseTeamYaml,
  parseTeamYamlDocument,
  serializeTeamYaml,
} from '../utils/team-yaml';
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

function portraitOf(team: Team): TeamSummary['portrait'] {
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

/**
 * The central team library: `*.team.yaml` files under the userData dir.
 * YAML is the source of truth (never SQLite); saves go through the
 * comment-preserving serializer and are validated (zod shape + the team
 * rules) before touching disk. Writes are atomic
 * (tmp + rename) so a crash never leaves a half-written team.
 */
@Injectable()
export class TeamStoreService {
  private readonly logger = new Logger(TeamStoreService.name);
  private readonly dir: string;

  /** Each library file as last seen here, by slug: what tells an outside edit from our own write. */
  private seen = new Map<string, string>();

  /** The save in flight per slug — see {@link save}. */
  private readonly saving = new Map<
    string,
    Promise<{ wire: TeamWire; dropped: Set<string> }>
  >();

  constructor(
    options: TeamStoreOptions = {},
    private readonly avatars?: AvatarStoreService,
    private readonly events?: TeamLibraryEventBus,
  ) {
    this.dir =
      options.teamsDir ?? join(environment.userDataDir, TEAMS_DIR_NAME);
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
    this.seen = await this.fileSignatures();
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
  async list(): Promise<TeamSummary[]> {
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
    teams: TeamSummary[];
    unreadable: UnreadableTeam[];
  }> {
    await mkdir(this.dir, { recursive: true });
    const teams: TeamSummary[] = [];
    const unreadable: UnreadableTeam[] = [];
    // Read + stat every file concurrently — a large library listed
    // sequentially pays one disk round-trip pair per team.
    await Promise.all(
      (await this.slugs()).map(async (slug): Promise<void> => {
        const path = join(this.dir, `${slug}${TEAM_SUFFIX}`);
        let source: string | null = null;
        let updatedAt = new Date(0).toISOString();
        const nameUsable =
          SLUG_RE.test(slug) && slug.length <= TEAM_SLUG_MAX_LENGTH;
        try {
          updatedAt = (await stat(path)).mtime.toISOString();
          source = await readFile(path, 'utf8');
          if (!nameUsable) {
            throw new Error(
              `Rename “${slug}${TEAM_SUFFIX}” to use this team: its file name may hold only letters, digits, - and _, ${TEAM_SLUG_MAX_LENGTH} at most.`,
            );
          }
          const team = parseTeamYaml(source);
          teams.push({
            slug,
            name: team.name,
            description: team.description ?? null,
            memberCount: team.members.length,
            stageCount: team.stages?.length ?? 0,
            agentCounts: agentCountsOf(team),
            portrait: portraitOf(team),
            updatedAt,
          });
        } catch (err) {
          // Deleted between the listing and the read: gone, not broken.
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            return;
          }
          unreadable.push({
            slug,
            name: (source === null ? null : statedNameOf(source)) ?? slug,
            path,
            nameUsable,
            reason: err instanceof Error ? err.message : String(err),
            updatedAt,
          });
        }
      }),
    );
    return { teams, unreadable };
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
    const path = this.fileFor(slug);
    // One read serves both the 404 mapping and the parse — a second read
    // could race a concurrent delete into a raw ENOENT instead of the 404.
    const source = await this.readSource(path, slug);
    return {
      slug,
      team: parseTeamYaml(source),
      hash: teamFileHash(source),
    };
  }

  /**
   * Create a new team; slug derived from the name when not supplied.
   * The file lands via an exclusive atomic commit ({@link atomicCreate}), so
   * concurrent creates can never share or clobber one file and a crash never
   * leaves a half-written library entry: an explicit-slug collision surfaces
   * as TEAM_EXISTS, a derived-slug collision retries the next suffix.
   */
  async create(team: Team, slug?: string): Promise<TeamWire> {
    assertValidTeam(team);
    checkRepeatedBlocks(team.instructionBlocks);
    await mkdir(this.dir, { recursive: true });
    const content = serializeTeamYaml(team);
    if (slug) {
      // Refused rather than suffixed: the caller NAMED this slug, so quietly
      // landing the file under another one would hand back an address it did
      // not ask for.
      if (isReservedTeamSlug(slug)) {
        throw new BadRequestException(
          'TEAM_SLUG_RESERVED',
          `'${slug}' is a route of the teams API and cannot be a team slug`,
        );
      }
      try {
        await atomicCreate(this.fileFor(slug), content);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
          throw new ConflictException(
            'TEAM_EXISTS',
            `Team '${slug}' already exists`,
          );
        }
        throw err;
      }
      await this.announce(slug);
      return { slug, team, hash: teamFileHash(content) };
    }
    const landed = await this.createDerivedSlug(
      slugifyTeamName(team.name),
      content,
    );
    await this.announce(landed);
    return { slug: landed, team, hash: teamFileHash(content) };
  }

  /**
   * Save (upsert) a team, preserving hand-written YAML comments.
   *
   * With `baseHash`, a file that has changed since that version is refused
   * (`TEAM_CHANGED`) rather than overwritten: the builder's autosave and
   * an analysis's applied change both write this file, and a save from a
   * stale copy would silently undo the other's.
   */
  async save(slug: string, team: Team, baseHash?: string): Promise<TeamWire> {
    // One save per slug at a time: the hash check and the write must not
    // interleave with another save's, or both could pass against the same
    // version and the later rename would silently win.
    const previous = this.saving.get(slug) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => this.saveNow(slug, team, baseHash));
    this.saving.set(slug, next);
    try {
      const { wire, dropped } = await next;
      await this.announce(slug);
      void this.avatars?.sweep(dropped);
      return wire;
    } finally {
      if (this.saving.get(slug) === next) {
        this.saving.delete(slug);
      }
    }
  }

  private async saveNow(
    slug: string,
    team: Team,
    baseHash: string | undefined,
  ): Promise<{ wire: TeamWire; dropped: Set<string> }> {
    assertValidTeam(team);
    await mkdir(this.dir, { recursive: true });
    const path = this.fileFor(slug);
    const existing = (await this.exists(path))
      ? await readFile(path, 'utf8')
      : null;
    if (
      baseHash !== undefined &&
      (existing === null || teamFileHash(existing) !== baseHash)
    ) {
      // A file deleted since the copy was read is a change too: writing it
      // back would resurrect a team the user removed.
      throw new ConflictException(
        'TEAM_CHANGED',
        existing === null
          ? `Team '${slug}' was deleted since this copy was read`
          : `Team '${slug}' changed since this copy was read — reload it before saving`,
      );
    }
    checkRepeatedBlocks(team.instructionBlocks, () =>
      existing === null ? [] : parseTeamYaml(existing).instructionBlocks,
    );
    const content = serializeTeamYaml(team, existing);
    await atomicWrite(path, content);
    const kept = avatarIdsIn(content);
    return {
      wire: { slug, team, hash: teamFileHash(content) },
      dropped: new Set(
        [...avatarIdsIn(existing)].filter((id) => !kept.has(id)),
      ),
    };
  }

  /**
   * Delete a team by the name the library lists its file under, whatever that
   * name holds. The file moves to `.backups/`, and one that cannot be moved
   * stays where it is. Its pictures stay with it: the copy names them.
   */
  async delete(slug: string): Promise<void> {
    if (!(await this.slugs()).includes(slug)) {
      throw this.notFound(slug);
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
    await this.announce(slug);
  }

  private notFound(slug: string): NotFoundException {
    return new NotFoundException(
      'TEAM_NOT_FOUND',
      `No team '${slug}' in the library`,
    );
  }

  /**
   * Copy an external `*.team.yaml` into the library (validated first). A
   * team still written as a node graph (a `.geniro.yaml` or an older export)
   * is converted and written in the team shape.
   */
  async importFrom(sourcePath: string): Promise<TeamWire> {
    const { team, content } = await this.readImport(sourcePath);
    await mkdir(this.dir, { recursive: true });
    const fileName = basename(sourcePath);
    const suffix = [TEAM_SUFFIX, LEGACY_TEAM_SUFFIX].find((s) =>
      fileName.endsWith(s),
    );
    const importedName = suffix ? fileName.slice(0, -suffix.length) : team.name;
    // A team file lands verbatim — the user's comments come along. The slug
    // commits through the same exclusive loop as create(): a stat-then-write
    // here was a TOCTOU that let a racing writer on the same slug be clobbered.
    const slug = await this.createDerivedSlug(
      slugifyTeamName(importedName),
      content,
    );
    await this.announce(slug);
    return { slug, team, hash: teamFileHash(content) };
  }

  /** What {@link importFrom} would write for `sourcePath`, read and checked, with nothing written. */
  async previewImport(
    sourcePath: string,
  ): Promise<{ team: Team; hash: string }> {
    const { team, content } = await this.readImport(sourcePath);
    return { team, hash: teamFileHash(content) };
  }

  private async readImport(
    sourcePath: string,
  ): Promise<{ team: Team; content: string }> {
    let source: string;
    try {
      source = await readFile(sourcePath, 'utf8');
    } catch {
      throw new BadRequestException(
        'TEAM_IMPORT_UNREADABLE',
        `Cannot read ${sourcePath}`,
      );
    }
    const { team, legacyNotes } = parseTeamYamlDocument(source);
    if (legacyNotes !== null) {
      const strict = TeamYamlSchema.safeParse(team);
      if (!strict.success) {
        throw new BadRequestException(
          'TEAM_YAML_INVALID',
          `Converted from a node graph, this team would not load: ${strict.error.issues
            .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
            .join('; ')}`,
        );
      }
    }
    assertValidTeam(team);
    return {
      team,
      content: legacyNotes === null ? source : serializeTeamYaml(team),
    };
  }

  /** Export a library team to an external path chosen by the user. */
  async exportTo(slug: string, targetPath: string): Promise<void> {
    if (!/\.ya?ml$/i.test(targetPath)) {
      throw new BadRequestException(
        'TEAM_EXPORT_FAILED',
        'Export target must be a .yaml file',
      );
    }
    const path = this.fileFor(slug);
    const source = await this.readSource(path, slug);
    try {
      await writeFile(targetPath, source, 'utf8');
    } catch {
      throw new BadRequestException(
        'TEAM_EXPORT_FAILED',
        `Cannot write ${targetPath}`,
      );
    }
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
      await stat(path);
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

  /**
   * Land `content` at the first free suffixed candidate of `base` through the
   * exclusive {@link atomicCreate} commit — the one slug-allocation path shared
   * by create() and importFrom(), so no sibling reintroduces the
   * check-then-rename TOCTOU a stat loop + rename-over had.
   *
   * A base a ROUTE owns (`runs`, `import`) starts at `-1` rather than being
   * tried as-is: the file would land, list and then never open, because the
   * static route answers its address (see `RESERVED_TEAM_SLUGS`).
   */
  private async createDerivedSlug(
    base: string,
    content: string,
  ): Promise<string> {
    for (const candidate of derivedSlugCandidates(base)) {
      try {
        await atomicCreate(this.fileFor(candidate), content);
        return candidate;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
          throw err;
        }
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
