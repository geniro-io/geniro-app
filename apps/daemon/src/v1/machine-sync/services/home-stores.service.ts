import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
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
import { AccountConnections } from '../../agents/services/account-connections.service';
import { CodeAccountService } from '../../agents/services/code-account.service';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import type { HomeAppSettings } from '../../app-settings/app-settings.types';
import { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { RunHomes } from '../../machines/services/run-homes.registry';
import { MemoryService } from '../../memory/services/memory.service';
import { SuggestedRepliesConfigService } from '../../suggested-replies/services/suggested-replies-config.service';
import { eraseStore, type HomeAccountRules, HomeStore } from './home-store';

const FOLDER = 'homes';
const FILE = /^([0-9a-f-]{36})\.db(\.left)?$/;
/** The end of the name of a store whose Mac was let go before it had all of it. */
const LEFT = '.left';

/** The stores of the Macs whose chats run on this machine, one file each under `homes/`. */
@Injectable()
export class HomeStores implements OnModuleDestroy {
  private readonly logger = new Logger(HomeStores.name);
  private readonly folder: string;
  private readonly stores = new Map<string, HomeStore>();
  private readonly opening = new Map<string, Promise<HomeStore>>();
  /** Macs being let go: their chats here write nothing more. */
  private readonly shut = new Set<string>();
  private readonly listeners = new Set<(geniroId: string) => void>();

  constructor(
    private readonly em: EntityManager,
    private readonly homes: RunHomes,
    private readonly memory: MemoryService,
    private readonly knowledge: KnowledgeService,
    private readonly appSettings: AppSettingsSnapshotService,
    private readonly tools: GeniroToolsModeService,
    private readonly connections: AccountConnections,
    private readonly codeAccounts: CodeAccountService,
    private readonly suggestions: SuggestedRepliesConfigService,
    /** Test seam only — nothing in the app passes it. */
    @Optional() folder?: string,
  ) {
    this.folder = folder ?? join(environment.userDataDir, FOLDER);
  }

  /** At boot, before any chat goes on: each one's store is asked for in the midst of a call. */
  async load(): Promise<void> {
    await this.homes.load();
    for (const { geniroId, isLeft } of this.files()) {
      if (isLeft) {
        continue;
      }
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
    const appOf = (runId: string): HomeAppSettings | null => {
      const home = this.homes.of(runId);
      return home === null
        ? null
        : (this.stores.get(home.geniroId)?.app ?? null);
    };
    this.appSettings.useHomes(appOf);
    this.suggestions.useHomes(
      (runId) => appOf(runId)?.suggestedReplies ?? null,
    );
    this.tools.useHomes((runId) => appOf(runId)?.tools ?? null);
    this.connections.useHomes((runId) =>
      this.isOfAMac(runId) ? (this.rulesOf(runId)?.connectionsOff ?? {}) : null,
    );
    this.codeAccounts.useHomes({
      chosenFor: (runId) => this.githubAccountOf(runId),
      anyChosen: () =>
        [...this.stores.values()].some(({ accountRules }) => {
          const chosen = accountRules?.githubAccounts;
          return (
            chosen === undefined ||
            chosen === null ||
            chosen.default !== null ||
            Object.keys(chosen.projects).length > 0
          );
        }),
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
    this.takeUp(geniroId);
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

  /** From now on its chats here read and write nothing; what they were writing is written. */
  async close(geniroId: string): Promise<void> {
    this.shut.add(geniroId);
    const store = await this.open(geniroId);
    await store.memory.inOrder(() => Promise.resolve());
    await store.knowledge.inOrder(() => Promise.resolve());
  }

  /** Whether what that Mac gave is being taken away, or is gone. */
  isShut(geniroId: string): boolean {
    return this.shut.has(geniroId);
  }

  /** The Mac is let in again. */
  admit(geniroId: string): Promise<HomeStore> {
    this.shut.delete(geniroId);
    return this.open(geniroId);
  }

  async erase(geniroId: string): Promise<void> {
    await this.end(geniroId);
    await eraseStore(this.pathOf(geniroId));
  }

  /** Puts the store away whole, for the day its Mac is let in again. */
  async leave(geniroId: string): Promise<void> {
    await this.end(geniroId);
    const path = this.pathOf(geniroId);
    renameSync(path, `${path}${LEFT}`);
  }

  private async end(geniroId: string): Promise<void> {
    await this.opening.get(geniroId)?.catch(() => undefined);
    await this.stores.get(geniroId)?.close();
    this.stores.delete(geniroId);
  }

  private takeUp(geniroId: string): void {
    if (this.isLeft(geniroId)) {
      const path = this.pathOf(geniroId);
      renameSync(`${path}${LEFT}`, path);
    }
  }

  /** Every Mac with a store here, those let go before they had all of it too. */
  known(): string[] {
    return this.files().map(({ geniroId }) => geniroId);
  }

  /** Whether its Mac was let go and has not come back. */
  isLeft(geniroId: string): boolean {
    const path = this.pathOf(geniroId);
    return !existsSync(path) && existsSync(`${path}${LEFT}`);
  }

  private files(): { geniroId: string; isLeft: boolean }[] {
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    return readdirSync(this.folder).flatMap((name) => {
      const [, geniroId, left] = FILE.exec(name) ?? [];
      return geniroId === undefined
        ? []
        : [{ geniroId, isLeft: left !== undefined }];
    });
  }

  /** Of a Mac that is let in. Once that one was let go, a chat it started is this machine's own in what it may use. */
  private isOfAMac(runId: string): boolean {
    const home = this.homes.of(runId);
    return (
      home !== null &&
      (this.stores.has(home.geniroId) || existsSync(this.pathOf(home.geniroId)))
    );
  }

  private rulesOf(runId: string): HomeAccountRules | null {
    const home = this.homes.of(runId);
    return home === null
      ? null
      : (this.stores.get(home.geniroId)?.accountRules ?? null);
  }

  private githubAccountOf(runId: string): string | null | undefined {
    const home = this.homes.of(runId);
    if (home === null || !this.isOfAMac(runId)) {
      return undefined;
    }
    const chosen = this.rulesOf(runId)?.githubAccounts;
    if (chosen === undefined || chosen === null) {
      throw new ConflictException(
        'CODE_ACCOUNT_UNREADABLE',
        'This server has not heard from your Mac which GitHub account this chat uses, so nothing was started. Open Geniro on the Mac, then send again.',
      );
    }
    return chosen.projects[home.projectId ?? ''] ?? chosen.default;
  }

  private ofRun(runId: string): HomeStore | null {
    const home = this.homes.of(runId);
    return home === null ? null : this.require(home.geniroId);
  }

  private isGone(runId: string): boolean {
    const home = this.homes.of(runId);
    return (
      home !== null &&
      (this.shut.has(home.geniroId) || !this.stores.has(home.geniroId))
    );
  }

  /** Never this machine's own store in its stead: what is written there would not reach the Mac. */
  private require(geniroId: string): HomeStore {
    const store = this.stores.get(geniroId);
    if (store === undefined || this.shut.has(geniroId)) {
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
