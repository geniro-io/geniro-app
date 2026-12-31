import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import {
  HOST_PLUGIN_TOOL,
  type HostPluginOutcome,
  type HostPluginProposal,
  SINGLE_AGENT_NODE,
} from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { PluginProposalBroker } from '../../agents/services/plugin-proposal.broker';
import { pluginCardInput } from '../../agents/utils/host-plugin';
import { localMediaRoots } from '../../agents/utils/local-media-roots';
import { isWithinDirectory } from '../../agents/utils/path-within';
import { existingDirectory } from '../../agents/utils/resolve-directory';
import {
  type CardRefusal,
  HomeCards,
  type PreparedCard,
} from '../../machines/services/home-cards.service';
import { folderHere } from '../../machines/utils/machine-state';
import { ProjectRootsService } from '../../projects/services/project-roots.service';
import {
  type Plugin,
  PLUGIN_SAMPLE_MAX_CHARS,
  PLUGIN_SLUG_RE,
  PLUGIN_UNDRAWN_COMPONENTS,
  type PluginState,
  type SavePluginInput,
  type StoredPlugin,
} from '../plugins.types';
import { describeAgent, snapshotOf, toolsProblem } from '../utils/plugin-agent';
import {
  pluginFileFields,
  type PluginFileInput,
  pluginFileText,
  pluginPlaces,
  pluginRowButtons,
  type PluginSettingsChange,
  readPluginText,
  withPluginSettings,
} from '../utils/plugin-file';
import {
  copyPluginFiles,
  type PackedPluginFiles,
  packedFiles,
  type PluginFiles,
  pluginFilesHash,
  readPluginFolder,
  unpackedFiles,
} from '../utils/plugin-folder';
import {
  describePluginFiles,
  describePluginSites,
} from '../utils/plugin-review';
import { slugOfName } from '../utils/plugin-slug';
import { readPluginSummary } from '../utils/plugin-summary';
import { PluginProposalFilesService } from './plugin-proposal-files.service';
import { pluginMatchesFolder } from './plugin-runner.service';
import { PluginStepsService } from './plugin-steps.service';
import {
  manifestText,
  PluginStoreService,
  withManifest,
} from './plugin-store.service';

interface Refusal {
  ok: false;
  error: string;
  /** The code the call is refused with; `INVALID_ARGS` when absent. */
  code?: string;
}

export type PluginProposalRead =
  { ok: true; proposal: HostPluginProposal & { id: string } } | Refusal;

type FilesRead = { ok: true; files: PluginFiles } | Refusal;

/** What a chat on another machine asks of the Geniro that keeps its plugins: a card, or a read. */
type PluginAsk =
  | { how: 'save'; input: SavePluginInput; files: PackedPluginFiles | null }
  | { how: 'list' }
  | { how: 'copy'; slug: string };

type PackedCopy = Omit<PluginCopy, 'dir' | 'files'> & {
  files: PackedPluginFiles;
};

/** A plugin of this chat, as `read_plugin` lists it. */
export interface PluginListing {
  slug: string;
  name: string;
  state: PluginState;
  kind: 'page' | 'view';
  folders: string[];
}

/** A copy of a plugin's files an agent may change. */
export interface PluginCopy {
  slug: string;
  dir: string;
  state: PluginState;
  error: string | null;
  base: string;
  files: string[];
  sample: unknown;
}

const refuse = (error: string): Refusal => ({ ok: false, error });

/** The fields a manifest is written from; a call that names `dir` brings the manifest itself. */
const FIELDS = [
  'name',
  'folders',
  'refresh_minutes',
  'timeout_seconds',
  'command',
  'view',
  'summary',
  'places',
  'buttons',
] as const satisfies readonly (keyof SavePluginInput)[];

/**
 * Turns a `save_plugin` call into the card it raises: Geniro's own copy of the
 * files Approve would write, checked as the store checks them, and what the card
 * shows of them against the copy the user approved. The files are the agent's
 * folder, or the plugin's own with a manifest written from the call's fields.
 *
 * What the user sets in Geniro is never the agent's to change: a plugin switched
 * off stays off, a place or a schedule switched off stays off, and folders left out are the
 * plugin's own, or for a new one the chat's folder — the repository for a
 * worktree, which goes when its card is done. No command is run here; for an
 * agent step the CLI is asked what its servers' tools are, and no model.
 */
