import { basename } from 'node:path';

import { Injectable } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { RunDao } from '../../agents/dao/run.dao';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { pointerGet } from '../../agents/utils/a2ui/a2ui-apply';
import { hasHiddenText } from '../../agents/utils/hidden-text';
import {
  type ManagedCommandOptions,
  type ManagedCommandResult,
  runManagedCommand,
} from '../../agents/utils/managed-command';
import { maskedTail, SECRET_MARGIN } from '../../agents/utils/masked-tail';
import { isWithinDirectory } from '../../agents/utils/path-within';
import { existingDirectory } from '../../agents/utils/resolve-directory';
import { redactSecrets } from '../../diagnostics/utils/redact';
import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectRootsService } from '../../projects/services/project-roots.service';
import {
  type ApprovedPlugin,
  type Plugin,
  PLUGIN_BUTTON_OUTPUT_TAIL_MAX,
  PLUGIN_ENV_VALUE_MAX,
  PLUGIN_ERROR_TEXT_MAX,
  PLUGIN_INPUT_PREFIX,
  PLUGIN_MIN_REFRESH_MS,
  PLUGIN_NOT_JSON_HEAD,
  PLUGIN_OUTPUT_MAX_CHARS,
  PLUGIN_REFRESH_SLACK_MS,
  type PluginBlock,
  type PluginButtonFile,
  type PluginPlace,
  type PluginPlaceRequest,
  type PluginPress,
  type PluginProjectBlocks,
  type PluginRunResult,
  type PluginSummaryReading,
  type StoredPlugin,
} from '../plugins.types';
import {
  pluginButtonWire,
  pluginPlaces,
  pluginRowButtons,
} from '../utils/plugin-file';
import { readPluginSummary } from '../utils/plugin-summary';
import { PluginEventBus } from './plugin-events.bus';
import { PluginPagesService } from './plugin-pages.service';
import { PluginStoreService } from './plugin-store.service';

/** The shell line form every plugin command and button runs as. */
const SHELL = '/bin/sh';

export type PluginCommandRunner = (
  options: ManagedCommandOptions,
) => Promise<ManagedCommandResult>;

/** Every command and button reads its own plugin's files from the folder this names. */
const PLUGIN_DIR_ENV = 'GENIRO_PLUGIN_DIR';

/** Where plugins run, and the folders that make a plugin's list match it. */
interface RunPlace {
  folder: string;
  candidates: string[];
  /** A project's own folder, with no thread. */
  isProject: boolean;
}

/** An approved plugin whose command may run now. */
interface Runnable {
  plugin: Plugin;
  approved: ApprovedPlugin;
}

/** Where a plugin stands: a place counts only when the approved and the live `plugin.yaml` both name it. */
function standsIn(stored: StoredPlugin): PluginPlace[] {
  const approved = stored.approved?.plugin;
  if (!approved) {
    return [];
  }
  const live = pluginPlaces(stored.manifest ?? approved);
  return pluginPlaces(approved).filter((place) => live.includes(place));
}

function withoutData(result: PluginRunResult): PluginRunResult {
  return { ...result, data: null };
}

interface CachedRun {
  result: PluginRunResult;
  /** The approved version it ran, its places aside. */
  contentHash: string;
  startedAt: number;
}

function keptData(
  result: PluginRunResult,
  previous: CachedRun | undefined,
  contentHash: string,
): PluginRunResult {
  return result.error !== null && previous?.contentHash === contentHash
    ? {
        ...result,
        data: previous.result.data,
        summary: previous.result.summary,
      }
    : result;
}

type PressOutcome = Pick<PluginPress, 'exitCode' | 'outputTail' | 'error'>;

function keyOf(...parts: string[]): string {
  return parts.join('\u0000');
}

function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * What a button's command gets: from the data the daemon holds, `*` read as the
 * row pressed, and from the fields of the page it names. Nothing is run with a
 * value missing, cut or not shown for what it is.
 */
