import {
  lstat,
  lutimes,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
} from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { environment } from '../../../environments';
import {
  APPROVED_COPY_DIR,
  BACKUP_DIR,
  BACKUPS_KEPT,
} from '../../../utils/approved-file-store';
import { atomicWrite } from '../../../utils/atomic-file';
import {
  type ApprovedPlugin,
  PLUGIN_MANIFEST,
  PLUGIN_SAMPLE_MAX_CHARS,
  PLUGIN_SLUG_RE,
  PLUGINS_DIR_NAME,
  type StoredPlugin,
} from '../plugins.types';
import {
  type PluginToolsSnapshot,
  stepFilesError,
} from '../utils/plugin-agent';
import {
  type PluginRead,
  readPluginText,
  withoutPluginSettings,
} from '../utils/plugin-file';
import {
  copyPluginFiles,
  type PluginFiles,
  pluginFilesHash,
  type PluginFolderReading,
  readPluginFolder,
  removePluginFolder,
  replacePluginFiles,
  writeReadOnlyPluginFolder,
} from '../utils/plugin-folder';
import { buildPluginPage } from '../utils/plugin-page-html';
import { PluginEventBus } from './plugin-events.bus';

/** Inside `.approved/<slug>/`: one line, the hash of the version that counts. */
const CURRENT_FILE = 'current';
const HASH_RE = /^[0-9a-f]{64}$/;
/** What is kept beside an approved version, `<hash>.<kind>.json`, and goes with it. */
const SAMPLE_FILE = 'sample';
const TOOLS_FILE = 'tools';
const PAGE_CHECKS_KEPT = 200;

export interface PluginStoreOptions {
  /** Directory override (test seam); default `<userData>/plugins`. */
  pluginsDir?: string;
}

export interface PluginWriteOptions {
  /** The version the caller read: a string must still stand, null means it saw no such plugin. */
  baseHash: string | null;
  /** Record the files as approved too: only for a write the user pressed for. */
  approve: boolean;
  /** Data for later previews; left out, the version it replaces hands its own on. */
  sample?: unknown;
  /** The tools of its agent steps as the user approved them; left out, handed on likewise. */
  tools?: PluginToolsSnapshot;
}

export function manifestText(files: PluginFiles): string {
  return files.get(PLUGIN_MANIFEST)?.bytes.toString('utf8') ?? '';
}

export function withManifest(files: PluginFiles, text: string): PluginFiles {
  return new Map(files).set(PLUGIN_MANIFEST, {
    bytes: Buffer.from(text, 'utf8'),
    executable: false,
  });
}

/**
 * The plugin folders: `<userData>/plugins/<slug>/`, each approved only while its
 * paths and bytes equal the copy in `.approved/<slug>/<hash>/` that `current`
 * names, so an edit by hand is found on every read without a watcher. What runs
 * and what is drawn is taken from that copy, which nothing can write into.
 *
 * A write on the user's press puts the live files first and the approved copy
 * last, and `current` moves by one rename: a crash leaves the old version or the
 * new one, never a mix, and never one approved by accident. Writes and reads are
 * serialized per plugin, and a write backs the folder up first.
 */
@Injectable()
export class PluginStoreService implements OnApplicationBootstrap {
  readonly dir: string;
  private readonly saving = new Map<string, Promise<unknown>>();
  private readonly held = new Map<string, number>();
  private readonly pageChecks = new Map<string, string | null>();

  constructor(
    options: PluginStoreOptions = {},
    private readonly events?: PluginEventBus,
  ) {
    this.dir =
      options.pluginsDir ?? join(environment.userDataDir, PLUGINS_DIR_NAME);
  }

  async onApplicationBootstrap(): Promise<void> {
    const slugs = await readdir(join(this.dir, APPROVED_COPY_DIR)).catch(
      () => [] as string[],
    );
    for (const slug of slugs.filter((name) => PLUGIN_SLUG_RE.test(name))) {
      await this.serialized(slug, () => this.sweepApproved(slug));
    }
  }