@Injectable()
export class PluginProposalService implements OnModuleInit {
  constructor(
    private readonly store: PluginStoreService,
    private readonly runs: RunDao,
    private readonly roots: ProjectRootsService,
    private readonly copies: PluginProposalFilesService,
    private readonly steps: PluginStepsService,
    @Optional() private readonly home?: HomeCards,
    @Optional() private readonly broker?: PluginProposalBroker,
  ) {}

  onModuleInit(): void {
    this.home?.keeps<PluginAsk, HostPluginProposal, HostPluginOutcome>(
      'plugin',
      {
        prepare: (ask, { runId }) => this.answerThere(runId, ask),
        write: (proposal, press) => this.broker!.write(proposal, press),
      },
    );
  }

  /** Asked by a chat of this Geniro that works on another machine. */
  private async answerThere(
    runId: string,
    ask: PluginAsk,
  ): Promise<PreparedCard<HostPluginProposal>> {
    const answered = (answer: unknown): CardRefusal => ({
      ok: false,
      code: 'ANSWERED',
      message: '',
      answer,
    });
    if (ask.how === 'list') {
      return answered(await this.listFor(runId));
    }
    if (ask.how === 'copy') {
      const copy = await this.copyOf(runId, ask.slug);
      return answered(
        copy === null ? null : { ...copy, files: packedFiles(copy.files) },
      );
    }
    const given = ask.files === null ? null : await unpackedFiles(ask.files);
    if (given !== null && given.error !== null) {
      return answered(refuse(`/dir: ${given.error}`));
    }
    const prepared = await this.prepare(runId, ask.input, given?.files);
    return prepared.ok
      ? {
          ok: true,
          toolName: HOST_PLUGIN_TOOL,
          input: pluginCardInput(prepared.proposal),
          card: prepared.proposal,
        }
      : answered(prepared);
  }

  private async askHome<Answer>(
    asker: { runId: string; memberId: string },
    ask: PluginAsk,
  ): Promise<Answer> {
    const there = await this.home!.prepareThere<HostPluginProposal>(
      'plugin',
      asker,
      ask,
    );
    if (there.ok || there.answer === undefined) {
      throw new ConflictException(
        there.ok ? 'PLUGINS_UNREADABLE' : there.code,
        there.ok ? 'the plugins could not be read' : there.message,
      );
    }
    return there.answer as Answer;
  }

  /** A card for a chat whose plugins another Geniro keeps: the files go there, and are checked there. */
  private async prepareThere(
    asker: { runId: string; memberId: string },
    input: SavePluginInput,
  ): Promise<PluginProposalRead> {
    const brought =
      input.dir === undefined
        ? null
        : await this.folderOf(input.dir, await this.chatFolder(asker.runId));
    if (brought !== null && !brought.ok) {
      return brought;
    }
    const there = await this.home!.prepareThere<
      HostPluginProposal & { id: string }
    >('plugin', asker, {
      how: 'save',
      input,
      files: brought === null ? null : packedFiles(brought.files),
    } satisfies PluginAsk);
    if (there.ok) {
      return { ok: true, proposal: there.card };
    }
    return (
      (there.answer as Refusal | undefined) ?? {
        ok: false,
        code: there.code,
        error: there.message,
      }
    );
  }

  /** The call that raised a prepared card is over; see {@link PluginProposalFilesService.settled}. */
  settled(id: string, standing: boolean): Promise<void> {
    return this.copies.settled(id, standing);
  }

