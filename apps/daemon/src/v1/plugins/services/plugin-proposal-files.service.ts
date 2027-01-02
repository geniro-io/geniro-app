import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';
import { filter, merge, type Subscription } from 'rxjs';

import type { HostPluginProposal } from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { readPendingCards } from '../../agents/utils/pending-question';
import { readTeamProjectCard } from '../../agents/utils/team-project-card';
import { HomeCards } from '../../machines/services/home-cards.service';
import type { PluginToolsSnapshot } from '../utils/plugin-agent';
import {
  copyPluginFiles,
  type PluginFiles,
  pluginFilesHash,
  type PluginFolderReading,
  readPluginFolder,
} from '../utils/plugin-folder';
import { PluginStoreService } from './plugin-store.service';

const PROPOSALS_DIR = '.proposals';
const SAMPLE_SUFFIX = '.sample.json';
const TOOLS_SUFFIX = '.tools.json';
const ID_RE = /^[0-9a-f-]{36}$/;
/** After an ending, how long until the copies no card names go: a card's own write reads its copy first. */
const SWEEP_AFTER_MS = 2_000;
/** An answer, and a card whose turn ended or which another one replaced. */
const CARD_ENDINGS: ReadonlySet<string> = new Set([
  'approval_verdict',
  'unanswerable',
]);

/**
 * Geniro's own copy of the folder each waiting `save_plugin` card shows, in
 * `plugins/.proposals/<id>/` with its sample beside it, so what Approve writes is
 * what the card was raised over, whatever happens to the agent's folder. A copy
 * lives as long as its card: whatever ends one, what no standing card names is
 * removed.
 */
@Injectable()
export class PluginProposalFilesService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(PluginProposalFilesService.name);
  private readonly raising = new Map<string, string>();
  private endings?: Subscription;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly store: PluginStoreService,
    private readonly runs: RunDao,
    private readonly bus: AgentEventBus,
    @Optional() private readonly home?: HomeCards,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.endings = merge(
      this.bus.all().pipe(filter(({ item }) => CARD_ENDINGS.has(item.kind))),
      this.bus.allDeleted(),
      this.bus
        .allChanged()
        .pipe(filter((runs) => runs.some((run) => run.archivedAt !== null))),
    ).subscribe(() => this.sweepSoon());
    await this.sweep();
  }

  onModuleDestroy(): void {
    this.endings?.unsubscribe();
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
  }

  /** Keep a copy for a card about to be raised; {@link settled} says how that went. */
  async keep(
    files: PluginFiles,
    sample: unknown,
    tools: PluginToolsSnapshot | null = null,
  ): Promise<string> {
    const id = randomUUID();
    this.raising.set(id, pluginFilesHash(files));
    try {
      await mkdir(this.dir, { recursive: true });
      await copyPluginFiles(join(this.dir, id), files);
      if (sample !== undefined) {
        await writeFile(this.samplePath(id), JSON.stringify(sample));
      }
      if (tools !== null) {
        await this.keepTools(id, tools);
      }
    } catch (error) {
      await this.remove(id);
      throw error;
    }
    return id;
  }

  /** The call that raised the card is over: with the card still up its copy stays, else it goes. */
  async settled(id: string, standing: boolean): Promise<void> {
    if (standing) {
      this.raising.delete(id);
      this.sweepSoon();
    } else {
      await this.remove(id);
    }
  }

  /** The tools of the card's agent steps, with what the user ticked. */
  async keepTools(id: string, tools: PluginToolsSnapshot): Promise<void> {
    await writeFile(this.toolsPath(id), JSON.stringify(tools));
  }

  async read(id: string): Promise<{
    folder: PluginFolderReading;
    sample: unknown;
    tools: PluginToolsSnapshot | null;
  } | null> {
    if (!ID_RE.test(id)) {
      return null;
    }
    const folder = await readPluginFolder(join(this.dir, id));
    if (folder === null) {
      return null;
    }
    const sample = await readFile(this.samplePath(id), 'utf8')
      .then((text) => JSON.parse(text) as unknown)
      .catch(() => undefined);
    const tools = await readFile(this.toolsPath(id), 'utf8')
      .then((text) => JSON.parse(text) as PluginToolsSnapshot)
      .catch(() => null);
    return { folder, sample, tools };
  }

  async shown(id: string): Promise<{
    files: PluginFiles;
    sample: unknown;
    tools: PluginToolsSnapshot | null;
  }> {
    const raisedOver =
      this.raising.get(id) ?? (await this.standing()).get(id) ?? null;
    const copy = raisedOver === null ? null : await this.read(id);
    if (copy === null) {
      throw new NotFoundException(
        'PLUGIN_NO_PREVIEW',
        'This card is closed, so its files are gone',
      );
    }
    if (copy.folder.error !== null || copy.folder.hash !== raisedOver) {
      throw new ConflictException(
        'PLUGIN_PROPOSAL_CHANGED',
        'These files changed after the card was raised, so they are not shown and cannot be approved. Ask the agent to propose this plugin again',
      );
    }
    return {
      files: copy.folder.files,
      sample: copy.sample,
      tools: copy.tools,
    };
  }

  async remove(id: string): Promise<void> {
    this.raising.delete(id);
    if (ID_RE.test(id)) {
      await rm(join(this.dir, id), { recursive: true, force: true });
      await rm(this.samplePath(id), { force: true });
      await rm(this.toolsPath(id), { force: true });
    }
  }

  private get dir(): string {
    return join(this.store.dir, PROPOSALS_DIR);
  }

  private samplePath(id: string): string {
    return join(this.dir, `${id}${SAMPLE_SUFFIX}`);
  }

  private toolsPath(id: string): string {
    return join(this.dir, `${id}${TOOLS_SUFFIX}`);
  }

  private sweepSoon(): void {
    if (this.timer !== null) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.sweep();
    }, SWEEP_AFTER_MS);
    this.timer.unref();
  }

  private async sweep(): Promise<void> {
    try {
      const names = await readdir(this.dir).catch(() => [] as string[]);
      const ids = new Set(names.map((name) => name.slice(0, 36)));
      if (ids.size === 0) {
        return;
      }
      const standing = await this.standing();
      for (const id of ids) {
        if (!standing.has(id) && !this.raising.has(id)) {
          await this.remove(id);
        }
      }
    } catch (error) {
      this.logger.warn(
        `could not clear plugin proposals: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async standing(): Promise<Map<string, string | null>> {
    // An archived thread keeps the record of its card, which nobody can answer.
    const cards = [
      ...(await this.runs.listRunsWithPendingQuestion())
        .filter((run) => !run.archivedAt)
        .flatMap((run) => readPendingCards(run.pendingQuestion)),
      ...(await this.runs.listRunsWithPendingTeamProjectCard())
        .filter((run) => !run.archivedAt)
        .map((run) => readTeamProjectCard(run.pendingTeamProjectCard)),
    ];
    const elsewhere =
      (await this.home?.kept<HostPluginProposal>('plugin')) ?? [];
    return new Map(
      [
        ...cards.flatMap((card) =>
          card?.kind === 'plugin' ? [card.proposal] : [],
        ),
        ...elsewhere,
      ].flatMap(({ id, filesHash }): [string, string | null][] =>
        id === null ? [] : [[id, filesHash]],
      ),
    );
  }
}