  pathOf(slug: string): string {
    if (!PLUGIN_SLUG_RE.test(slug)) {
      throw new BadRequestException(
        'PLUGIN_SLUG_INVALID',
        `A plugin slug is lowercase letters, digits, - and _: ${slug}`,
      );
    }
    return join(this.dir, slug);
  }

  async list(): Promise<StoredPlugin[]> {
    const entries = await readdir(this.dir, { withFileTypes: true }).catch(
      () => [],
    );
    const slugs = entries
      .filter(
        (entry) =>
          PLUGIN_SLUG_RE.test(entry.name) &&
          (entry.isDirectory() || entry.isSymbolicLink()),
      )
      .map((entry) => entry.name)
      .sort();
    const read = await Promise.all(
      slugs.map((slug) =>
        this.get(slug).catch((error: unknown) => unreadable(slug, error)),
      ),
    );
    return read.filter((stored): stored is StoredPlugin => stored !== null);
  }

  /** The plugin as it stands on disk, or null when there is no such folder. */
  get(slug: string): Promise<StoredPlugin | null> {
    return this.serialized(slug, () => this.standing(slug));
  }

  async getOrThrow(slug: string): Promise<StoredPlugin> {
    return found(slug, await this.get(slug));
  }

  private async standing(slug: string): Promise<StoredPlugin | null> {
    const folder = await this.readFolder(this.pathOf(slug));
    return folder === null
      ? null
      : this.storedOf(slug, folder, await this.approvedOf(slug));
  }

  private async standingOrThrow(slug: string): Promise<StoredPlugin> {
    return found(slug, await this.standing(slug));
  }

  /** Make the plugin's folder hold exactly `files`. */
  write(
    slug: string,
    files: PluginFiles,
    { baseHash, approve, sample, tools }: PluginWriteOptions,
  ): Promise<StoredPlugin> {
    return this.serialized(slug, async () => {
      const before = await this.standing(slug);
      assertBase(slug, before, baseHash);
      const read = this.read({
        files,
        hash: pluginFilesHash(files),
        error: null,
      });
      if (!read.ok) {
        throw new BadRequestException('PLUGIN_INVALID', read.error);
      }
      await this.replace(slug, files, before);
      if (approve) {
        await this.recordApproved(slug, files, { sample, tools });
      }
      this.events?.publish({ slug });
      return this.standingOrThrow(slug);
    });
  }

  /** Approve the version the caller saw; refused `PLUGIN_CHANGED` once the folder moved on. */
  approve(
    slug: string,
    hash: string,
    tools?: PluginToolsSnapshot,
  ): Promise<StoredPlugin> {
    return this.serialized(slug, async () => {
      const stored = await this.standingOrThrow(slug);
      assertBase(slug, stored, hash);
      if (stored.error !== null) {
        throw new BadRequestException('PLUGIN_INVALID', stored.error);
      }
      await this.recordApproved(slug, stored.files, { tools });
      this.events?.publish({ slug });
      return this.standingOrThrow(slug);
    });
  }

  /**
   * Rewrite `plugin.yaml` alone. `keepsApproval` is for a change Geniro itself
   * makes on the user's press: an approved plugin stays approved. The user's own
   * edit of the text never approves. A plugin whose files read may not be left
   * with files that do not; one already broken may be repaired step by step.
   */
  writeManifest(
    slug: string,
    baseHash: string,
    change: (text: string) => string,
    { keepsApproval }: { keepsApproval: boolean },
  ): Promise<StoredPlugin> {
    return this.serialized(slug, async () => {
      const stored = await this.standingOrThrow(slug);
      assertBase(slug, stored, baseHash);
      if ((await lstat(this.pathOf(slug))).isSymbolicLink()) {
        throw new BadRequestException('PLUGIN_INVALID', stored.error!);
      }
      const text = change(stored.text);
      const files = withManifest(stored.files, text);
      const manifest = readPluginText(text);
      const read = manifest.ok
        ? this.read({ files, hash: pluginFilesHash(files), error: null })
        : manifest;
      if (!read.ok && (!manifest.ok || stored.state !== 'invalid')) {
        throw new BadRequestException('PLUGIN_INVALID', read.error);
      }
      await this.backUp(slug, stored.files);
      await atomicWrite(join(this.pathOf(slug), PLUGIN_MANIFEST), text);
      if (keepsApproval && stored.state === 'approved') {
        await this.recordApproved(slug, files, {});
      }
      this.events?.publish({ slug });
      return this.standingOrThrow(slug);
    });
  }

