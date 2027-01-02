import type { EntityClass, EntityData } from '@mikro-orm/core';
import type { SqlEntityRepository } from '@mikro-orm/sqlite';
import {
  type EntityManager,
  type FilterQuery,
  type FindOptions,
} from '@mikro-orm/sqlite';

export abstract class BaseDao<T extends object> {
  constructor(
    protected readonly em: EntityManager,
    private readonly entityClass: EntityClass<T>,
  ) {}

  protected getRepo(em?: EntityManager): SqlEntityRepository<T> {
    return (em ?? this.em).getRepository(
      this.entityClass,
    ) as SqlEntityRepository<T>;
  }

  /** A clean context of this DAO's own database, for a caller whose `em` is of another one. */
  fork(): EntityManager {
    return this.em.fork();
  }

  /**
   * Forward find options to `find`/`findOne` without the `using` (index-hint)
   * field. MikroORM 7.1 infers the repository's `Using` type parameter from
   * `options.using`; for this base DAO's generic `T` that resolves to
   * `IndexName<T>`, which turns the `where` parameter into an `IndexFilterQuery`
   * conditional that no longer accepts a plain `FilterQuery<T>`. These helpers
   * never issue index hints, so dropping the field keeps `Using` at its `never`
   * default and lets `where` stay strongly typed.
   */
  private toFindOptions(
    options?: FindOptions<T, never, keyof T & string>,
  ): Omit<FindOptions<T>, 'using'> | undefined {
    // Widen the field-selection generic back to `never` (these helpers always
    // return fully-loaded `T`) and drop `using` — see the doc comment above.
    return options as Omit<FindOptions<T>, 'using'> | undefined;
  }

  async getAll(
    where: FilterQuery<T>,
    options?: FindOptions<T, never, keyof T & string>,
    txEm?: EntityManager,
  ): Promise<T[]> {
    return await this.getRepo(txEm).find(where, this.toFindOptions(options));
  }

  async getOne(
    where: FilterQuery<T>,
    options?: FindOptions<T, never, keyof T & string>,
    txEm?: EntityManager,
  ): Promise<T | null> {
    return await this.getRepo(txEm).findOne(where, this.toFindOptions(options));
  }

  async getById(id: string, txEm?: EntityManager): Promise<T | null> {
    return await this.getRepo(txEm).findOne({ id } as FilterQuery<T>);
  }

  async count(where: FilterQuery<T>, txEm?: EntityManager): Promise<number> {
    return await this.getRepo(txEm).count(where);
  }

  async create(data: Partial<T>, txEm?: EntityManager): Promise<T> {
    const manager = txEm ?? this.em;
    const entity = this.getRepo(txEm).create(data as EntityData<T>, {
      partial: true,
    });
    await manager.flush();
    return entity;
  }

  async createMany(data: Partial<T>[], txEm?: EntityManager): Promise<T[]> {
    const manager = txEm ?? this.em;
    const entities = data.map((d) =>
      this.getRepo(txEm).create(d as EntityData<T>, { partial: true }),
    );
    await manager.flush();
    return entities;
  }

  async updateById(
    id: string,
    data: Partial<T>,
    txEm?: EntityManager,
  ): Promise<number> {
    const em = txEm ?? this.em;
    const entity = await this.getRepo(txEm).findOne({ id } as FilterQuery<T>);
    if (!entity) {
      return 0;
    }
    Object.assign(entity, data);
    await em.flush();
    return 1;
  }

  async updateAndReturn(
    id: string,
    data: Partial<T>,
    txEm?: EntityManager,
  ): Promise<T> {
    const em = txEm ?? this.em;
    const entity = await this.getRepo(txEm).findOneOrFail({
      id,
    } as FilterQuery<T>);
    Object.assign(entity, data);
    await em.flush();
    return entity;
  }

  async deleteById(id: string, txEm?: EntityManager): Promise<void> {
    const em = txEm ?? this.em;
    const entity = await this.getRepo(txEm).findOne({ id } as FilterQuery<T>);
    if (!entity) {
      return;
    }
    (entity as unknown as { deletedAt: Date | null }).deletedAt = new Date();
    await em.flush();
    this.evictFromIdentityMap(entity, em);
  }

  async delete(where: FilterQuery<T>, txEm?: EntityManager): Promise<void> {
    const em = txEm ?? this.em;
    const matches = await this.getRepo(txEm).find(where);
    if (matches.length === 0) {
      return;
    }
    const now = new Date();
    for (const entity of matches) {
      (entity as unknown as { deletedAt: Date | null }).deletedAt = now;
    }
    await em.flush();
    for (const entity of matches) {
      this.evictFromIdentityMap(entity, em);
    }
  }

  async hardDeleteById(id: string, txEm?: EntityManager): Promise<void> {
    const em = txEm ?? this.em;
    const ref = em.getReference(this.entityClass, id as never);
    em.remove(ref);
    await em.flush();
  }

  async hardDelete(where: FilterQuery<T>, txEm?: EntityManager): Promise<void> {
    const em = txEm ?? this.em;
    const matches = await this.getRepo(txEm).find(where);
    if (matches.length === 0) {
      return;
    }
    for (const entity of matches) {
      em.remove(entity);
    }
    await em.flush();
  }

  /**
   * {@link hardDelete}, but reaching rows the `softDelete` filter hides.
   *
   * `hardDelete` hydrates through the default filter on {@link TimestampsEntity}
   * (`deletedAt: null`), so a row that was ever soft-deleted is invisible to it
   * and survives the "hard" delete as an orphan. When the caller's intent is
   * "this record is gone", that is the wrong reading of the word — hence a
   * separate method rather than a flag, so the choice is visible at the call
   * site and a plain `hardDelete` keeps its current, filtered meaning.
   *
   * Returns how many rows it removed, which is the only way a caller can
   * report what a destructive one-way operation actually did.
   */
  async hardDeleteIncludingSoftDeleted(
    where: FilterQuery<T>,
    txEm?: EntityManager,
  ): Promise<number> {
    const em = txEm ?? this.em;
    // Exactly ONE filter is disabled, by name — not `filters: false`, which
    // turns off every registered filter. Only `softDelete` exists here today,
    // so the two behave identically; but this package is vendored to stay
    // upstreamable, and in a codebase with a scoping filter the blanket form is
    // the difference between purging one tenant's rows and purging everyone's.
    const matches = await this.getRepo(txEm).find(where, {
      filters: { softDelete: false },
    });
    if (matches.length === 0) {
      return 0;
    }
    for (const entity of matches) {
      em.remove(entity);
    }
    await em.flush();
    return matches.length;
  }

  /**
   * Soft-deleted entities stay in the identity map after flush, so subsequent
   * `findOne({ id })` calls hand back the cached entity and bypass the
   * `softDelete` filter — making the row look alive. Evict the cached entry
   * (without flipping `__managed = false`) so the next read goes to the DB
   * and the filter takes effect. Pre-existing JS references stay coherent.
   */
  private evictFromIdentityMap(entity: T, em: EntityManager): void {
    const uow = em.getUnitOfWork();
    uow.getIdentityMap().delete(entity);
  }
}