function pressValues(
  button: PluginButtonFile,
  data: unknown,
  item: number | undefined,
  inputs: Record<string, string>,
): Record<string, string> {
  const sources = Object.entries(button.env ?? {});
  const fields = new Set(
    sources.flatMap(([, source]) =>
      source.startsWith(PLUGIN_INPUT_PREFIX)
        ? [source.slice(PLUGIN_INPUT_PREFIX.length)]
        : [],
    ),
  );
  const stray = Object.keys(inputs).find((id) => !fields.has(id));
  if (stray !== undefined) {
    throw new BadRequestException(
      'PLUGIN_INPUT_UNKNOWN',
      `Button ${button.id} takes no field ${stray}`,
    );
  }
  const env: Record<string, string> = {};
  for (const [name, source] of sources) {
    const value = source.startsWith(PLUGIN_INPUT_PREFIX)
      ? inputs[source.slice(PLUGIN_INPUT_PREFIX.length)]
      : pointerGet(data, rowPointer(source, item));
    if (value === undefined || value === null) {
      throw new BadRequestException(
        'PLUGIN_NO_DATA',
        `There is nothing at ${source || '/'} for ${name}`,
      );
    }
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    if (text.length > PLUGIN_ENV_VALUE_MAX || text.includes('\u0000')) {
      throw new BadRequestException(
        'PLUGIN_VALUE_TOO_LONG',
        `The value at ${source || '/'} for ${name} is longer than ${PLUGIN_ENV_VALUE_MAX} characters`,
      );
    }
    if (source.startsWith(PLUGIN_INPUT_PREFIX) && hasHiddenText(text, true)) {
      throw new BadRequestException(
        'PLUGIN_INPUT_HIDDEN',
        `The text typed for ${name} holds invisible or bidirectional characters`,
      );
    }
    env[name] = text;
  }
  return env;
}

function rowPointer(pointer: string, item: number | undefined): string {
  if (!pointer.split('/').includes('*')) {
    return pointer;
  }
  if (item === undefined) {
    throw new BadRequestException(
      'PLUGIN_ROW_REQUIRED',
      'Not run: the page did not say which row was pressed.',
    );
  }
  return pointer
    .split('/')
    .map((part) => (part === '*' ? String(item) : part))
    .join('/');
}

/** Whether one of `candidates` is inside one of the plugin's folders; an empty list matches every folder. */
export function pluginMatchesFolder(
  plugin: Pick<Plugin, 'resolvedFolders'>,
  candidates: readonly string[],
): boolean {
  if (plugin.resolvedFolders.length === 0) {
    return true;
  }
  return candidates.some((candidate) =>
    plugin.resolvedFolders.some((folder) =>
      isWithinDirectory(candidate.toLowerCase(), folder.toLowerCase()),
    ),
  );
}

/**
 * Runs approved plugin commands in a thread's folder, or for a project in its
 * own, and keeps the last result per (plugin, folder) in memory —
 * lost on restart, by decision. One run at a time per (plugin, folder): a second
 * caller joins the first, so a thread in the project's folder and the project
 * itself share both. The command, its buttons and the files they read come from
 * the approved copy, so an edit between the check and the spawn cannot slip in.
 */
@Injectable()
export class PluginRunnerService {
  private readonly cache = new Map<string, CachedRun>();
  private readonly inFlight = new Map<string, Promise<PluginRunResult>>();
  private readonly outdated = new WeakSet<Promise<PluginRunResult>>();
  private readonly presses = new Map<string, PluginPress>();
  private runCommand: PluginCommandRunner = runManagedCommand;

  constructor(
    private readonly store: PluginStoreService,
    private readonly processes: ProcessRegistry,
    private readonly runs: RunDao,
    private readonly roots: ProjectRootsService,
    private readonly events: PluginEventBus,
    private readonly projects: ProjectDao,
    private readonly pages: PluginPagesService,
  ) {}

  /** Test seam: the process runner. */
  useCommandRunner(runner: PluginCommandRunner): void {
    this.runCommand = runner;
  }

  /** The newest result of `slug` in any folder, for the Settings list. */
  lastRun(slug: string): PluginRunResult | null {
    let newest: PluginRunResult | null = null;
    for (const [key, cached] of this.cache) {
      if (
        key.startsWith(keyOf(slug, '')) &&
        (newest === null || cached.result.at > newest.at)
      ) {
        newest = cached.result;
      }
    }
    return newest;
  }

  /** The enabled plugins whose folders take in this run's folder, with their last result here. */
  async blocksForRun(runId: string): Promise<PluginBlock[]> {
    const place = await this.placeOfRun(runId);
    return place === null ? [] : this.blocksAt(place, false);
  }