  async prepare(
    runId: string,
    input: SavePluginInput,
    /** The files of its folder, for a chat whose folder is on another machine. */
    given?: PluginFiles,
    memberId = SINGLE_AGENT_NODE,
  ): Promise<PluginProposalRead> {
    if (this.home?.isAway(runId) === true) {
      return this.prepareThere({ runId, memberId }, input);
    }
    if (input.slug !== undefined && !PLUGIN_SLUG_RE.test(input.slug)) {
      return refuse('/slug: lowercase letters, digits, - and _ only');
    }
    const extra = FIELDS.find((field) => input[field] !== undefined);
    if (input.dir !== undefined && extra !== undefined) {
      return refuse(
        `/dir: the folder brings its own plugin.yaml, so leave out ${extra}; pass either dir or the fields`,
      );
    }
    if (
      input.sample !== undefined &&
      JSON.stringify(input.sample).length > PLUGIN_SAMPLE_MAX_CHARS
    ) {
      return refuse(
        `/sample: at most ${PLUGIN_SAMPLE_MAX_CHARS / 1024} KB; trim it to a few rows`,
      );
    }
    const existing =
      input.slug === undefined ? null : await this.store.get(input.slug);
    const folder = await this.chatFolder(runId);
    const brought =
      input.dir === undefined
        ? this.filesOfFields(input, existing)
        : await this.filesOfFolder(input.dir, input, existing, folder, given);
    if (!brought.ok) {
      return brought;
    }
    const settings = await this.settingsOf(brought.files, existing, folder);
    if (!settings.ok) {
      return settings;
    }
    const text = withPluginSettings(
      manifestText(brought.files),
      settings.change,
    );
    const files = withManifest(brought.files, text);
    const filesHash = pluginFilesHash(files);
    const read = this.store.read({ files, hash: filesHash, error: null });
    if (!read.ok) {
      return refuse(read.error);
    }
    const { plugin } = read;
    const viewError = this.viewError(plugin);
    if (viewError !== null) {
      return refuse(viewError);
    }
    if (input.slug === undefined) {
      const namesake = await this.namesakeOf(plugin);
      if (namesake !== null) {
        return refuse(
          `/name: "${namesake.name}" already shows in these folders as slug "${namesake.slug}"; pass that slug to change it, or choose another name`,
        );
      }
    }
    const approved = existing?.approved ?? null;
    const sample =
      input.sample ??
      (existing === null || approved === null
        ? undefined
        : await this.store.sampleOf(existing.slug, approved.hash));
    if (plugin.page !== undefined && sample === undefined) {
      return refuse(
        '/sample: a plugin with a page needs what its command printed, or the card has nothing to draw the page with',
      );
    }
    const standing =
      approved === null || existing === null
        ? null
        : snapshotOf(
            plugin,
            await this.store.toolsOf(existing.slug, approved.hash),
          );
    const tools = await this.steps.look(plugin, standing?.checked);
    const changes = toolsProblem(plugin, tools, { onlyChanges: true });
    if (changes !== null) {
      return refuse(`/buttons: ${changes}`);
    }
    // Steps the user approved before may miss a server they removed since: that is theirs to put right.
    const wrong =
      tools === null || standing !== null
        ? null
        : await this.steps.wrongName(plugin, tools);
    if (wrong !== null) {
      return refuse(`/buttons: ${wrong}`);
    }
    const id = await this.copies.keep(files, sample, tools);
    return {
      ok: true,
      proposal: {
        id,
        filesHash,
        slug: input.slug ?? (await this.freeSlug(slugOfName(plugin.name))),
        name: plugin.name,
        text,
        previousText: approved?.text ?? null,
        baseHash: existing?.hash ?? null,
        command: plugin.command,
        folders: plugin.folders,
        refreshMinutes: plugin.refresh_minutes,
        timeoutSeconds: plugin.timeout_seconds,
        buttons: plugin.buttons.map(({ id: buttonId, command, confirm }) => ({
          id: buttonId,
          command: command ?? null,
          confirm,
        })),
        agent: describeAgent(plugin, tools),
        schedule:
          plugin.schedule === undefined
            ? null
            : {
                on: plugin.schedule.on,
                days: plugin.schedule.days,
                times: plugin.schedule.times,
                keptOff: settings.scheduleKeptOff,
              },
        message: plugin.message?.title ?? null,
        view: plugin.view ?? null,
        page: plugin.page ?? null,
        sites: describePluginSites(
          approved?.plugin?.sites ?? [],
          plugin.sites ?? [],
        ),
        files: describePluginFiles(approved?.files ?? null, files),
        summary:
          plugin.summary === undefined
            ? null
            : readPluginSummary(plugin.summary, sample ?? null),
        places: pluginPlaces(plugin),
        placesKeptOff: settings.placesKeptOff,
        sample: sample ?? null,
      },
    };
  }

  /** The plugins whose blocks this chat shows, or would once they are switched on. */
  async listFor(
    runId: string,
    memberId = SINGLE_AGENT_NODE,
  ): Promise<PluginListing[]> {
    if (this.home?.isAway(runId) === true) {
      return this.askHome({ runId, memberId }, { how: 'list' });
    }
    const place = await this.chatPlace(runId);
    return (await this.store.list()).flatMap((stored) => {
      const plugin = stored.plugin ?? stored.approved?.plugin ?? null;
      return plugin !== null &&
        (plugin.folders.length === 0 || pluginMatchesFolder(plugin, place))
        ? [
            {
              slug: stored.slug,
              name: plugin.name,
              state: stored.state,
              kind: plugin.page === undefined ? 'view' : 'page',
              folders: plugin.folders,
            } as const,
          ]
        : [];
    });
  }

