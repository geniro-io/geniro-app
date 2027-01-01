import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BadRequestException, NotFoundException } from '@packages/common';

import { madeByEarlierPress } from '../../../utils/repeated-create';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { Run } from '../../runs/entity/run.entity';
import { RunGroup } from '../../runs/entity/run-group.entity';
import {
  RUN_GROUP_COLORS,
  type RunGroupColor,
  type RunGroupWire,
} from '../chat.types';
import { RunDao } from '../dao/run.dao';
import { RunGroupDao } from '../dao/run-group.dao';
import { KeyedChain } from '../utils/keyed-chain';
import { isWithinDirectory } from '../utils/path-within';
import { resolveValidDirectory } from '../utils/resolve-directory';
import { AgentEventBus } from './agent-events.bus';

/** How many groups one sidebar may hold — a guard, not a design limit. */
export const MAX_GROUPS = 100;

interface NewRunGroup {
  id?: string;
  name: string;
  color?: RunGroupColor;
  autoCwd?: string;
  autoTeamId?: string;
}

/**
 * The sidebar's groups: the folders a user files their chats into.
 *
 * It lives in the agents module rather than one of its own because the thing
 * being grouped is a RUN, and everything that writes `runs.group_id` is here —
 * `ChatService.createChat` stamps the auto-filing group, the assign route moves
 * a run between them, and deleting a group releases its runs through `RunDao`.
 * A separate module would need the run DAO while this one needs the group
 * service for auto-filing, and the only ways out of that cycle are a
 * `forwardRef` or relocating three DAOs the rest of the daemon resolves here.
 *
 * {@link ProjectDao} is provided to this module the way `ProjectsModule`
 * provides {@link RunDao}, one stateless DAO rather than a module import:
 * deleting a group nulls every `projects.group_id` in the same transaction
 * that releases its runs.
 */
@Injectable()
export class RunGroupsService {
  private readonly creates = new KeyedChain();

  constructor(
    private readonly em: EntityManager,
    private readonly groupDao: RunGroupDao,
    private readonly runDao: RunDao,
    private readonly projectDao: ProjectDao,
    private readonly bus: AgentEventBus,
  ) {}

  async list(): Promise<RunGroupWire[]> {
    const em = this.em.fork();
    return (await this.groupDao.listOrdered(em)).map(toWire);
  }

  async get(groupId: string): Promise<RunGroupWire> {
    return toWire(await this.getOrThrow(groupId, this.em.fork()));
  }

  /** The chats and projects a delete of this group releases, counted over every row. */
  async releaseCountOf(
    groupId: string,
  ): Promise<{ runs: number; projects: number }> {
    const em = this.em.fork();
    return {
      runs: await em.count(Run, { groupId }),
      projects: await em.count(Project, { groupId }),
    };
  }

  /** {@link create} for a client's press, which may be repeated under the same `id`: the group it already made is the answer, as it stands. */
  createOnce({ id, ...input }: NewRunGroup): Promise<RunGroupWire> {
    return this.creates.run('group', async () => {
      const em = this.em.fork();
      const { made, ...named } = await madeByEarlierPress({ id }, (sent) =>
        this.groupDao.getOne({ id: sent }, { filters: false }, em),
      );
      return made === null ? this.create({ ...input, ...named }) : toWire(made);
    });
  }

  async create(input: NewRunGroup): Promise<RunGroupWire> {
    const em = this.em.fork();
    const existing = await this.groupDao.listOrdered(em);
    if (existing.length >= MAX_GROUPS) {
      throw new BadRequestException(
        'TOO_MANY_GROUPS',
        `a sidebar holds at most ${MAX_GROUPS} groups`,
      );
    }
    const group = await this.groupDao.create(
      {
        ...(input.id === undefined ? {} : { id: input.id }),
        name: input.name,
        // Not a fixed default: an unstated colour cycles through the palette by
        // how many groups already exist, so a user who never opens the picker
        // still gets a sidebar they can tell apart at a glance.
        color: input.color ?? nextColor(existing),
        autoCwd: resolveAutoCwd(input.autoCwd ?? null),
        autoTeamId: input.autoTeamId ?? null,
        // Appended, never inserted: a new group is the user's newest thought
        // and moving it is one click away.
        position: existing.length,
      },
      em,
    );
    this.bus.publishGroupsChanged();
    return toWire(group);
  }