  /** The plugins that stand by this project. */
  async blocksForProject(
    projectId: string,
    summaryOnly: boolean,
  ): Promise<PluginProjectBlocks> {
    const project = await this.projectOrThrow(projectId);
    const folder = existingDirectory(project.folder);
    const place =
      folder === null
        ? {
            folder: project.folder,
            candidates: [project.folder],
            isProject: true,
          }
        : await this.placeAt(folder, true);
    return {
      blocks: await this.blocksAt(place, summaryOnly),
      folder: place.folder,
      folderFound: folder !== null,
    };
  }

  private async blocksAt(
    place: RunPlace,
    summaryOnly: boolean,
  ): Promise<PluginBlock[]> {
    const blocks: PluginBlock[] = [];
    for (const stored of await this.store.list()) {
      const approved = stored.approved?.plugin ?? null;
      const live = stored.manifest ?? approved;
      if (
        live === null ||
        (stored.plugin === null && approved === null) ||
        !live.enabled ||
        !pluginMatchesFolder(live, place.candidates) ||
        (place.isProject && !this.standsInProject(stored, live))
      ) {
        continue;
      }
      blocks.push(this.blockOf(stored, live, place, summaryOnly));
    }
    return blocks;
  }

  private standsInProject(stored: StoredPlugin, live: Plugin): boolean {
    return live.folders.length > 0 && standsIn(stored).includes('project');
  }

  /**
   * What is drawn is the approved copy; the live file says only whether and
   * where it shows, so a changed plugin can still be switched off. One never
   * approved is its name, its state and Review.
   */
  private blockOf(
    stored: StoredPlugin,
    live: Plugin,
    place: RunPlace,
    summaryOnly: boolean,
  ): PluginBlock {
    const approved = stored.approved?.plugin ?? null;
    const page = this.pages.pageOf(stored);
    const result =
      this.cache.get(keyOf(stored.slug, place.folder))?.result ?? null;
    return {
      slug: stored.slug,
      name: (approved ?? live).name,
      state: stored.state,
      error: stored.error,
      hash: stored.hash,
      contentHash: stored.approved?.contentHash ?? null,
      folder: place.folder,
      folderName: basename(place.candidates.at(-1) ?? place.folder),
      view: approved === null ? [] : (approved.view ?? null),
      page: page.page,
      pageError: page.error,
      refreshMinutes: (approved ?? live).refresh_minutes,
      buttons: (approved?.buttons ?? []).map(pluginButtonWire),
      summary:
        approved?.summary === undefined
          ? null
          : (result?.summary ?? readPluginSummary(approved.summary, null)),
      everyFolder: live.folders.length === 0,
      places: standsIn(stored),
      placesOn: pluginPlaces(live),
      result: result === null || !summaryOnly ? result : withoutData(result),
      presses: (approved?.buttons ?? []).flatMap(
        ({ id }) =>
          this.presses.get(keyOf(stored.slug, id, place.folder)) ?? [],
      ),
    };
  }

  /**
   * The plugin's data in this place. `force` (the user's ↻) always runs, joining a run already in flight; otherwise the cached
   * result answers while it is fresh — counted from when its run started,
   * `refresh_minutes` and never under a minute, less a few seconds' slack
   * so a timer tick on the dot still runs. `summaryOnly` leaves the data out of
   * the answer, never out of what is kept.
   */
  async run(
    slug: string,
    at: PluginPlaceRequest,
    options: { force?: boolean; summaryOnly?: boolean } = {},
  ): Promise<PluginRunResult> {
    const result = await this.runAt(slug, await this.requirePlace(at), options);
    return options.summaryOnly === true ? withoutData(result) : result;
  }