  /** The plugin's files as they stand, copied into a fresh temporary folder. */
  async copyFor(
    runId: string,
    slug: string,
    memberId = SINGLE_AGENT_NODE,
  ): Promise<PluginCopy | null> {
    let copy: Omit<PluginCopy, 'dir' | 'files'> & { files: PluginFiles };
    if (this.home?.isAway(runId) === true) {
      const there = await this.askHome<PackedCopy | null>(
        { runId, memberId },
        { how: 'copy', slug },
      );
      if (there === null) {
        return null;
      }
      copy = { ...there, files: (await unpackedFiles(there.files)).files };
    } else {
      const here = await this.copyOf(runId, slug);
      if (here === null) {
        return null;
      }
      copy = here;
    }
    const dir = await mkdtemp(join(tmpdir(), `geniro-plugin-${slug}-`));
    await copyPluginFiles(dir, copy.files);
    return { ...copy, dir, files: [...copy.files.keys()].sort() };
  }

  private async copyOf(
    runId: string,
    slug: string,
  ): Promise<
    (Omit<PluginCopy, 'dir' | 'files'> & { files: PluginFiles }) | null
  > {
    const listed = await this.listFor(runId);
    const stored = listed.some((plugin) => plugin.slug === slug)
      ? await this.store.get(slug)
      : null;
    if (stored === null) {
      return null;
    }
    return {
      slug,
      state: stored.state,
      error: stored.error,
      base: stored.hash,
      files: stored.files,
      sample:
        stored.approved === null
          ? null
          : ((await this.store.sampleOf(slug, stored.approved.hash)) ?? null),
    };
  }

  private filesOfFields(
    input: SavePluginInput,
    existing: StoredPlugin | null,
  ): FilesRead {
    const { name, command, view } = input;
    if (name === undefined || command === undefined || view === undefined) {
      return refuse(
        `/${name === undefined ? 'name' : command === undefined ? 'command' : 'view'}: required, unless dir names a folder with a plugin.yaml`,
      );
    }
    const kept = existing === null ? {} : pluginFileFields(existing.text);
    const refresh = input.refresh_minutes ?? kept.refresh_minutes;
    const timeout = input.timeout_seconds ?? kept.timeout_seconds;
    const buttons = input.buttons ?? kept.buttons;
    const summary = input.summary ?? kept.summary;
    const places = input.places ?? kept.places;
    const folders = input.folders ?? kept.folders;
    const { schedule, message } = kept;
    const file = {
      name,
      ...(kept.enabled === undefined ? {} : { enabled: kept.enabled }),
      ...(folders === undefined ? {} : { folders }),
      ...(refresh === undefined ? {} : { refresh_minutes: refresh }),
      ...(timeout === undefined ? {} : { timeout_seconds: timeout }),
      command,
      view,
      ...(summary === undefined ? {} : { summary }),
      ...(summary === undefined || places === undefined ? {} : { places }),
      ...(!Array.isArray(buttons) || buttons.length === 0 ? {} : { buttons }),
      ...(schedule === undefined ? {} : { schedule }),
      ...(message === undefined ? {} : { message }),
    } as PluginFileInput;
    return {
      ok: true,
      files: withManifest(
        existing?.files ?? new Map(),
        pluginFileText(file, existing?.text ?? null),
      ),
    };
  }

  private async filesOfFolder(
    dir: string,
    { slug, base }: SavePluginInput,
    existing: StoredPlugin | null,
    chatFolder: string | null,
    given: PluginFiles | undefined,
  ): Promise<FilesRead> {
    const brought =
      given === undefined
        ? await this.folderOf(dir, chatFolder)
        : ({ ok: true, files: given } as const);
    if (!brought.ok) {
      return brought;
    }
    if (slug !== undefined && base === undefined && existing !== null) {
      return refuse(
        '/base: pass the base read_plugin answered with these files',
      );
    }
    if (base !== undefined && base !== existing?.hash) {
      return {
        ok: false,
        code: 'PLUGIN_CHANGED',
        error: `plugin ${slug ?? ''} is not what you read any more; call read_plugin again and make your change on its files`,
      };
    }
    return brought;
  }

