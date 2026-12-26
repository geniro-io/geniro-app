import { join } from 'node:path';

import { Injectable, type OnModuleInit } from '@nestjs/common';
import { BaseException, NotFoundException } from '@packages/common';

import type {
  HostPluginOutcome,
  HostPluginProposal,
} from '../../agents/chat.types';
import { PluginProposalBroker } from '../../agents/services/plugin-proposal.broker';
import {
  PLUGIN_MANIFEST,
  type PluginBlockList,
  type PluginDetail,
  type PluginFileContent,
  type PluginList,
  type PluginPlaceRequest,
  type PluginPress,
  type PluginProjectBlocks,
  type PluginRunResult,
  type PluginSummary,
  type StoredPlugin,
} from '../plugins.types';
import {
  pluginButtonWire,
  pluginPlaces,
  type PluginSettingsChange,
  withPluginSettings,
} from '../utils/plugin-file';
import type { PluginFiles } from '../utils/plugin-folder';
import {
  describePluginFiles,
  describePluginSites,
  pluginFileContent,
} from '../utils/plugin-review';
import { pluginSites, sitesAdmit } from '../utils/plugin-sites';
import { PluginPagesService } from './plugin-pages.service';
import { PluginProposalFilesService } from './plugin-proposal-files.service';
import { PluginRunnerService } from './plugin-runner.service';
import { PluginStoreService } from './plugin-store.service';

/** What the plugin routes do: the store's reads and the user's writes, and the runner's runs. */
@Injectable()
export class PluginsService implements OnModuleInit {
  constructor(
    private readonly store: PluginStoreService,
    private readonly runner: PluginRunnerService,
    private readonly proposals: PluginProposalBroker,
    private readonly copies: PluginProposalFilesService,
    private readonly pages: PluginPagesService,
  ) {}

  onModuleInit(): void {
    this.proposals.useWriter((proposal) => this.saveApproved(proposal));
  }

  /** A `save_plugin` card's Approve: the files and their approved copy, or why not. */
  async saveApproved(proposal: HostPluginProposal): Promise<HostPluginOutcome> {
    const { id, slug } = proposal;
    const copy = id === null ? null : await this.copies.read(id);
    if (
      id === null ||
      copy === null ||
      copy.folder.error !== null ||
      copy.folder.hash !== proposal.filesHash
    ) {
      return {
        status: 'stale',
        reason: 'Ask the agent to propose this plugin again',
      };
    }
    try {
      const saved = await this.changing(slug, () =>
        this.store.write(slug, copy.folder.files, {
          baseHash: proposal.baseHash,
          approve: true,
          sample: copy.sample,
        }),
      );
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
    const plugins = await this.store.list();
    return { plugins: plugins.map((stored) => this.summaryOf(stored)) };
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
    };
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
    const copy = await this.copies.read(id);
    if (copy === null) {
      throw new NotFoundException(
        'PLUGIN_NO_PREVIEW',
        'This card is closed, so its files are gone',
      );
    }
    const stored = await this.store.get(slug);
    return this.content(
      path,
      stored?.approved?.files ?? null,
      copy.folder.files,
    );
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
    return { blocks: await this.runner.blocksForRun(runId) };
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

  async approve(slug: string, hash: string): Promise<PluginSummary> {
    return this.summaryOf(
      await this.changing(slug, () => this.store.approve(slug, hash)),
    );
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
    return this.summaryOf(
      await this.changing(slug, () =>
        this.store.writeManifest(
          slug,
          baseHash,
          (text) => withPluginSettings(text, settings),
          { keepsApproval: true },
        ),
      ),
    );
  }

  async delete(slug: string): Promise<boolean> {
    const removed = await this.store.delete(slug);
    this.runner.forget(slug);
    this.pages.forget(slug);
    return removed;
  }

  private summaryOf(stored: StoredPlugin): PluginSummary {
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
      state: stored.state,
      error: stored.error,
      hash: stored.hash,
      path: this.store.pathOf(stored.slug),
      lastRunAt: lastRun?.at ?? null,
      lastRunError: lastRun?.error ?? null,
    };
  }
}
