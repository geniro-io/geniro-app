import { join } from 'node:path';

import { Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import {
  BadRequestException,
  BaseException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import type {
  HostPluginOutcome,
  HostPluginProposal,
} from '../../agents/chat.types';
import { PluginProposalBroker } from '../../agents/services/plugin-proposal.broker';
import {
  HomeCards,
  notWrittenThere,
} from '../../machines/services/home-cards.service';
import { PluginRecordDao } from '../dao/plugin-record.dao';
import {
  type Plugin,
  PLUGIN_MANIFEST,
  type PluginAgent,
  type PluginBlockList,
  type PluginDetail,
  type PluginFileContent,
  type PluginKeptData,
  type PluginList,
  type PluginPlaceRequest,
  type PluginPress,
  type PluginProjectBlocks,
  type PluginRunResult,
  type PluginSummary,
  type StoredPlugin,
} from '../plugins.types';
import {
  describeAgent,
  type PluginToolsSnapshot,
  snapshotOf,
  toolsProblem,
} from '../utils/plugin-agent';
import {
  pluginButtonWire,
  pluginPlaces,
  type PluginSettingsChange,
  pluginSteps,
  withPluginSettings,
} from '../utils/plugin-file';
import type { PluginFiles } from '../utils/plugin-folder';
import {
  describePluginFiles,
  describePluginSites,
  pluginFileContent,
} from '../utils/plugin-review';
import { pluginSites, sitesAdmit } from '../utils/plugin-sites';
import { PluginInstallsService } from './plugin-installs.service';
import { PluginPagesService } from './plugin-pages.service';
import { PluginProposalFilesService } from './plugin-proposal-files.service';
import { PluginRunnerService } from './plugin-runner.service';
import { PluginScheduleService } from './plugin-schedule.service';
import { PluginStepsService } from './plugin-steps.service';
import { PluginStoreService } from './plugin-store.service';

const PROPOSE_AGAIN = 'Ask the agent to propose this plugin again';

/** What the plugin routes do: the store's reads and the user's writes, and the runner's runs. */
@Injectable()
export class PluginsService implements OnModuleInit {
  /** What Review looked up of a folder's agent steps, by plugin, until an Approve takes it. */
  private readonly looked = new Map<
    string,
    { hash: string; tools: PluginToolsSnapshot }
  >();

  constructor(
    private readonly store: PluginStoreService,
    private readonly runner: PluginRunnerService,
    private readonly proposals: PluginProposalBroker,
    private readonly copies: PluginProposalFilesService,
    private readonly pages: PluginPagesService,
    private readonly steps: PluginStepsService,
    private readonly installs: PluginInstallsService,
    private readonly records: PluginRecordDao,
    private readonly schedule: PluginScheduleService,
    @Optional() private readonly home?: HomeCards,
  ) {}

  onModuleInit(): void {
    this.proposals.useWriter((proposal, press) =>
      this.home?.isAway(press.runId) === true
        ? this.home
            .writeThere<HostPluginOutcome>('plugin', press)
            .catch((error: unknown) => ({
              status: 'stale',
              reason: notWrittenThere(error).reason,
            }))
        : this.saveApproved(proposal),
    );
  }

  /** A `save_plugin` card's Approve: the files and their approved copy, or why not. */
  async saveApproved(proposal: HostPluginProposal): Promise<HostPluginOutcome> {
    const { id, slug } = proposal;
    const copy = id === null ? null : await this.copies.read(id);
    if (id === null || copy === null) {
      return {
        status: 'stale',
        reason: `Its files are gone. ${PROPOSE_AGAIN}`,
      };
    }
    if (copy.folder.error !== null || copy.folder.hash !== proposal.filesHash) {
      return {
        status: 'stale',
        reason: `Its files changed after the card was raised. ${PROPOSE_AGAIN}`,
      };
    }
    const tools = copy.tools ?? undefined;
    const read = this.store.read(copy.folder);
    const unchecked = read.ok
      ? toolsProblem(read.plugin, copy.tools)
      : read.error;
    if (unchecked !== null) {
      return { status: 'stale', reason: unchecked };
    }
    try {
      await this.installs.endGone();
      const saved = await this.changing(slug, () =>
        this.store.write(slug, copy.folder.files, {
          baseHash: proposal.baseHash,
          approve: true,
          sample: copy.sample,
          tools,
        }),
      );
      await this.schedule.tick();
      return {
        status: 'saved',
        slug,
        path: this.store.pathOf(slug),
        ...(saved.plugin?.enabled === false ? { disabled: true } : {}),
      };
    } catch (error) {
      if (error instanceof BaseException) {
        return { status: 'stale', reason: error.message };
      }
      throw error;
    } finally {
      await this.copies.remove(id);
    }
  }

  /**
   * A write, and what it outdates: the results of the version before it, unless
   * only the places it stands in changed, which touches neither the command nor
   * what is drawn.
   */
  private async changing(
    slug: string,
    write: () => Promise<StoredPlugin>,
  ): Promise<StoredPlugin> {
    const before = await this.store.get(slug);
    const after = await write();
    if (before?.approved?.contentHash !== after.approved?.contentHash) {
      this.runner.forget(slug);
    }
    return after;
  }

  async list(): Promise<PluginList> {
    await this.installs.endGone();
    const plugins: PluginSummary[] = [];
    for (const stored of await this.store.list()) {
      plugins.push(await this.summaryOf(stored));
    }
    return { plugins };
  }

  async detail(slug: string): Promise<PluginDetail> {
    const stored = await this.store.getOrThrow(slug);
    return {
      slug,
      name: stored.plugin?.name ?? stored.approved?.plugin?.name ?? null,
      text: stored.text,
      approvedText: stored.approved?.text ?? null,
      hash: stored.hash,
      state: stored.state,
      error: stored.error,
      path: join(this.store.pathOf(slug), PLUGIN_MANIFEST),
      files: describePluginFiles(stored.approved?.files ?? null, stored.files),
      sites: describePluginSites(
        stored.approved?.plugin?.sites ?? [],
        stored.plugin?.sites ?? [],
      ),
      hasPage: stored.plugin?.page !== undefined,
      hasSample:
        stored.approved !== null &&
        (await this.store.sampleOf(slug, stored.approved.hash)) !== undefined,
      agent:
        stored.plugin === null
          ? null
          : describeAgent(stored.plugin, await this.toolsOf(stored)),
      schedule: scheduleWire(stored),
      message: stored.plugin?.message?.title ?? null,
      records: (await this.recordsOf(slug)).records,
    };
  }

  /** The tools looked up for the folder as it stands: by Review, else those it was approved with. */
  private async toolsOf(
    stored: StoredPlugin,
  ): Promise<PluginToolsSnapshot | null> {
    const looked = this.looked.get(stored.slug);
    const tools =
      looked?.hash === stored.hash
        ? looked.tools
        : stored.approved === null
          ? null
          : await this.store.toolsOf(stored.slug, stored.approved.hash);
    return stored.plugin === null ? null : snapshotOf(stored.plugin, tools);
  }

  /** Look the agent steps' tools up anew, for the version on screen. Asks no model. */
  async lookAtTools(slug: string, hash: string): Promise<PluginAgent> {
    const stored = await this.store.getOrThrow(slug);
    if (stored.hash !== hash) {
      throw new ConflictException(
        'PLUGIN_CHANGED',
        `Plugin ${slug} changed since it was opened; look again`,
      );
    }
    const { plugin } = stored;
    const before = await this.toolsOf(stored);
    const tools =
      plugin === null
        ? null
        : await this.steps.look(plugin, before?.checked ?? []);
    const agent = plugin === null ? null : describeAgent(plugin, tools);
    if (tools === null || agent === null) {
      throw new BadRequestException(
        'PLUGIN_NO_STEPS',
        `Plugin ${slug} has no agent step`,
      );
    }
    if (stored.state === 'approved' && stored.approved !== null) {
      await this.store.keepTools(slug, stored.approved.hash, tools);
    } else {
      this.looked.set(slug, { hash, tools });
    }
    return agent;
  }

  /** The unmarked tools of a waiting card the user says only read, before its Approve. */
  async checkProposalTools(
    id: string,
    checked: readonly string[],
  ): Promise<PluginAgent> {
    const { files, tools } = await this.copies.shown(id);
    const read = this.store.read({ files, hash: '', error: null });
    const agent = read.ok ? describeAgent(read.plugin, tools) : null;
    if (!read.ok || tools === null || agent === null) {
      throw new BadRequestException(
        'PLUGIN_NO_STEPS',
        'This plugin has no agent step',
      );
    }
    const ticked = { ...tools, checked: [...checked] };
    await this.copies.keepTools(id, ticked);
    return describeAgent(read.plugin, ticked)!;
  }

  /** How many values the plugin keeps, and the id a delete of them names. */
  private async recordsOf(
    slug: string,
  ): Promise<Pick<PluginSummary, 'records' | 'dataId'>> {
    const id = await this.installs.standingId(slug);
    const records =
      id === null ? 0 : await this.records.countOf(id, new Date());
    return { records, dataId: records === 0 ? null : id };
  }

  /** What plugins keep between runs, those of removed plugins too. */
  async keptData(): Promise<{ plugins: PluginKeptData[] }> {
    await this.installs.endGone();
    return { plugins: await this.installs.kept() };
  }

  /** **Irreversible.** */
  async deleteData(id: string): Promise<{ plugins: PluginKeptData[] }> {
    await this.installs.purge(id);
    return this.keptData();
  }

  /** One file of the plugin beside the one the user approved. */
  async file(slug: string, path: string): Promise<PluginFileContent> {
    const stored = await this.store.getOrThrow(slug);
    return this.content(path, stored.approved?.files ?? null, stored.files);
  }

  /** One file of a waiting card's plugin beside the one the user approved. */
  async proposalFile(
    id: string,
    slug: string,
    path: string,
  ): Promise<PluginFileContent> {
    const { files } = await this.copies.shown(id);
    const stored = await this.store.get(slug);
    return this.content(path, stored?.approved?.files ?? null, files);
  }

  private content(
    path: string,
    approved: PluginFiles | null,
    files: PluginFiles,
  ): PluginFileContent {
    const content = pluginFileContent(path, approved, files);
    if (content === null) {
      throw new NotFoundException('PLUGIN_NO_FILE', `No file ${path}`);
    }
    return content;
  }

  async blocksForRun(runId: string): Promise<PluginBlockList> {
    const noFolder = await this.runner.noFolderFor(runId);
    return {
      blocks: await this.runner.blocksForRun(runId),
      ...(noFolder === undefined ? {} : { noFolder }),
    };
  }

  blocksForProject(
    projectId: string,
    summaryOnly: boolean,
  ): Promise<PluginProjectBlocks> {
    return this.runner.blocksForProject(projectId, summaryOnly);
  }

  run(
    slug: string,
    at: PluginPlaceRequest,
    options: { force?: boolean; summaryOnly?: boolean },
  ): Promise<PluginRunResult> {
    return this.runner.run(slug, at, options);
  }

  check(slug: string, at: PluginPlaceRequest): Promise<PluginPress> {
    return this.runner.check(slug, at);
  }

  press(
    slug: string,
    buttonId: string,
    at: PluginPlaceRequest,
    pressed: { dataAt: string; item?: number; inputs?: Record<string, string> },
  ): Promise<PluginPress> {
    return this.runner.press(slug, buttonId, at, pressed);
  }

  /**
   * Whether a page may connect to this host now: an approved, switched-on plugin
   * names it. Electron main asks on every new connection and again while one stays
   * open, so nothing about it is kept.
   */
  async admits(host: string, port: number): Promise<boolean> {
    return (await this.store.list()).some(
      ({ state, plugin }) =>
        state === 'approved' &&
        plugin?.enabled === true &&
        sitesAdmit(pluginSites(plugin.sites ?? []), host, port),
    );
  }

  /** Approve the folder on screen; `checked` are the unmarked tools the user says only read. */
  async approve(
    slug: string,
    hash: string,
    checked?: readonly string[],
  ): Promise<PluginSummary> {
    await this.installs.endGone();
    const stored = await this.store.getOrThrow(slug);
    const taken = stored.hash === hash ? await this.toolsOf(stored) : null;
    const tools =
      taken === null || checked === undefined
        ? taken
        : { ...taken, checked: [...checked] };
    const unchecked =
      stored.plugin === null ? null : toolsProblem(stored.plugin, tools);
    if (unchecked !== null) {
      throw new BadRequestException('PLUGIN_TOOLS_UNCHECKED', unchecked);
    }
    const approved = await this.changing(slug, () =>
      this.store.approve(slug, hash, tools ?? undefined),
    );
    this.looked.delete(slug);
    await this.schedule.tick();
    return this.summaryOf(approved);
  }

  /**
   * The user's own edit of `plugin.yaml`. Never approves: an edit that differs
   * from the approved text leaves the plugin changed until it is reviewed.
   */
  async saveFile(
    slug: string,
    text: string,
    baseHash: string,
  ): Promise<PluginSummary> {
    return this.summaryOf(
      await this.changing(slug, () =>
        this.store.writeManifest(slug, baseHash, () => text, {
          keepsApproval: false,
        }),
      ),
    );
  }

  async patch(
    slug: string,
    { baseHash, ...settings }: PluginSettingsChange & { baseHash: string },
  ): Promise<PluginSummary> {
    const { plugin: before } = await this.store.getOrThrow(slug);
    if (settings.schedule !== undefined && before?.schedule === undefined) {
      throw new BadRequestException(
        'PLUGIN_NO_SCHEDULE',
        `Plugin ${slug} has no schedule`,
      );
    }
    const saved = await this.changing(slug, () =>
      this.store.writeManifest(
        slug,
        baseHash,
        (text) => withPluginSettings(text, settings),
        { keepsApproval: true },
      ),
    );
    if (!runsByItself(before) && runsByItself(saved.plugin)) {
      await this.installs.resume(slug);
    }
    await this.schedule.tick();
    return this.summaryOf(saved);
  }

  /**
   * Delete the plugin. What it kept between runs stays, unless `dataId` names the
   * values the user was shown: a plugin that took this one's place since keeps its own.
   */
  async delete(slug: string, dataId: string | null = null): Promise<boolean> {
    await this.installs.endGone();
    if (dataId !== null && dataId !== (await this.installs.standingId(slug))) {
      throw new ConflictException(
        'PLUGIN_CHANGED',
        `Plugin ${slug} was replaced since it was shown; look again`,
      );
    }
    const removed = await this.store.delete(slug);
    this.runner.forget(slug);
    this.pages.forget(slug);
    this.looked.delete(slug);
    if (removed) {
      await this.installs.end(slug);
      if (dataId !== null) {
        await this.installs.purge(dataId);
      }
    }
    return removed;
  }

  private async summaryOf(stored: StoredPlugin): Promise<PluginSummary> {
    const plugin = stored.plugin;
    const lastRun = this.runner.lastRun(stored.slug);
    return {
      slug: stored.slug,
      name: plugin?.name ?? null,
      enabled: stored.manifest?.enabled ?? false,
      folders: plugin?.folders ?? [],
      refreshMinutes: plugin?.refresh_minutes ?? 0,
      command: plugin?.command ?? null,
      sites: plugin?.sites ?? [],
      buttons: (plugin?.buttons ?? []).map(pluginButtonWire),
      hasSummary: plugin?.summary !== undefined,
      places: plugin === null ? [] : pluginPlaces(plugin),
      hasSteps: plugin !== null && pluginSteps(plugin).length > 0,
      schedule: scheduleWire(stored),
      ...(await this.recordsOf(stored.slug)),
      state: stored.state,
      error: stored.error,
      hash: stored.hash,
      path: this.store.pathOf(stored.slug),
      lastRunAt: lastRun?.at ?? null,
      lastRunError: lastRun?.error ?? null,
    };
  }
}

function runsByItself(plugin: Plugin | null): boolean {
  return plugin?.enabled === true && plugin.schedule?.on === true;
}

function scheduleWire({ plugin }: StoredPlugin): PluginSummary['schedule'] {
  return plugin?.schedule === undefined
    ? null
    : {
        on: plugin.schedule.on,
        days: plugin.schedule.days,
        times: plugin.schedule.times,
      };
}