  /** Remove a plugin and its approved copy after backing it up; false when there was none. */
  delete(slug: string): Promise<boolean> {
    return this.serialized(slug, async () => {
      const path = this.pathOf(slug);
      const folder = await this.readFolder(path);
      await removePluginFolder(this.approvedDir(slug));
      if (folder === null) {
        return false;
      }
      if (folder.error === null) {
        await this.backUp(slug, folder.files);
        await rm(path, { recursive: true, force: true });
      } else {
        await this.setAside(slug);
      }
      this.events?.publish({ slug });
      return true;
    });
  }

  /**
   * Whether the approved plugin's folder is gone, or another one took its place
   * while nobody looked; its approved copy goes with it, since a new folder of
   * its name is another plugin.
   */
  dropRemoved(slug: string): Promise<boolean> {
    return this.serialized(slug, async () => {
      const gone = await lstat(this.pathOf(slug)).then(
        () => false,
        (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT',
      );
      // An unmounted or unreadable plugins folder says nothing about one plugin.
      const removed = gone
        ? await readdir(this.dir).then(
            () => true,
            () => false,
          )
        : await this.isAnother(slug);
      if (removed) {
        await removePluginFolder(this.approvedDir(slug));
      }
      return removed;
    });
  }

  /** Whether the folder was made after the last approval and holds something else: Geniro and an editor change files in place. */
  private async isAnother(slug: string): Promise<boolean> {
    const [folder, approved] = await Promise.all([
      stat(this.pathOf(slug)).catch(() => null),
      stat(join(this.approvedDir(slug), CURRENT_FILE)).catch(() => null),
    ]);
    if (
      folder === null ||
      approved === null ||
      folder.birthtimeMs <= approved.mtimeMs
    ) {
      return false;
    }
    const stored = await this.standing(slug).catch(() => null);
    return stored !== null && stored.state !== 'approved';
  }

  /** Keep an approved version's files on disk while a command started from them runs. */
  hold(slug: string, hash: string): () => void {
    const key = join(slug, hash);
    this.held.set(key, (this.held.get(key) ?? 0) + 1);
    return () => {
      const left = (this.held.get(key) ?? 1) - 1;
      if (left > 0) {
        this.held.set(key, left);
        return;
      }
      this.held.delete(key);
      void this.serialized(slug, () => this.sweepApproved(slug)).catch(
        () => undefined,
      );
    };
  }

  /** The data an agent gave the approved version for its previews, or undefined. */
  async sampleOf(slug: string, hash: string): Promise<unknown> {
    try {
      return JSON.parse(
        await readFile(this.besidePath(slug, hash, SAMPLE_FILE), 'utf8'),
      ) as unknown;
    } catch {
      return undefined;
    }
  }

  /** The tools of the approved version's agent steps as last looked up, or null. */
  async toolsOf(
    slug: string,
    hash: string,
  ): Promise<PluginToolsSnapshot | null> {
    try {
      return JSON.parse(
        await readFile(this.besidePath(slug, hash, TOOLS_FILE), 'utf8'),
      ) as PluginToolsSnapshot;
    } catch {
      return null;
    }
  }

  /** Keep tools looked up anew for the version that stands approved. */
  keepTools(
    slug: string,
    hash: string,
    tools: PluginToolsSnapshot,
  ): Promise<void> {
    return this.serialized(slug, async () => {
      if ((await this.standing(slug))?.approved?.hash === hash) {
        await atomicWrite(
          this.besidePath(slug, hash, TOOLS_FILE),
          JSON.stringify(tools),
        );
      }
    });
  }

  /** Files checked as a plugin: the manifest, its steps' files, then the page it names. */
  read({ files, hash, error }: PluginFolderReading): PluginRead {
    if (error !== null) {
      return { ok: false, error };
    }
    const read = readPluginText(manifestText(files));
    const stepError = read.ok ? stepFilesError(files, read.plugin) : null;
    if (stepError !== null) {
      return { ok: false, error: stepError };
    }
    if (!read.ok || read.plugin.page === undefined) {
      return read;
    }
    const { page, sites = [] } = read.plugin;
    let problem = this.pageChecks.get(hash);
    if (problem === undefined) {
      const built = buildPluginPage(
        { files, page, sites },
        { open: false, acts: false },
      );
      problem = built.ok ? null : built.error;
      this.pageChecks.set(hash, problem);
      if (this.pageChecks.size > PAGE_CHECKS_KEPT) {
        this.pageChecks.delete(this.pageChecks.keys().next().value!);
      }
    }
    return problem === null ? read : { ok: false, error: problem };
  }

  private storedOf(
    slug: string,
    folder: PluginFolderReading,
    approved: ApprovedPlugin | null,
  ): StoredPlugin {
    const read = this.read(folder);
    const text = manifestText(folder.files);
    const manifest = read.ok ? read : readPluginText(text);
    return {
      slug,
      text,
      hash: folder.hash,
      files: folder.files,
      state: !read.ok
        ? 'invalid'
        : approved === null
          ? 'unapproved'
          : approved.hash === folder.hash && approved.error === null
            ? 'approved'
            : 'changed',
      plugin: read.ok ? read.plugin : null,
      manifest: manifest.ok ? manifest.plugin : null,
      error: read.ok ? null : read.error,
      approved,
    };
  }

  private async approvedOf(slug: string): Promise<ApprovedPlugin | null> {
    const base = this.approvedDir(slug);
    const hash = (
      await readFile(join(base, CURRENT_FILE), 'utf8').catch(() => '')
    ).trim();
    if (!HASH_RE.test(hash)) {
      return null;
    }
    const dir = join(base, hash);
    const folder = await this.readFolder(dir);
    if (folder === null) {
      return null;
    }
    const read = this.read(folder);
    const text = manifestText(folder.files);
    const manifest = readPluginText(text);
    return {
      hash,
      contentHash: pluginFilesHash(
        withManifest(folder.files, withoutPluginSettings(text)),
      ),
      dir,
      files: folder.files,
      text,
      plugin: manifest.ok ? manifest.plugin : null,
      error: !read.ok
        ? read.error
        : folder.hash === hash
          ? null
          : 'the approved copy is not whole; review the plugin again',
    };
  }

  private async readFolder(dir: string): Promise<PluginFolderReading | null> {
    try {
      return await readPluginFolder(dir);
    } catch (error) {
      throw new BadRequestException(
        'PLUGIN_UNREADABLE',
        `Cannot read the plugin's folder: ${(error as Error).message}`,
      );
    }
  }

  private async replace(
    slug: string,
    files: PluginFiles,
    before: StoredPlugin | null,
  ): Promise<void> {
    const path = this.pathOf(slug);
    if (before !== null) {
      await (before.error === null
        ? this.backUp(slug, before.files)
        : this.setAside(slug));
    }
    await replacePluginFiles(path, files);
  }

  private async recordApproved(
    slug: string,
    files: PluginFiles,
    { sample, tools }: Pick<PluginWriteOptions, 'sample' | 'tools'>,
  ): Promise<void> {
    const base = this.approvedDir(slug);
    const hash = pluginFilesHash(files);
    const previous = await this.approvedOf(slug);
    const dir = join(base, hash);
    await mkdir(base, { recursive: true });
    if ((await this.readFolder(dir))?.hash !== hash) {
      await writeReadOnlyPluginFolder(dir, files);
    }
    const kept =
      sample ??
      (previous === null
        ? undefined
        : await this.sampleOf(slug, previous.hash));
    if (kept !== undefined) {
      const text = JSON.stringify(kept);
      if (text.length <= PLUGIN_SAMPLE_MAX_CHARS) {
        await atomicWrite(this.besidePath(slug, hash, SAMPLE_FILE), text);
      }
    }
    const looked =
      tools ??
      (previous === null ? null : await this.toolsOf(slug, previous.hash));
    if (looked !== null) {
      await atomicWrite(
        this.besidePath(slug, hash, TOOLS_FILE),
        JSON.stringify(looked),
      );
    }
    await atomicWrite(join(base, CURRENT_FILE), `${hash}\n`);
    await this.sweepApproved(slug);
  }

  /** Drop every approved version but the current one and those a running command still reads. */
  private async sweepApproved(slug: string): Promise<void> {
    const base = this.approvedDir(slug);
    const current = (
      await readFile(join(base, CURRENT_FILE), 'utf8').catch(() => '')
    ).trim();
    for (const name of await readdir(base).catch(() => [] as string[])) {
      const hash = name.split('.')[0] ?? '';
      if (
        name !== CURRENT_FILE &&
        hash !== current &&
        !this.held.has(join(slug, hash))
      ) {
        await removePluginFolder(join(base, name));
      }
    }
  }

  private approvedDir(slug: string): string {
    this.pathOf(slug);
    return join(this.dir, APPROVED_COPY_DIR, slug);
  }

  private besidePath(slug: string, hash: string, kind: string): string {
    return join(this.approvedDir(slug), `${hash}.${kind}.json`);
  }

  /** Copy the folder to `.backups/<slug>.<time>/`. */
  private backUp(slug: string, files: PluginFiles): Promise<void> {
    return this.addBackup(slug, (target) => copyPluginFiles(target, files));
  }

  /**
   * Move a folder that does not read into the backups as it is: its reading may
   * lack what made it no plugin, a file too large or the target of a link, so
   * neither a copy of that reading nor a write through it keeps the user's files.
   */
  private setAside(slug: string): Promise<void> {
    return this.addBackup(slug, async (target) => {
      await rename(this.pathOf(slug), target);
      const now = new Date();
      await lutimes(target, now, now);
    });
  }

  /** `put` makes `.backups/<slug>.<time>`; the newest {@link BACKUPS_KEPT} stay. */
  private async addBackup(
    slug: string,
    put: (target: string) => Promise<void>,
  ): Promise<void> {
    const base = join(this.dir, BACKUP_DIR);
    await mkdir(base, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-');
    const taken = new Set(await readdir(base));
    let name = `${slug}.${stamp}`;
    for (let attempt = 2; taken.has(name); attempt += 1) {
      name = `${slug}.${stamp}-${attempt}`;
    }
    await put(join(base, name));
    const dated = await Promise.all(
      (await readdir(base))
        .filter((name) => name.startsWith(`${slug}.`))
        .map(async (name) => ({
          name,
          at: (await lstat(join(base, name)).catch(() => null))?.mtimeMs ?? 0,
        })),
    );
    dated.sort((a, b) => b.at - a.at || b.name.localeCompare(a.name));
    for (const { name } of dated.slice(BACKUPS_KEPT)) {
      await rm(join(base, name), { recursive: true, force: true });
    }
  }

  private serialized<T>(slug: string, work: () => Promise<T>): Promise<T> {
    const previous = this.saving.get(slug) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(work);
    this.saving.set(slug, next);
    void next
      .finally(() => {
        if (this.saving.get(slug) === next) {
          this.saving.delete(slug);
        }
      })
      .catch(() => undefined);
    return next;
  }
}

function found(slug: string, stored: StoredPlugin | null): StoredPlugin {
  if (stored === null) {
    throw new NotFoundException('PLUGIN_NOT_FOUND', `No plugin ${slug}`);
  }
  return stored;
}

function unreadable(slug: string, error: unknown): StoredPlugin {
  return {
    slug,
    text: '',
    hash: '',
    files: new Map(),
    state: 'invalid',
    plugin: null,
    manifest: null,
    error: (error as Error).message,
    approved: null,
  };
}

function assertBase(
  slug: string,
  stored: StoredPlugin | null,
  baseHash: string | null,
): void {
  const current = stored?.hash ?? null;
  if (current !== baseHash) {
    throw new ConflictException(
      'PLUGIN_CHANGED',
      current === null
        ? `Plugin ${slug} was removed since this copy was read`
        : baseHash === null
          ? `A plugin named ${slug} already exists`
          : `Plugin ${slug} changed since this copy was read — reload it`,
    );
  }
}