  private async runAt(
    slug: string,
    place: RunPlace,
    options: { force?: boolean },
    waited = false,
  ): Promise<PluginRunResult> {
    const stored = await this.store.getOrThrow(slug);
    const { plugin, approved } = this.runnable(stored, place);
    const { contentHash } = approved;
    const key = keyOf(slug, place.folder);
    const joined = this.inFlight.get(key);
    if (joined !== undefined) {
      // One wait at most: what runs after it started later than this request.
      return this.outdated.has(joined) && !waited
        ? joined
            .catch(() => undefined)
            .then(() => this.runAt(slug, place, options, true))
        : joined;
    }
    const cached = this.cache.get(key);
    if (
      options.force !== true &&
      cached !== undefined &&
      cached.contentHash === contentHash
    ) {
      const period = Math.max(
        plugin.refresh_minutes * 60_000,
        PLUGIN_MIN_REFRESH_MS,
      );
      if (Date.now() - cached.startedAt < period - PLUGIN_REFRESH_SLACK_MS) {
        return cached.result;
      }
    }
    const startedAt = Date.now();
    const running: Promise<PluginRunResult> = this.runData(
      slug,
      plugin,
      approved,
      place.folder,
    )
      .then((result) => {
        if (this.inFlight.get(key) !== running) {
          return result;
        }
        const kept = keptData(result, this.cache.get(key), contentHash);
        this.cache.set(key, {
          result: kept,
          contentHash,
          startedAt: this.outdated.has(running) ? 0 : startedAt,
        });
        return kept;
      })
      .finally(() => {
        if (this.inFlight.get(key) === running) {
          this.inFlight.delete(key);
        }
      });
    this.inFlight.set(key, running);
    return running;
  }

  /**
   * Run one of the plugin's buttons in this place. `dataAt` is the
   * result the user saw: a cache that moved on since is refused
   * `PLUGIN_DATA_CHANGED`, so values reach the command only from data the
   * user was shown — read here from the daemon's own copy, never the client's.
   * The one thing taken from the client is text typed on the plugin's page, and
   * only for the fields the approved button names; such a button always asks, and
   * the question shows that text.
   * The press and how it ended are kept, and announced as they change, so a
   * client that lost the answer or came back later still learns both.
   */
  async press(
    slug: string,
    buttonId: string,
    at: PluginPlaceRequest,
    {
      dataAt,
      item,
      inputs = {},
    }: { dataAt: string; item?: number; inputs?: Record<string, string> },
  ): Promise<PluginPress> {
    const place = await this.requirePlace(at);
    const stored = await this.store.getOrThrow(slug);
    const { plugin, approved } = this.runnable(stored, place);
    const button = plugin.buttons.find(
      (candidate) => candidate.id === buttonId,
    );
    if (button === undefined) {
      throw new NotFoundException(
        'PLUGIN_BUTTON_NOT_FOUND',
        `Plugin ${slug} has no button ${buttonId}`,
      );
    }
    if (
      pluginRowButtons(plugin.view ?? []).some(
        (row) => row.buttonId === buttonId,
      )
    ) {
      throw new BadRequestException(
        'PLUGIN_ROW_BUTTON',
        'Not run: a button in a list cannot tell which row you pressed. Ask an agent to move it out of the list.',
      );
    }
    const cached = this.cache.get(keyOf(slug, place.folder));
    if (
      cached === undefined ||
      cached.result.at !== dataAt ||
      cached.contentHash !== approved.contentHash
    ) {
      throw new ConflictException(
        'PLUGIN_DATA_CHANGED',
        'Not run: the data changed. Look again and press once more.',
      );
    }
    if (cached.result.error !== null) {
      throw new ConflictException(
        'PLUGIN_DATA_CHANGED',
        'Not run: the last refresh failed, so this data may be old. Refresh and press again.',
      );
    }
    const env = pressValues(button, cached.result.data, item, inputs);
    const busyKey = keyOf(slug, buttonId, place.folder);
    if (this.presses.get(busyKey)?.finishedAt === null) {
      throw new ConflictException(
        'PLUGIN_BUSY',
        'This button is already running here',
      );
    }
    const press: PluginPress = {
      buttonId,
      item: item ?? null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      exitCode: null,
      outputTail: '',
      error: null,
    };
    const keep = (kept: PluginPress): void => {
      this.presses.set(busyKey, kept);
      this.events.publish({ slug });
    };
    keep(press);
    let ended: PluginPress = {
      ...press,
      error: 'Geniro could not run the command',
    };
    try {
      ended = {
        ...press,
        ...(await this.runButton(slug, button, approved, place.folder, env)),
      };
      this.outdate(keyOf(slug, place.folder));
      void this.run(slug, at).catch(() => undefined);
    } finally {
      ended.finishedAt = new Date().toISOString();
      keep(ended);
    }
    return ended;
  }

