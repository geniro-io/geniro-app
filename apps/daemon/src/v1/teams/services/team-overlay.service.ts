import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  BadRequestException,
  BaseException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { detailField, detailOf } from '../../../utils/error-detail';
import {
  type LibraryEntry,
  namesOf,
  standInsOf,
} from '../../agent-library/utils/library-scope';
import { clipCardText } from '../../agents/utils/resource-card-values';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Project } from '../../projects/entity/project.entity';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import type { AgentKind } from '../../runs/runs.types';
import {
  type ProjectCliProfiles,
  type Team,
  TEAM_SLUG_MAX_LENGTH,
  type TeamChanges,
  TeamChangesSchema,
  type TeamOverlayMemberSettings,
  type TeamOverlaySnapshot,
  type TeamSummary,
  type TeamWire,
} from '../teams.types';
import { firstLineOf } from '../utils/config-dir-redaction';
import { type OverlayView, overlayView } from '../utils/overlay-view';
import type { BuilderOverlayRef } from '../utils/team-chat-instructions';
import { shownTeamNames } from '../utils/team-names';
import {
  changedMember,
  changesText,
  sameChanges,
  teamFileDiff,
} from '../utils/team-overlay';
import { placeEdit } from '../utils/team-placing';
import { blockScopeOf, ledTeam } from '../utils/team-resolve';
import { slugifyTeamName } from '../utils/team-slug';
import { asOwnChanges } from '../utils/team-split';
import { underHome } from '../utils/under-home';
import { type TeamFiles, TeamStoreService } from './team-store.service';

export interface EffectiveTeam {
  /** The team the run is filed under: the base of one based on another. */
  slug: string;
  /** That team as every project shares it. */
  base: Team;
  team: Team;
  /** What the team based on it changed; null when the run works on the team itself. */
  overlay: TeamOverlaySnapshot | null;
}

export interface StoredChanges {
  overlay: TeamChanges;
  hash: string;
}

/** Differences an agent proposed, checked against the team and the file as they stand. */
export type PreparedOverlayChange =
  | {
      ok: true;
      overlay: TeamChanges;
      current: StoredChanges | null;
      effective: Team;
      diffText: string;
      view: OverlayView | null;
      /** The based team it changes; null when the project has none yet. */
      child: { slug: string; name: string } | null;
    }
  | { ok: false; code: string; message: string };

/** Puts the folder behind every `configDir` an overlay names, given the teams whose profiles it may keep. */
export type OverlayProfileResolver = (
  overlay: TeamChanges,
  recorded: readonly Team[],
) => Promise<
  | { ok: true; value: TeamChanges }
  | { ok: false; code: string; message: string }
>;

/** What one based team would change of its own, ready for a card. */
export interface OwnChange {
  child: string;
  name: string;
  projectId: string | null;
  overlay: TeamChanges;
  baseHash: string;
  diffText: string;
  view: OverlayView | null;
}

export interface WrittenOverlay {
  /** The based team it was written to. */
  child: string;
  overlay: TeamChanges;
  hash: string;
  backup: string | null;
  /** The file as it was; null when this write made it. */
  before: string | null;
  /** The project's worker before this write made its first based team. */
  workerBefore: string | null;
}

/** What one project makes of a team: the team itself, and the one based on it that works there. */
interface ProjectTeam {
  base: LibraryEntry;
  child: LibraryEntry | null;
  /** Whether the project works on either by default. */
  active: boolean;
}

/**
 * What a team name means where a run works: the team itself, or the
 * project's own team based on it. Agents still speak of "this project's
 * overlay of a team" by the team and the project; here that is the based
 * team living in that project, made on the first write.
 */