  /**
   * Change a group's name, colour, folded state or auto-filing folder.
   *
   * `autoCwd: null` is a real value — it clears the rule — which is the one
   * thing an omitted key cannot say. Nothing here touches the runs: renaming or
   * recolouring a folder is not a claim about what is in it, and a NEW
   * `autoCwd` deliberately does not sweep up the chats that already exist in
   * that directory. The rule is about where a chat LANDS when it is created;
   * retroactively moving conversations the user filed by hand would undo their
   * own arrangement without asking.
   */
  async update(
    groupId: string,
    patch: {
      name?: string;
      color?: RunGroupColor;
      collapsed?: boolean;
      autoCwd?: string | null;
      autoTeamId?: string | null;
    },
  ): Promise<RunGroupWire> {
    const em = this.em.fork();
    const group = await this.getOrThrow(groupId, em);
    if (patch.name !== undefined) {
      group.name = patch.name;
    }
    if (patch.color !== undefined) {
      group.color = patch.color;
    }
    if (patch.collapsed !== undefined) {
      group.collapsed = patch.collapsed;
    }
    if (patch.autoCwd !== undefined) {
      group.autoCwd = resolveAutoCwd(patch.autoCwd);
    }
    if (patch.autoTeamId !== undefined) {
      // Stored as given: a slug is the library's own identity, so there is
      // nothing to canonicalize, and a team deleted later simply stops
      // matching rather than making this group unusable.
      group.autoTeamId = patch.autoTeamId;
    }
    await em.flush();
    this.bus.publishGroupsChanged();
    return toWire(group);
  }

  /**
   * Set the sidebar order outright, from the list of ids the client is now
   * showing, and answer with the whole ordered list.
   *
   * The WHOLE order rather than "move this one up": the sidebar reorders by
   * dragging, where the user's gesture produces an arrangement, not a
   * displacement. Sending the arrangement also makes the write idempotent —
   * replaying it lands on the same rows — where a relative move replayed twice
   * moves twice.
   *
   * A group the client did not name is APPENDED in its current order rather
   * than dropped: the list is a snapshot of what one window could see, and one
   * created in another (or by a request still in flight when the drag started)
   * must not lose its place because a stale client failed to mention it. An id
   * naming no group is ignored for the same reason — a delete that landed
   * mid-drag is not a reason to refuse the arrangement.
   *
   * Positions are renumbered contiguously on every call, so "the one above
   * this" is always `position - 1`, and any rows that ever came to share a
   * position are repaired by the next drag.
   */
  async reorder(ids: readonly string[]): Promise<RunGroupWire[]> {
    const em = this.em.fork();
    const groups = await this.groupDao.listOrdered(em);
    const byId = new Map(groups.map((group) => [group.id, group]));
    const named = ids
      .map((id) => byId.get(id))
      .filter((group): group is RunGroup => group !== undefined);
    const namedIds = new Set(named.map((group) => group.id));
    const ordered = [
      ...named,
      ...groups.filter((group) => !namedIds.has(group.id)),
    ];
    ordered.forEach((group, position) => {
      group.position = position;
    });
    await em.flush();
    this.bus.publishGroupsChanged();
    return ordered.map(toWire);
  }

  /**
   * Delete a group and RELEASE its runs and projects — they move out of it, not
   * away with it.
   *
   * The release happens FIRST and the row goes second: the reverse order leaves
   * a window in which a run or project points at a group that no longer exists,
   * and a crash inside that window makes it permanent.
   */
  async remove(groupId: string): Promise<{
    deleted: boolean;
    released: number;
  }> {
    const em = this.em.fork();
    let released = 0;
    await em.transactional(async (tx) => {
      await this.getOrThrow(groupId, tx);
      released = await this.runDao.clearGroup(groupId, tx);
      await this.projectDao.releaseGroupBinding(groupId, tx);
      await this.groupDao.hardDeleteById(groupId, tx);
    });
    this.bus.publishGroupsChanged();
    return { deleted: true, released };
  }

  /** Refuse a group id that names nothing, so a bad assign 404s at the door. */
  async assertExists(groupId: string): Promise<void> {
    await this.getOrThrow(groupId, this.em.fork());
  }

  /** Whether a group id still names a group, for a binding that may dangle. */
  async exists(groupId: string): Promise<boolean> {
    return (await this.groupDao.getById(groupId, this.em.fork())) !== null;
  }