  private async runButton(
    slug: string,
    button: PluginButtonFile,
    approved: ApprovedPlugin,
    folder: string,
    env: Record<string, string>,
  ): Promise<PressOutcome> {
    const result = await this.runFrom(slug, approved, {
      label: `plugin-button:${slug}:${button.id}`,
      command: SHELL,
      args: ['-c', button.command],
      cwd: folder,
      timeoutMs: button.timeout_minutes * 60_000,
      processes: this.processes,
      env,
      maxOutputChars: PLUGIN_BUTTON_OUTPUT_TAIL_MAX + SECRET_MARGIN,
      keepOutput: 'tail',
      endGroupOnExit: true,
    });
    const outputTail = maskedTail(
      result.output ?? '',
      PLUGIN_BUTTON_OUTPUT_TAIL_MAX,
    );
    if (result.spawnError !== undefined) {
      return {
        exitCode: null,
        outputTail,
        error: `could not start: ${result.spawnError}`,
      };
    }
    if (result.timedOut) {
      return {
        exitCode: null,
        outputTail,
        error: `timed out after ${button.timeout_minutes} min`,
      };
    }
    return {
      exitCode: result.code,
      outputTail,
      error:
        result.code === 0
          ? null
          : result.code === null
            ? 'killed by a signal'
            : `exit ${result.code}`,
    };
  }

  /** Run a command from the approved copy, whose files stay in place until it ends. */
  private async runFrom(
    slug: string,
    approved: ApprovedPlugin,
    options: ManagedCommandOptions,
  ): Promise<ManagedCommandResult> {
    const release = this.store.hold(slug, approved.hash);
    try {
      return await this.runCommand({
        ...options,
        env: { ...options.env, [PLUGIN_DIR_ENV]: approved.dir },
      });
    } finally {
      release();
    }
  }

  private outdate(key: string): void {
    const running = this.inFlight.get(key);
    if (running !== undefined) {
      this.outdated.add(running);
    }
    const cached = this.cache.get(key);
    if (cached !== undefined) {
      this.cache.set(key, { ...cached, startedAt: 0 });
    }
  }

  /** Forget every result of `slug`, as after a delete. */
  forget(slug: string): void {
    const prefix = keyOf(slug, '');
    for (const map of [this.cache, this.inFlight]) {
      for (const key of [...map.keys()]) {
        if (key.startsWith(prefix)) {
          map.delete(key);
        }
      }
    }
  }

  private runnable(stored: StoredPlugin, place: RunPlace): Runnable {
    const { plugin, approved } = stored;
    if (plugin === null) {
      throw new BadRequestException(
        'PLUGIN_INVALID',
        stored.error ?? 'the plugin files do not read',
      );
    }
    if (!pluginMatchesFolder(plugin, place.candidates)) {
      throw new BadRequestException(
        'PLUGIN_FOLDER_MISMATCH',
        `Plugin ${stored.slug} is not set to show in ${place.folder}`,
      );
    }
    if (place.isProject && plugin.folders.length === 0) {
      throw new BadRequestException(
        'PLUGIN_NOT_IN_PROJECT',
        `Plugin ${stored.slug} is set to every folder, so it does not stand by a project`,
      );
    }
    if (stored.state !== 'approved' || approved === null) {
      throw new BadRequestException(
        'PLUGIN_NOT_APPROVED',
        `Plugin ${stored.slug} changed since it was approved; review and approve it first`,
      );
    }
    if (place.isProject && !standsIn(stored).includes('project')) {
      throw new BadRequestException(
        'PLUGIN_NOT_IN_PROJECT',
        `Plugin ${stored.slug} is not set to stand by a project`,
      );
    }
    if (!plugin.enabled) {
      throw new BadRequestException(
        'PLUGIN_DISABLED',
        `Plugin ${stored.slug} is switched off`,
      );
    }
    return { plugin, approved };
  }

