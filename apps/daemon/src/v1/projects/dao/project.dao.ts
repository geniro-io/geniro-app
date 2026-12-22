import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { Project } from '../entity/project.entity';
import { MAX_PROJECTS } from '../projects.types';
import { nearestProjectOf } from '../utils/nearest-project';

/** The `projects` columns a light read selects. */
interface ProjectRefTable {
  projects: {
    id: string;
    name: string;
    folder: string;
    task_key: string | null;
    description: string | null;
    created_at: string;
    deleted_at: string | null;
  };
}

/** A project as a picker or a folder match needs it: never its texts. */
export interface ProjectRefRow {
  id: string;
  name: string;
  folder: string;
  taskKey: string | null;
}

/** A live project as an analysis lists it beside its runs' own. */
export interface LocalProjectRow extends ProjectRefRow {
  description: string | null;
}

@Injectable()
export class ProjectDao extends BaseDao<Project> {
  constructor(em: EntityManager) {
    super(em, Project);
  }

  /**
   * Every project, newest first — the whole list, since a machine holds a
   * handful of them and the picker shows them all.
   */
  async listAll(txEm?: EntityManager): Promise<Project[]> {
    return this.getAll({}, { orderBy: { createdAt: 'desc' } }, txEm);
  }

  /**
   * Every task key ever ISSUED — soft-deleted projects included.
   *
   * A key's uniqueness is not a question about which boards are LIVE.
   * `Run.taskIdentifier` is denormalized onto the run row and deliberately
   * outlives the task, and deleting a project deletes its tasks but not the
   * chats those tasks opened — so a removed board's `TSK-12` is still drawn in
   * the one global chat sidebar. Handing `TSK` to the next board therefore puts
   * two unrelated conversations on screen under one label, which is the defect
   * the disambiguation exists to prevent, reached through the delete.
   *
   * So the invariant is per PROJECT and settled once, when it is created: no
   * two projects ever share a key, from which it follows that no two runs can
   * carry the same prefix from different boards. Reading only live rows would
   * make it an invariant about the present, which the run rows outlive.
   *
   * The `softDelete` filter is disabled BY NAME rather than with
   * `filters: false`, for the reason `hardDeleteIncludingSoftDeleted` records:
   * the blanket form turns off every registered filter, and this package is
   * vendored to stay upstreamable into a codebase that may have more of them.
   */
  async listIssuedTaskKeys(txEm?: EntityManager): Promise<string[]> {
    const rows = await this.getRepo(txEm).find(
      {},
      { filters: { softDelete: false } },
    );
    // A project predating the column carries `null` and holds no key, so it
    // reserves none — dropped here rather than at the call site, which asks for
    // keys and should not have to know the column was added later.
    return rows
      .map((project) => project.taskKey)
      .filter((key): key is string => key !== null);
  }

  /**
   * A LIVE project bound to this folder, if one holds it.
   *
   * Reads through the default `softDelete` filter, which is what makes it the
   * right question to ask: a deleted project keeps its row and its folder, and
   * that folder is free again. `ProjectsService.refuseTakenFolder` is the only
   * thing keeping the answer singular — no unique index backs it, deliberately,
   * per `Project.folder`; `MemoryService.scopeOf` reads it to file a run's
   * memory under its project. Named `findAny` rather than
   * `findBy` because rows written before that check existed could still
   * collide, and this would then answer with an arbitrary one of them.
   */
  async findAnyByFolder(
    folder: string,
    txEm?: EntityManager,
  ): Promise<Project | null> {
    return this.getOne({ folder }, undefined, txEm);
  }

  /**
   * The LIVE project bound to `folder` or, failing that, to the closest folder
   * above it (`nearestProjectOf`: `homeDir` and the root only exactly), newest
   * first among rows that share a folder.
   */
  async findNearestByFolder(
    folder: string,
    homeDir: string,
    txEm?: EntityManager,
  ): Promise<Project | null> {
    const nearest = nearestProjectOf(
      folder,
      await this.listRefs(txEm),
      homeDir,
    );
    return nearest === null ? null : this.getById(nearest.id, txEm);
  }

  /** Every LIVE project's id, name, folder and card key, newest first. */
  async listRefs(txEm?: EntityManager): Promise<ProjectRefRow[]> {
    return (txEm ?? this.em.fork())
      .getKysely<ProjectRefTable>({ convertValues: false })
      .selectFrom('projects')
      .select(['id', 'name', 'folder', 'task_key as taskKey'])
      .where('deleted_at', 'is', null)
      .orderBy('created_at', 'desc')
      .limit(MAX_PROJECTS)
      .execute();
  }

  /** Whether this project is there now, read past the entities `txEm` already holds. */
  async isLive(id: string, txEm?: EntityManager): Promise<boolean> {
    const row = await (txEm ?? this.em.fork())
      .getKysely<ProjectRefTable>({ convertValues: false })
      .selectFrom('projects')
      .select('id')
      .where('id', '=', id)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    return row !== undefined;
  }

  /** Every live project of {@link listRefs}, with its description. */
  async listLocal(txEm?: EntityManager): Promise<LocalProjectRow[]> {
    return (txEm ?? this.em.fork())
      .getKysely<ProjectRefTable>({ convertValues: false })
      .selectFrom('projects')
      .select(['id', 'name', 'folder', 'task_key as taskKey', 'description'])
      .where('deleted_at', 'is', null)
      .orderBy('created_at', 'desc')
      .limit(MAX_PROJECTS)
      .execute();
  }

  /**
   * Release every project filed under a sidebar group, for the group's delete.
   *
   * The projects stay; only the binding goes, which is why `groupId` carries no
   * FK to cascade. Soft-deleted rows are released too, so no row is left naming
   * a group that is gone.
   */
  async releaseGroupBinding(
    groupId: string,
    txEm?: EntityManager,
  ): Promise<number> {
    return this.getRepo(txEm).nativeUpdate(
      { groupId },
      { groupId: null },
      { filters: { softDelete: false } },
    );
  }
}