  /** The files of a folder the chat may name. */
  private async folderOf(
    dir: string,
    chatFolder: string | null,
  ): Promise<FilesRead> {
    const real = isAbsolute(dir) ? await realpath(dir).catch(() => null) : null;
    if (real === null) {
      return refuse('/dir: must be the absolute path of a folder that exists');
    }
    const roots = await Promise.all(
      localMediaRoots(chatFolder).map((root) =>
        realpath(root).catch(() => root),
      ),
    );
    if (!roots.some((root) => isWithinDirectory(real, root))) {
      return refuse(
        "/dir: must be inside this chat's folder or a temporary folder",
      );
    }
    const folder = await readPluginFolder(real);
    return folder === null || folder.error !== null
      ? refuse(`/dir: ${folder?.error ?? 'no such folder'}`)
      : { ok: true, files: folder.files };
  }

  /** What Geniro puts into the manifest before the card shows it. */
  private async settingsOf(
    files: PluginFiles,
    existing: StoredPlugin | null,
    chatFolder: string | null,
  ): Promise<
    | {
        ok: true;
        change: PluginSettingsChange;
        placesKeptOff: string[];
        scheduleKeptOff: boolean;
      }
    | Refusal
  > {
    const text = manifestText(files);
    const read = readPluginText(text);
    if (!read.ok) {
      return refuse(read.error);
    }
    const held = existing?.manifest ?? existing?.approved?.plugin ?? null;
    const change: PluginSettingsChange = {};
    if (!('folders' in pluginFileFields(text))) {
      const folders =
        held?.folders ??
        (chatFolder === null
          ? undefined
          : [await this.repositoryOf(chatFolder)]);
      if (folders === undefined) {
        return refuse(
          '/folders: this chat has no folder; name the folders the block shows in',
        );
      }
      change.folders = folders;
    }
    if (held?.enabled === false && read.plugin.enabled) {
      change.enabled = false;
    }
    const wanted = pluginPlaces(read.plugin);
    const kept =
      held?.summary === undefined
        ? wanted
        : wanted.filter((place) => pluginPlaces(held).includes(place));
    if (kept.length < wanted.length) {
      change.places = kept;
    }
    const scheduleKeptOff =
      held?.schedule?.on === false && read.plugin.schedule?.on === true;
    if (scheduleKeptOff) {
      change.schedule = { on: false };
    }
    return {
      ok: true,
      change,
      scheduleKeptOff,
      placesKeptOff: wanted.filter((place) => !kept.includes(place)),
    };
  }

  private viewError({ view = [] }: Plugin): string | null {
    const pictured = view.findIndex((component) =>
      PLUGIN_UNDRAWN_COMPONENTS.has(String(component.component)),
    );
    if (pictured >= 0) {
      return `/view/${pictured}/component: a view shows no pictures, video or sound; a plugin with a page can`;
    }
    const rowButton = pluginRowButtons(view)[0];
    return rowButton === undefined
      ? null
      : `/view/${rowButton.index}: this Button is inside a list template, so it repeats in every row, but its command cannot tell which row was pressed; put the Button outside the list, or make the plugin with a page, whose buttons say their row`;
  }

  private async chatFolder(runId: string): Promise<string | null> {
    const run = await this.runs.getById(runId);
    const folder = run === null ? null : folderHere(run);
    return folder === null ? null : existingDirectory(folder);
  }

  private async repositoryOf(folder: string): Promise<string> {
    const root = (await this.roots.rootsOf([folder])).get(folder);
    return (root === undefined ? null : existingDirectory(root)) ?? folder;
  }

  private async chatPlace(runId: string): Promise<string[]> {
    const folder = await this.chatFolder(runId);
    return folder === null ? [] : [folder, await this.repositoryOf(folder)];
  }

  private async namesakeOf(
    added: Plugin,
  ): Promise<{ slug: string; name: string } | null> {
    const wanted = added.name.trim().toLowerCase();
    for (const { slug, plugin } of await this.store.list()) {
      if (
        plugin !== null &&
        plugin.name.trim().toLowerCase() === wanted &&
        (added.resolvedFolders.length === 0 ||
          pluginMatchesFolder(plugin, added.resolvedFolders) ||
          pluginMatchesFolder(added, plugin.resolvedFolders))
      ) {
        return { slug, name: plugin.name };
      }
    }
    return null;
  }

  private async freeSlug(base: string): Promise<string> {
    for (let attempt = 1; attempt < 1000; attempt += 1) {
      const slug = attempt === 1 ? base : `${base}-${attempt}`;
      if ((await this.store.get(slug)) === null) {
        return slug;
      }
    }
    return `${base}-${Date.now()}`;
  }
}