  /**
   * The place a request names: a thread, or a project with the folder the client
   * showed. A project's folder can move while its page is open, so one that is no
   * longer the project's is refused rather than run somewhere the user did not see.
   */
  private async requirePlace({
    runId,
    projectId,
    folder,
  }: PluginPlaceRequest): Promise<RunPlace> {
    if (
      projectId !== undefined &&
      folder !== undefined &&
      runId === undefined
    ) {
      const project = await this.projectOrThrow(projectId);
      const current = existingDirectory(project.folder);
      if (folder !== (current ?? project.folder)) {
        throw new ConflictException(
          'PLUGIN_FOLDER_CHANGED',
          "Not run: the project's folder changed. Look again and press once more.",
        );
      }
      if (current === null) {
        throw new BadRequestException(
          'PLUGIN_FOLDER_INVALID',
          `Project folder not found: ${project.folder}`,
        );
      }
      return this.placeAt(current, true);
    }
    if (
      runId === undefined ||
      projectId !== undefined ||
      folder !== undefined
    ) {
      throw new BadRequestException(
        'PLUGIN_PLACE_INVALID',
        'Name either a thread (runId) or a project with its folder (projectId and folder)',
      );
    }
    const place = await this.placeOfRun(runId);
    if (place === null) {
      throw new BadRequestException(
        'PLUGIN_FOLDER_INVALID',
        'This thread has no folder to run a plugin in',
      );
    }
    return place;
  }

  private async projectOrThrow(projectId: string): Promise<{ folder: string }> {
    const project = await this.projects.getById(projectId);
    if (project === null) {
      throw new NotFoundException('PROJECT_NOT_FOUND', 'No such project');
    }
    return project;
  }

  /** Null for a run that is gone or has no usable folder. */
  private async placeOfRun(runId: string): Promise<RunPlace | null> {
    const run = await this.runs.getById(runId);
    const folder =
      run === null || run.cwd === null ? null : existingDirectory(run.cwd);
    return folder === null ? null : this.placeAt(folder, false);
  }

  /**
   * The folder and what counts as being in it: the folder itself and, for a
   * board card's worktree or another git worktree, the folder it was cut from.
   */
  private async placeAt(folder: string, isProject: boolean): Promise<RunPlace> {
    const roots = await this.roots.rootsOf([folder]);
    const root = roots.get(folder);
    const rootFolder = root === undefined ? null : existingDirectory(root);
    return {
      folder,
      candidates:
        rootFolder === null || rootFolder === folder
          ? [folder]
          : [folder, rootFolder],
      isProject,
    };
  }

  private async runData(
    slug: string,
    plugin: Plugin,
    approved: ApprovedPlugin,
    folder: string,
  ): Promise<PluginRunResult> {
    const summaryOf = (data: unknown): PluginSummaryReading | null =>
      plugin.summary === undefined
        ? null
        : readPluginSummary(plugin.summary, data);
    const result = await this.runFrom(slug, approved, {
      label: `plugin:${slug}`,
      command: SHELL,
      args: ['-c', plugin.command],
      cwd: folder,
      timeoutMs: plugin.timeout_seconds * 1000,
      processes: this.processes,
      maxOutputChars: PLUGIN_OUTPUT_MAX_CHARS,
      keepOutput: 'head',
      endGroupOnExit: true,
    });
    const at = new Date().toISOString();
    const stderrTail = cut(
      redactSecrets(result.stderr.slice(-PLUGIN_ERROR_TEXT_MAX * 2)),
      PLUGIN_ERROR_TEXT_MAX,
    );
    const failed = (error: string): PluginRunResult => ({
      at,
      data: null,
      error: cut(redactSecrets(error), PLUGIN_ERROR_TEXT_MAX),
      exitCode: result.code,
      stderrTail,
      summary: summaryOf(null),
    });
    if (result.spawnError !== undefined) {
      return failed(`could not start: ${result.spawnError}`);
    }
    if (result.timedOut) {
      return failed(`timed out after ${plugin.timeout_seconds} s`);
    }
    if (result.code !== 0) {
      return failed(
        result.code === null ? 'killed by a signal' : `exit ${result.code}`,
      );
    }
    if (result.stdout.length >= PLUGIN_OUTPUT_MAX_CHARS) {
      return failed('the command printed more than 1 MB');
    }
    try {
      const data = JSON.parse(result.stdout) as unknown;
      return {
        at,
        data,
        error: null,
        exitCode: 0,
        stderrTail,
        summary: summaryOf(data),
      };
    } catch {
      return failed(
        `the command did not print JSON: ${result.stdout.slice(0, PLUGIN_NOT_JSON_HEAD)}`,
      );
    }
  }
}