@Injectable()
export class TeamOverlayService
  implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(TeamOverlayService.name);
  private subscription: { unsubscribe(): void } | null = null;

  constructor(
    private readonly store: TeamStoreService,
    private readonly projects: ProjectDao,
    private readonly em: EntityManager,
    private readonly projectEvents?: ProjectEventBus,
  ) {}

  onModuleInit(): void {
    this.subscription =
      this.projectEvents?.allChanges().subscribe(({ projectId }) => {
        void this.dropIfProjectGone(projectId);
      }) ?? null;
  }

  onApplicationBootstrap(): void {
    void this.sweepOrphans();
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /** Teams and agents of projects deleted while the daemon was down, moved to the backups. */
  async sweepOrphans(): Promise<string[]> {
    let projects: string[];
    try {
      projects = await this.store.projectsNamed();
    } catch (error) {
      this.logger.warn(
        `teams and agents of deleted projects not swept: ${messageOf(error)}`,
      );
      return [];
    }
    const swept: string[] = [];
    for (const projectId of projects) {
      if (await this.dropIfProjectGone(projectId)) {
        swept.push(projectId);
      }
    }
    return swept;
  }

  /** A deleted project's own teams and agents go with it, into the backups. */
  async dropIfProjectGone(projectId: string): Promise<boolean> {
    try {
      if ((await this.projects.getById(projectId, this.em.fork())) !== null) {
        return false;
      }
      const gone = await this.store.retireProject(projectId);
      return gone.teams.length + gone.agents.length > 0;
    } catch (error) {
      this.logger.warn(
        `the teams and agents of deleted project ${projectId} were not moved: ${messageOf(error)}`,
      );
      return false;
    }
  }

  /** What `projectId`'s team based on `slug` keeps of its own, or null while it has none. */
  async storedOverlay(
    slug: string,
    projectId: string,
  ): Promise<StoredChanges | null> {
    const files = await this.store.files();
    const { child } = await this.placeOf(files, slug, projectId);
    return child === null ? null : this.changesIn(files, child.id);
  }

  /** Why `slug` cannot start in `projectId`, whatever keeps it from being put together; null when it would. */
  async refusalOf(
    slug: string,
    projectId: string,
  ): Promise<{ reason: string; detail?: string } | null> {
    try {
      await this.effectiveBySlug(slug, projectId);
      return null;
    } catch (error) {
      if (!(error instanceof BaseException)) {
        this.logger.warn(`team ${slug} not checked: ${messageOf(error)}`);
        return { reason: 'This team cannot be read.' };
      }
      const detail = detailOf(error);
      return {
        reason: error.message,
        ...(detail === null ? {} : { detail }),
      };
    }
  }

  /** Whether `projectId` works by default on `slug`, or on its own team based on the same one. */
  async isDefaultTeam(slug: string, projectId: string): Promise<boolean> {
    const files = await this.store.files();
    const project = await this.projects.getById(projectId, this.em.fork());
    return (
      project?.teamSlug !== null &&
      project?.teamSlug !== undefined &&
      this.baseOf(files, project.teamSlug) === this.baseOf(files, slug)
    );
  }

  /** The projects that work by default on `slug` or on a team based on it. */
  async projectsOn(slug: string): Promise<Project[]> {
    const [files, projects] = await Promise.all([
      this.store.files(),
      this.projects.listAll(this.em.fork()),
    ]);
    const base = this.baseOf(files, slug);
    return projects.filter(
      (project) =>
        project.teamSlug !== null &&
        this.baseOf(files, project.teamSlug) === base,
    );
  }

  async projectName(projectId: string): Promise<string> {
    return (await this.requireProject(projectId)).name;
  }

  /**
   * Parse differences an agent sent for `projectId`'s own version of `slug`,
   * refuse ones its runs would not use or the team cannot take, and diff them
   * against the file as it stands. `team` may be a version of the shared team
   * the same card writes.
   */
  async prepareChange(
    slug: string,
    team: Team,
    projectId: string,
    proposed: unknown,
    options: { resolveProfiles?: OverlayProfileResolver } = {},
  ): Promise<PreparedOverlayChange> {
    const parsed = TeamChangesSchema.safeParse(proposed);
    if (!parsed.success) {
      return {
        ok: false,
        code: 'TEAM_OVERLAY_INVALID',
        message: parsed.error.issues
          .slice(0, 5)
          .map((issue) => `overlay.${issue.path.join('.')}: ${issue.message}`)
          .join('; '),
      };
    }
    const files = await this.store.files();
    const place = await this.placeOf(files, slug, projectId);
    if (!place.active) {
      return {
        ok: false,
        code: 'OVERLAY_INACTIVE',
        message: `the project does not default to team '${slug}', so its runs would not use this overlay`,
      };
    }
    const child = {
      slug: place.child?.id ?? place.base.id,
      name: place.child?.name ?? place.base.name,
      projectId,
    };
    let current: StoredChanges | null;
    try {
      current =
        place.child === null ? null : this.changesIn(files, place.child.id);
    } catch (error) {
      return {
        ok: false,
        code: 'TEAM_OVERLAY_UNREADABLE',
        message: firstLineOf(messageOf(error)),
      };
    }
    const effectiveOf = (changes: TeamChanges): Team =>
      this.store.previewChanges(
        files,
        child,
        { slug: place.base.id, team },
        changes,
      );
    let next: TeamChanges = parsed.data;
    if (options.resolveProfiles !== undefined) {
      const resolved = await options.resolveProfiles(next, [
        team,
        ...recorded(current, effectiveOf),
      ]);
      if (!resolved.ok) {
        return resolved;
      }
      next = resolved.value;
    }
    let effective: Team;
    try {
      effective = effectiveOf(next);
    } catch (error) {
      return {
        ok: false,
        code: 'TEAM_OVERLAY_INVALID',
        message: messageOf(error),
      };
    }
    return {
      ok: true,
      overlay: next,
      current,
      effective,
      diffText:
        place.child === null || current === null
          ? await this.newFileDiff(files, place.base, projectId, next, team)
          : this.fileDiff(files, place.child.id, current.overlay, next, team),
      view: viewOf(current?.overlay ?? {}, next, effectiveOf),
      child:
        place.child === null
          ? null
          : { slug: place.child.id, name: place.child.name },
    };
  }

  /** Why `worker` cannot be what works by default in `projectId` (null = a project not made yet), or null. */
  async workerRefusal(
    worker: { teamSlug: string } | { agentId: string },
    projectId: string | null,
  ): Promise<string | null> {
    const files = await this.store.files();
    const [id, entries, noun] =
      'teamSlug' in worker
        ? ([worker.teamSlug, this.store.entriesOf(files), 'team'] as const)
        : ([
            worker.agentId,
            this.store.agents.entriesOf(files.agents),
            'saved agent',
          ] as const);
    const entry = entries.find((held) => held.id === id);
    return entry === undefined
      ? `no ${noun} named ${id} in the library`
      : entry.projectId !== null && entry.projectId !== projectId
        ? `${entry.name} lives in another project`
        : null;
  }

  /** The teams based on `slug`, by name: what a change to it reaches beside itself. */
  async reaches(slug: string): Promise<string[]> {
    return (await this.store.basedOn(slug)).map((entry) => entry.name);
  }

  /**
   * A change of the shared team `slug` kept by `projectId`'s own team
   * instead; null when the project has none, or the change moves something
   * only the shared team or an agent holds.
   */
  async onlyHere(
    slug: string,
    before: Team,
    after: Team,
    projectId: string,
  ): Promise<OwnChange | null> {
    const files = await this.store.files();
    const { child } = await this.placeOf(files, slug, projectId);
    if (child === null || child.id === slug) {
      return null;
    }
    const current = this.changesIn(files, child.id);
    const changes = asOwnChanges(before, after, current.overlay);
    if (changes === null) {
      return null;
    }
    const place = {
      slug: child.id,
      name: child.name,
      projectId: child.projectId,
    };
    const effectiveOf = (own: TeamChanges): Team =>
      this.store.previewChanges(files, place, { slug, team: before }, own);
    try {
      effectiveOf(changes);
    } catch {
      return null;
    }
    return ownChange(
      child,
      current,
      changes,
      this.fileDiff(files, child.id, current.overlay, changes, before),
      effectiveOf,
    );
  }

  /** The diff of a based team's own file as {@link writeOverlay} leaves it; empty when nothing it says changes. */
  private fileDiff(
    files: TeamFiles,
    slug: string,
    before: TeamChanges,
    after: TeamChanges,
    base: Team,
  ): string {
    return sameChanges(before, after)
      ? ''
      : teamFileDiff(
          this.store.previewFile(
            files,
            slug,
            this.store.changesOf(files, slug)!,
            after,
            base,
          ),
        );
  }

  /** The same for a project with no team of its own yet, whose file the write makes. */
  private async newFileDiff(
    files: TeamFiles,
    base: LibraryEntry,
    projectId: string,
    changes: TeamChanges,
    team: Team,
  ): Promise<string> {
    if (sameChanges({}, changes)) {
      return '';
    }
    const { name, wanted } = projectTeamNames(
      base.id,
      base.name,
      (await this.requireProject(projectId)).name,
    );
    return teamFileDiff(
      await this.store.previewNewFile(
        files,
        { name, basedOn: base.id, projectId, changes },
        wanted,
        team,
      ),
    );
  }

  /** An edit of the based team `slug` as it runs, put where each part lives. */
  async placeEdit(
    slug: string,
    after: Team,
  ): Promise<{ base: string; team: Team; own: OwnChange }> {
    const files = await this.store.files();
    const { base, child } = await this.placeOf(files, slug, '');
    if (child === null) {
      throw new BadRequestException(
        'TEAM_NOT_BASED',
        `Team '${slug}' is not based on another`,
      );
    }
    const current = this.changesIn(files, child.id);
    const place = {
      slug: child.id,
      name: child.name,
      projectId: child.projectId,
    };
    const placed = placeEdit({
      base: this.store.wireOf(files, base.id).team,
      changes: current.overlay,
      before: this.store.wireOf(files, child.id).team,
      after,
      scope: blockScopeOf(child.id, child.projectId),
      assembled: (edit) =>
        this.store.previewChanges(
          files,
          place,
          { slug: base.id, team: edit.base },
          edit.changes,
        ),
    });
    return {
      base: base.id,
      team: placed.base,
      own: ownChange(
        child,
        current,
        placed.changes,
        this.fileDiff(
          files,
          child.id,
          current.overlay,
          placed.changes,
          placed.base,
        ),
        (own) =>
          this.store.previewChanges(
            files,
            place,
            { slug: base.id, team: placed.base },
            own,
          ),
      ),
    };
  }

  /**
   * Write what a project's own version of `slug` changes, against the version
   * the caller read (null when it saw none). The first write makes the
   * project's based team, and a project that worked on the base moves to it.
   */
  async writeOverlay(
    slug: string,
    projectId: string,
    overlay: TeamChanges,
    baseHash: string | null,
    baseToCome?: Team,
  ): Promise<WrittenOverlay> {
    const files = await this.store.files();
    const { child } = await this.placeOf(files, slug, projectId);
    if (child !== null) {
      const written = await this.store.replaceChanges(
        child.id,
        overlay,
        baseHash ?? '',
        baseToCome,
      );
      return {
        child: child.id,
        overlay,
        ...written,
        workerBefore: null,
      };
    }
    if (baseHash !== null) {
      throw new ConflictException(
        'TEAM_OVERLAY_CHANGED',
        'What this project changes was removed since this copy was read',
      );
    }
    const project = await this.requireProject(projectId);
    const made = await this.createFor(
      slug,
      { projectId, changes: overlay },
      baseToCome,
    );
    const file = this.store.changesOf(await this.store.files(), made.slug)!;
    return {
      child: made.slug,
      overlay,
      hash: file.hash,
      backup: null,
      before: null,
      workerBefore: project.teamSlug,
    };
  }

  /**
   * A new team based on `slug`. A project that works on `slug` goes on with
   * the one that stood in for it there already, else with the new one.
   */
  async createFor(
    slug: string,
    input: { name?: string; projectId: string | null; changes?: TeamChanges },
    baseToCome?: Team,
  ): Promise<TeamWire> {
    const base = await this.store.get(slug);
    const project =
      input.projectId === null
        ? null
        : await this.requireProject(input.projectId);
    const derived =
      project === null
        ? null
        : projectTeamNames(slug, base.team.name, project.name);
    const works =
      project?.teamSlug === slug
        ? standInsOf(
            this.store.entriesOf(await this.store.files()),
            slug,
            project.id,
          )
        : [];
    const made = await this.store.createBased(
      {
        name: input.name ?? derived?.name ?? base.team.name,
        basedOn: slug,
        projectId: input.projectId,
        ...(input.changes === undefined ? {} : { changes: input.changes }),
      },
      input.name === undefined ? derived?.wanted : undefined,
      baseToCome,
    );
    if (project?.teamSlug === slug) {
      await this.setWorker(
        project.id,
        works.length === 1 ? works[0]!.id : made.slug,
      );
    }
    return made;
  }

  private async setWorker(projectId: string, slug: string): Promise<void> {
    const em = this.em.fork();
    const project = await this.projects.getById(projectId, em);
    if (project !== null) {
      project.teamSlug = slug;
      await em.flush();
      this.projectEvents?.publish({ projectId });
    }
  }

  /**
   * The project's differences first, then the team through `writeTeam`; a team
   * write that fails puts them back as they were, so the pair is never half
   * written.
   */
  async writeWithTeam<T>(
    slug: string,
    projectId: string,
    overlay: TeamChanges,
    baseHash: string | null,
    team: Team,
    writeTeam: () => Promise<T>,
  ): Promise<{ overlay: WrittenOverlay; team: T }> {
    const written = await this.writeOverlay(
      slug,
      projectId,
      overlay,
      baseHash,
      team,
    );
    try {
      return { overlay: written, team: await writeTeam() };
    } catch (error) {
      await this.undo(projectId, written);
      throw error;
    }
  }

  private async undo(
    projectId: string,
    written: WrittenOverlay,
  ): Promise<void> {
    try {
      if (written.workerBefore !== null) {
        await this.setWorker(projectId, written.workerBefore);
      }
      if (
        !(await this.store.putBack(written.child, written.before, written.hash))
      ) {
        this.logger.warn(
          `${written.child} was not put back after the team write failed: it changed meanwhile`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `${written.child} could not be put back after the team write failed: ${messageOf(error)}`,
      );
    }
  }

  /**
   * What a builder chat on `slug` is told about the teams based on it: the
   * one it edits when bound to `projectId`, and every other one read-only.
   */
  async builderRefs(
    slug: string,
    projectId: string | null,
  ): Promise<{
    overlay?: BuilderOverlayRef;
    otherOverlays: BuilderOverlayRef[];
  }> {
    const files = await this.store.files();
    const base = this.baseOf(files, slug);
    const names = await this.projectNames();
    const refOf = (entry: LibraryEntry): BuilderOverlayRef => ({
      name: entry.name,
      projectName:
        entry.projectId === null ? null : (names.get(entry.projectId) ?? null),
      path: this.store.locate(entry.id).path,
      active: true,
    });
    const children = this.childrenOf(files, base);
    if (projectId === null) {
      return { otherOverlays: children.map(refOf) };
    }
    const { child, active } = await this.placeOf(files, slug, projectId);
    return {
      overlay: {
        ...(child === null
          ? { name: null, path: null }
          : { name: child.name, path: this.store.locate(child.id).path }),
        projectName: names.get(projectId) ?? projectId,
        active,
      },
      otherOverlays: children
        .filter((entry) => entry.id !== child?.id)
        .map(refOf),
    };
  }

  /** Every team based on `slug` with what it changes, as an `overlay` is sent; `source` is null for a file that cannot be read. */
  async overlaySources(slug: string): Promise<
    {
      slug: string;
      name: string;
      projectId: string | null;
      projectName: string | null;
      source: string | null;
    }[]
  > {
    const files = await this.store.files();
    const names = await this.projectNames();
    return this.childrenOf(files, slug).map((entry) => ({
      slug: entry.id,
      name: entry.name,
      projectId: entry.projectId,
      projectName:
        entry.projectId === null ? null : (names.get(entry.projectId) ?? null),
      source: this.sourceOf(files, entry.id),
    }));
  }

  /** The file `projectId`'s own version of `slug` is kept in, or null while it has none. */
  async overlayPathOf(slug: string, projectId: string): Promise<string | null> {
    const { child } = await this.placeOf(
      await this.store.files(),
      slug,
      projectId,
    );
    return child === null ? null : this.store.locate(child.id).path;
  }

  /**
   * The team a run named `slug` in `projectId` works on: the project's own
   * one based on it, else itself. Refuses `TEAM_NOT_HERE` for a team of
   * another project, `TEAM_SEVERAL_HERE` when the project has more than one
   * to put in its place, and whatever keeps the team from being put together.
   * A slug the library does not hold runs `team` as it was given.
   */
  async effective(
    slug: string,
    team: Team,
    projectId: string | null,
  ): Promise<EffectiveTeam> {
    const files = await this.store.files();
    const entries = this.store.entriesOf(files);
    const project =
      projectId === null
        ? null
        : await this.projects.getById(projectId, this.em.fork());
    const found = await this.store.lookUp(
      slug,
      projectId,
      project?.teamSlug ?? null,
    );
    if (found.kind === 'missing') {
      return { slug, base: team, team, overlay: null };
    }
    if (found.kind === 'elsewhere') {
      throw new BadRequestException(
        'TEAM_NOT_HERE',
        `${clipCardText(team.name, SENTENCE_NAME_MAX)} lives in another project, so it cannot work here.`,
      );
    }
    if (found.kind === 'several') {
      throw new BadRequestException(
        'TEAM_SEVERAL_HERE',
        `${namesOf(found.entries)} all stand in for ${team.name} in this project. Pick the one that works here by default.`,
      );
    }
    const entry = entries.find(({ id }) => id === found.id)!;
    return this.namingBroken(entry, () => {
      const wire =
        found.id === slug && entry.basedOn === null
          ? { team, projectId: entry.projectId }
          : this.store.wireOf(files, found.id);
      if (entry.basedOn === null) {
        return {
          slug: found.id,
          base: wire.team,
          team: wire.team,
          overlay: null,
        };
      }
      const file = this.store.changesOf(files, found.id)!;
      return {
        slug: entry.basedOn,
        base: this.store.wireOf(files, entry.basedOn).team,
        team: ledTeam(wire.team),
        overlay: {
          projectId: entry.projectId ?? '',
          hash: file.hash,
          overlay: file.definition.changes,
          child: found.id,
          name: entry.name,
        },
      };
    });
  }

  /**
   * A saved agent working alone, as a team of one: the project's own agent in
   * its base's place, with what the user changed for this chat laid over it.
   */
  async agentAlone(
    agentId: string,
    projectId: string | null,
    settings?: TeamOverlayMemberSettings,
  ): Promise<{ agentId: string; team: Team; location: string | null }> {
    const files = await this.store.files();
    const project =
      projectId === null
        ? null
        : await this.projects.getById(projectId, this.em.fork());
    const found = await this.store.agents.lookUp(
      agentId,
      projectId,
      project?.agentId ?? null,
    );
    if (found.kind === 'missing') {
      throw new NotFoundException(
        'AGENT_NOT_FOUND',
        `No saved agent '${agentId}'`,
      );
    }
    if (found.kind === 'elsewhere') {
      throw new BadRequestException(
        'AGENT_NOT_HERE',
        `The agent '${agentId}' lives in another project, so it cannot work here.`,
      );
    }
    if (found.kind === 'several') {
      throw new BadRequestException(
        'AGENT_SEVERAL_HERE',
        `${namesOf(found.entries)} all stand in for '${agentId}' in this project. Pick the one that works here by default.`,
      );
    }
    const { agent, location } = this.store.agents.wireOf(
      files.agents,
      found.id,
    );
    const member = { id: found.id, ...agent };
    return {
      agentId: found.id,
      location,
      team: {
        name: agent.name,
        members: [
          settings === undefined ? member : changedMember(member, { settings }),
        ],
        triggers: [{ kind: 'first-message', member: found.id }],
        instructionBlocks: [],
      },
    };
  }

  /** Every team of the library that loads, with what each is called where its project is said already. */
  async list(): Promise<TeamSummary[]> {
    const teams = await this.store.list();
    const shown = shownTeamNames(
      teams,
      await this.projects.listAll(this.em.fork()),
    );
    return teams.map((team) => ({
      ...team,
      shownName: shown.get(team.slug) ?? team.name,
    }));
  }

  /** The team the name `slug` means in `projectId`, and the base a run of it is filed under. */
  async teamHere(
    slug: string,
    projectId: string,
  ): Promise<{ slug: string; base: string }> {
    const project = await this.projects.getById(projectId, this.em.fork());
    const found = await this.store.lookUp(
      slug,
      projectId,
      project?.teamSlug ?? null,
    );
    const id = found.kind === 'found' ? found.id : slug;
    return { slug: id, base: this.baseOf(await this.store.files(), id) };
  }

  /** The saved agent the name `agentId` means in `projectId`. */
  async agentHere(agentId: string, projectId: string): Promise<string> {
    const project = await this.projects.getById(projectId, this.em.fork());
    const found = await this.store.agents.lookUp(
      agentId,
      projectId,
      project?.agentId ?? null,
    );
    return found.kind === 'found' ? found.id : agentId;
  }

  /** Whether a run of this agent goes to another machine, so nothing is cut for it here. */
  async worksElsewhere(agentId: string, projectId: string): Promise<boolean> {
    return (await this.locationOf(agentId, projectId)) !== null;
  }

  /** The machine a run of this agent goes to; null for this Mac. One that cannot be read says so at its start. */
  async locationOf(agentId: string, projectId: string): Promise<string | null> {
    try {
      return (await this.agentAlone(agentId, projectId)).location;
    } catch {
      return null;
    }
  }

  /** Why the saved agent cannot start in `projectId`, or null. */
  async agentRefusalOf(
    agentId: string,
    projectId: string,
  ): Promise<{ reason: string } | null> {
    try {
      await this.agentAlone(agentId, projectId);
      return null;
    } catch (error) {
      if (!(error instanceof BaseException)) {
        this.logger.warn(`agent ${agentId} not checked: ${messageOf(error)}`);
        return { reason: 'This agent cannot be read.' };
      }
      return { reason: error.message };
    }
  }

  /** The library's current copy of `slug` as its page shows it, and the project it lives in: a lead may be missing. */
  async asWritten(
    slug: string,
  ): Promise<{ team: Team; projectId: string | null }> {
    const { team, projectId } = this.store.wireOf(
      await this.store.files(),
      slug,
    );
    return { team, projectId };
  }

  /** {@link effective} for the library's current copy of `slug`. */
  async effectiveBySlug(
    slug: string,
    projectId: string | null,
  ): Promise<EffectiveTeam> {
    const files = await this.store.files();
    const entry = this.store.entriesOf(files).find(({ id }) => id === slug);
    const team =
      entry === undefined
        ? this.store.wireOf(files, slug).team
        : await this.namingBroken(
            entry,
            () => this.store.wireOf(files, slug).team,
          );
    return this.effective(slug, team, projectId);
  }

  /**
   * The CLI profiles `projectId`'s runs use: those of its agent, or of every
   * member and backup of its team. A team or an agent that cannot be read
   * adds none.
   */
  async cliProfilesForProject(projectId: string): Promise<ProjectCliProfiles> {
    const project = await this.requireProject(projectId);
    const profiles: ProjectCliProfiles['profiles'] = [];
    const add = (
      agentKind: AgentKind,
      dir: string | null | undefined,
    ): void => {
      const value = dir ?? null;
      if (!profiles.some((p) => p.agentKind === agentKind && p.dir === value)) {
        profiles.push({ agentKind, dir: value });
      }
    };
    if (project.agentKind !== null) {
      add(project.agentKind, project.configDir);
    }
    try {
      const members =
        project.teamSlug !== null
          ? (await this.effectiveBySlug(project.teamSlug, projectId)).team
              .members
          : project.agentId !== null
            ? [(await this.store.agents.get(project.agentId)).agent]
            : [];
      for (const member of members) {
        add(member.agent, member.configDir);
        for (const backup of member.pool ?? []) {
          add(backup.agent, backup.configDir);
        }
      }
    } catch (error) {
      if (!(error instanceof BaseException)) {
        throw error;
      }
    }
    return { folder: project.folder, profiles };
  }

  private sourceOf(files: TeamFiles, slug: string): string | null {
    try {
      return changesText(this.changesIn(files, slug).overlay);
    } catch {
      return null;
    }
  }

  private baseOf(files: TeamFiles, slug: string): string {
    const document = files.teams.get(slug)?.document;
    return document?.kind === 'based' ? document.definition.basedOn : slug;
  }

  private childrenOf(files: TeamFiles, slug: string): LibraryEntry[] {
    return this.store
      .entriesOf(files)
      .filter((entry) => entry.basedOn === slug);
  }

  private async placeOf(
    files: TeamFiles,
    slug: string,
    projectId: string,
  ): Promise<ProjectTeam> {
    const project = await this.projects.getById(projectId, this.em.fork());
    const entries = this.store.entriesOf(files);
    const baseSlug = this.baseOf(files, slug);
    const base = entries.find((entry) => entry.id === baseSlug) ?? {
      id: baseSlug,
      name: baseSlug,
      projectId: null,
      basedOn: null,
      insteadOf: null,
    };
    const named = entries.find(
      (entry) => entry.id === slug && entry.basedOn !== null,
    );
    const worker = entries.find((entry) => entry.id === project?.teamSlug);
    const here = this.childrenOf(files, baseSlug).filter(
      (entry) => entry.projectId === projectId,
    );
    const child =
      named ??
      (worker?.basedOn === baseSlug
        ? worker
        : here.length === 1
          ? here[0]!
          : null);
    return {
      base,
      child,
      active:
        named !== undefined ||
        worker?.id === baseSlug ||
        worker?.basedOn === baseSlug,
    };
  }

  private changesIn(files: TeamFiles, slug: string): StoredChanges {
    const file = this.store.changesOf(files, slug)!;
    if (file.definition.unread !== undefined) {
      throw new BadRequestException(
        'TEAM_OVERLAY_UNREADABLE',
        file.definition.unread,
      );
    }
    return { overlay: file.definition.changes, hash: file.hash };
  }

  /**
   * A team that cannot be put together, told in one short sentence naming it.
   * The file to fix and the first line of why go beside it, in the error's
   * `detail` field.
   */
  private async namingBroken<T>(
    entry: LibraryEntry,
    read: () => T,
  ): Promise<T> {
    try {
      return read();
    } catch (error) {
      if (
        !(error instanceof BaseException) ||
        error.errorCode === 'TEAM_LEAD_MISSING'
      ) {
        throw error;
      }
      const missing =
        error.errorCode === 'AGENT_NOT_FOUND'
          ? `: ${error.message.charAt(0).toLowerCase()}${error.message.slice(1)} in the library`
          : '';
      throw new BaseException(error.errorCode, 400, {
        description: `Team “${clipCardText(entry.name, SENTENCE_NAME_MAX)}” can’t be put together${missing}.`,
        fields: [
          detailField(
            `${underHome(this.store.locate(entry.id).path)}\n${firstLineOf(error.message)}`,
          ),
        ],
      });
    }
  }

  private async projectNames(): Promise<Map<string, string>> {
    const projects = await this.projects.listAll(this.em.fork());
    return new Map(projects.map((project) => [project.id, project.name]));
  }

  private async requireProject(projectId: string): Promise<Project> {
    const project = await this.projects.getById(projectId, this.em.fork());
    if (project === null) {
      throw new NotFoundException(
        'PROJECT_NOT_FOUND',
        `No project '${projectId}'`,
      );
    }
    return project;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What a project's first team based on `slug` is called, and the slug it asks for. */
function projectTeamNames(
  slug: string,
  baseName: string,
  projectName: string,
): { name: string; wanted: string } {
  return {
    name: [baseName, projectName].filter(Boolean).join(' · '),
    wanted: `${slug}-${slugifyTeamName(projectName)}`.slice(
      0,
      TEAM_SLUG_MAX_LENGTH,
    ),
  };
}

function ownChange(
  child: LibraryEntry,
  current: StoredChanges,
  overlay: TeamChanges,
  diffText: string,
  effectiveOf: (changes: TeamChanges) => Team,
): OwnChange {
  return {
    child: child.id,
    name: child.name,
    projectId: child.projectId,
    overlay,
    baseHash: current.hash,
    diffText,
    view: viewOf(current.overlay, overlay, effectiveOf),
  };
}

/** Null when the team cannot be put together on one side: the card then shows the difference as text. */
function viewOf(
  before: TeamChanges,
  after: TeamChanges,
  effectiveOf: (changes: TeamChanges) => Team,
): OverlayView | null {
  try {
    return overlayView(
      { changes: before, team: effectiveOf(before) },
      { changes: after, team: effectiveOf(after) },
    );
  } catch {
    return null;
  }
}

/** How much of a name the refusal's sentence keeps, so it stays two lines on a phone. */
const SENTENCE_NAME_MAX = 32;

function recorded(
  current: StoredChanges | null,
  effectiveOf: (changes: TeamChanges) => Team,
): Team[] {
  if (current === null) {
    return [];
  }
  try {
    return [effectiveOf(current.overlay)];
  } catch {
    return [];
  }
}
