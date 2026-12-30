import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConflictException } from '@packages/common';

import { environment } from '../../../environments';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { RunHomes } from '../../machines/services/run-homes.registry';
import { MemoryService } from '../../memory/services/memory.service';
import { eraseStore, HomeStore } from './home-store';

const FOLDER = 'homes';
const FILE = /^([0-9a-f-]{36})\.db$/;

/** The stores of the Macs whose chats run on this machine, one file each under `homes/`. */
@Injectable()
export class HomeStores implements OnModuleDestroy {
  private readonly logger = new Logger(HomeStores.name);
  private readonly folder: string;
  private readonly stores = new Map<string, HomeStore>();
  private readonly opening = new Map<string, Promise<HomeStore>>();
  private readonly listeners = new Set<(geniroId: string) => void>();

  constructor(
    private readonly em: EntityManager,
    private readonly homes: RunHomes,
    private readonly memory: MemoryService,
    private readonly knowledge: KnowledgeService,
    /** Test seam only — nothing in the app passes it. */
    @Optional() folder?: string,
  ) {
    this.folder = folder ?? join(environment.userDataDir, FOLDER);
  }

  /** At boot, before any chat goes on: each one's store is asked for in the midst of a call. */
  async load(): Promise<void> {
    await this.homes.load();
    for (const geniroId of this.known()) {
      await this.open(geniroId).catch((error: unknown) => {
        this.logger.error(`the store of a Mac did not open: ${String(error)}`);
      });
    }
    this.memory.useHomes({
      at: ({ geniroId }) => this.require(geniroId).memory,
      ofRun: (runId) => this.ofRun(runId)?.memory ?? null,
      isGone: (runId) => this.isGone(runId),
    });
    this.knowledge.useHomes({
      at: ({ geniroId }) => this.require(geniroId).knowledge,
      ofRun: (runId) => this.ofRun(runId)?.knowledge ?? null,
      isGone: (runId) => this.isGone(runId),
    });
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.stores.values()].map((store) => store.close()));
    this.stores.clear();
  }

  /** Something was written in the store of that Mac by a chat here. */
  onChanged(listener: (geniroId: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  open(geniroId: string): Promise<HomeStore> {
    const open = this.stores.get(geniroId);
    if (open !== undefined) {
      return Promise.resolve(open);
    }
    const opening =
      this.opening.get(geniroId) ??
      HomeStore.open(this.pathOf(geniroId), `home-${geniroId}`, this.em, () =>
        this.tell(geniroId),
      )
        .then((store) => {
          this.stores.set(geniroId, store);
          return store;
        })
        .finally(() => this.opening.delete(geniroId));
    this.opening.set(geniroId, opening);
    return opening;
  }

  async erase(geniroId: string): Promise<void> {
    await this.opening.get(geniroId)?.catch(() => undefined);
    await this.stores.get(geniroId)?.close();
    this.stores.delete(geniroId);
    await eraseStore(this.pathOf(geniroId));
  }

  /** Every Mac with a store here. */
  known(): string[] {
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    return readdirSync(this.folder).flatMap(
      (name) => FILE.exec(name)?.[1] ?? [],
    );
  }

  private ofRun(runId: string): HomeStore | null {
    const home = this.homes.of(runId);
    return home === null ? null : this.require(home.geniroId);
  }

  private isGone(runId: string): boolean {
    const home = this.homes.of(runId);
    return home !== null && !this.stores.has(home.geniroId);
  }

  /** Never this machine's own store in its stead: what is written there would not reach the Mac. */
  private require(geniroId: string): HomeStore {
    const store = this.stores.get(geniroId);
    if (store === undefined) {
      throw new ConflictException(
        'HOME_STORE_MISSING',
        'The memory and the knowledge of the Mac this chat is of are not here',
      );
    }
    return store;
  }

  private tell(geniroId: string): void {
    for (const listener of this.listeners) {
      listener(geniroId);
    }
  }

  private pathOf(geniroId: string): string {
    return join(this.folder, `${geniroId}.db`);
  }
}