  /**
   * Which group claims a new run started under a project by choice: that
   * project's group while it still exists — a deliberate answer about where
   * the run belongs, as a card's project gives its task runs — else
   * {@link resolveAutoGroupId}.
   */
  async groupForNewRun(run: {
    cwd: string | null;
    teamId?: string | null;
    /** The team based on it the run works on, when it does. */
    teamChild?: string | null;
    chosenProjectGroupId: string | null;
  }): Promise<string | null> {
    if (
      run.chosenProjectGroupId !== null &&
      (await this.exists(run.chosenProjectGroupId))
    ) {
      return run.chosenProjectGroupId;
    }
    return this.resolveAutoGroupId(run);
  }

  /**
   * Which group, if any, claims a new run — by the TEAM it runs, else by
   * the folder it was started in.
   *
   * A folder claim covers the folder it names AND everything inside it, because
   * a user who points a group at a project means the project — its packages,
   * its apps — and an exact-match-only rule would silently never fire for the
   * very chats they opened it for. When several folders claim one run the MOST
   * SPECIFIC wins: a group on `~/work/app` beats one on `~/work`, which is the
   * only reading under which the two can usefully coexist.
   *
   * A TEAM claim OUTRANKS every folder claim, and that ranking is the whole
   * reason the two rules can coexist. A team is run over a dozen
   * repositories, so no folder names those runs — while the folders they run in
   * are exactly the folders whose ordinary chats a user has already filed
   * somewhere. Reading them as folder chats would put every team run into
   * whichever project it happened to touch, which is the arrangement the
   * team rule is asked for INSTEAD of.
   *
   * Sidebar order breaks a tie within either rank, so the answer is
   * deterministic rather than whatever the row order happened to be.
   */
  async resolveAutoGroupId(run: {
    cwd: string | null;
    /** The team slug this run executes, or null for a 1:1 chat. */
    teamId?: string | null;
    teamChild?: string | null;
  }): Promise<string | null> {
    const { cwd, teamId = null, teamChild = null } = run;
    if (cwd === null && teamId === null) {
      return null;
    }
    const groups = await this.groupDao.listOrdered(this.em.fork());
    if (teamId !== null) {
      const claim =
        groups.find(
          (group) => teamChild !== null && group.autoTeamId === teamChild,
        ) ?? groups.find((group) => group.autoTeamId === teamId);
      if (claim) {
        return claim.id;
      }
    }
    if (cwd === null) {
      return null;
    }
    const claims = groups.filter(
      (group) =>
        group.autoCwd !== null && isWithinDirectory(cwd, group.autoCwd),
    );
    claims.sort(
      (a, b) =>
        (b.autoCwd?.length ?? 0) - (a.autoCwd?.length ?? 0) ||
        a.position - b.position,
    );
    return claims[0]?.id ?? null;
  }

  private async getOrThrow(
    groupId: string,
    em: EntityManager,
  ): Promise<RunGroup> {
    const group = await this.groupDao.getById(groupId, em);
    if (!group) {
      throw new NotFoundException(
        'GROUP_NOT_FOUND',
        `group ${groupId} not found`,
      );
    }
    return group;
  }
}

/**
 * Canonicalize an auto-filing folder, or keep the null that clears the rule.
 *
 * Canonical HERE, at the one moment the value is chosen, so it can be compared
 * against a run's own canonical `cwd` without either side resolving symlinks on
 * a read path. A folder that does not exist is refused rather than stored: a
 * rule that can never match is indistinguishable from a feature that does not
 * work.
 */
export function resolveAutoCwd(autoCwd: string | null): string | null {
  return autoCwd === null
    ? null
    : resolveValidDirectory(autoCwd, {
        errorCode: 'AUTO_CWD_INVALID',
        noun: "the group's auto-file folder",
      });
}

/**
 * The palette hue a new group takes when the user names none — the next one
 * round, by how many groups exist. Sequential rather than random so creating
 * three groups in a row gives three different colours every time.
 */
function nextColor(existing: readonly RunGroup[]): RunGroupColor {
  return RUN_GROUP_COLORS[existing.length % RUN_GROUP_COLORS.length]!;
}

function toWire(group: RunGroup): RunGroupWire {
  return {
    id: group.id,
    name: group.name,
    color: group.color,
    position: group.position,
    collapsed: group.collapsed,
    autoCwd: group.autoCwd,
    autoTeamId: group.autoTeamId,
  };
}
