import { homedir } from 'node:os';
import { join } from 'node:path';

import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  Optional,
} from '@nestjs/common';
import { z } from 'zod';

import { environment } from '../../../environments';
import {
  OwnFiles,
  type OwnPlugins,
  type OwnRoot,
  type OwnSettings,
  settingValueSchema,
} from '../../agents/adapters/own-files';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import {
  counted,
  inLots,
  type SyncAnswer,
  type SyncedMachine,
  SyncedPart,
} from '../../machines/adapters/synced-part';
import { markOf } from '../../machines/utils/given-rows';
import { looksLikeCredential } from '../../mcp-registry/utils/secret-like';
import {
  fileThere,
  isThroughLink,
  layFile,
  type Laying,
  recover,
  releaseFile,
  spotOf,
} from '../utils/laid-files';
import { laySettings, newLaidSettings } from '../utils/laid-settings';
import { type LaidPlugins, type Ledger, OwnLedger } from '../utils/own-ledger';
import {
  collectOwn,
  fileMark,
  type LeftWhy,
  type OwnFile,
} from '../utils/own-tree';

const FOLDER = 'cli-files';
/** A plugin that failed is asked for again after this, or once the list changes. */
const RETRY_AFTER_MS = 60 * 60_000;
const INSTALLING_LOOK_MS = 15_000;
/** Names shown in one sentence before the rest are only counted. */
const NAMED = 3;
const NOUN_ORDER = [
  'instruction file',
  'rule',
  'skill',
  'agent',
  'command',
  'prompt',
  'output style',
  'setting',
  'plugin',
];
const LEFT_WORDS: Record<LeftWhy, string> = {
  secret: 'May hold secrets, so not sent',
  tool: 'Kept by tools, so not sent',
  big: 'Over 1 MB, so not sent',
  cap: 'Over 2,000 files or 20 MB in all, so not sent',
  link: 'Links that lead outside your home folder, so not sent',
  unreadable: 'Could not be read here, so not sent',
};

const settingsSchema = z.object({
  id: z.string().max(60),
  mark: z.string().max(100),
  values: z.record(z.string().max(200), settingValueSchema),
  lists: z.record(
    z.string().max(200),
    z.array(z.string().max(2_000)).max(2_000),
  ),
});

const pluginsSchema = z.object({
  id: z.string().max(60),
  mark: z.string().max(100),
  marketplaces: z
    .array(
      z.object({ name: z.string().max(200), source: z.string().max(2_000) }),
    )
    .max(200),
  plugins: z.array(z.string().max(300)).max(500),
});

const thereSchema = z.object({
  files: z.array(
    z.object({
      path: z.string(),
      mine: z.string().nullable().describe('The mark this Mac gave it with'),
      theirs: z
        .string()
        .nullable()
        .describe('The mark another Mac gave it with, when this one did not'),
      changed: z
        .boolean()
        .describe('What stands there is not what this Mac gave any more'),
    }),
  ),
  refused: z.array(
    z.object({ path: z.string(), mark: z.string(), why: z.string() }),
  ),
  settings: z.array(
    z.object({
      id: z.string(),
      mark: z.string().nullable(),
      held: z.array(z.string()),
    }),
  ),
  plugins: z.array(
    z.object({
      id: z.string(),
      mark: z.string().nullable(),
      installed: z.array(z.string()),
      installing: z.array(z.string()),
      failed: z.array(z.object({ plugin: z.string(), why: z.string() })),
    }),
  ),
});
type There = z.infer<typeof thereSchema>;

const givenSchema = z.object({
  gone: z.array(z.string().max(1_000)),
  files: z.array(
    z.object({
      path: z.string().max(1_000),
      data: z.base64().max(1_400_000),
      exec: z.boolean(),
    }),
  ),
  settings: z.array(settingsSchema),
  plugins: z.array(pluginsSchema),
});
type Given = z.infer<typeof givenSchema>;

/**
 * The user's own rules, skills, plugins and safe settings of their CLIs, from
 * this Mac to the machines its chats run on, and never back. What travels and
 * where it lies is each CLI's own fact; this knows the order and the ledger.
 */
@Injectable()
export class CliFilesPart
  extends SyncedPart<There, Given>
  implements OnApplicationBootstrap
{
  readonly id = 'cli-files';
  readonly title = 'Rules, skills and plugins';
  readonly thereSchema = thereSchema;
  readonly givenSchema = givenSchema;

  private readonly logger = new Logger(CliFilesPart.name);
  private readonly ledger: OwnLedger;
  private readonly home: string;
  /** Whatever reads and writes the ledger, one after another. */
  private turns: Promise<unknown> = Promise.resolve();
  /** The plugin commands, one at a time, behind every request. */
  private installs: Promise<void> = Promise.resolve();

  constructor(
    private readonly adapters: AgentAdapterRegistry,
    /** Test seams only — nothing in the app passes them. */
    @Optional() folder?: string,
    @Optional() home?: string,
  ) {
    super();
    this.ledger = new OwnLedger(
      folder ?? join(environment.userDataDir, FOLDER),
    );
    this.home = home ?? homedir();
  }

  /** What a stop cut off goes on, though no Mac may ask any more. */
  onApplicationBootstrap(): void {
    void this.reconcileAll();
  }

  read(home: string): Promise<There> {
    const read = this.inTurn(async () => {
      const { doc } = await this.open();
      const roots = this.roots();
      const files: There['files'] = [];
      for (const [path, record] of Object.entries(doc.files)) {
        if (record.laid === null) {
          continue;
        }
        const mine = record.givers.includes(home) ? record.laid : null;
        const spot = spotOf(roots, path);
        const now =
          mine === null || spot === null || (await isThroughLink(spot))
            ? null
            : await fileThere(spot).catch(() => null);
        files.push({
          path,
          mine,
          theirs: mine === null ? record.laid : null,
          changed: mine !== null && now?.mark !== mine,
        });
      }
      return {
        files,
        refused: Object.entries(doc.refused[home] ?? {}).map(([path, no]) => ({
          path,
          ...no,
        })),
        settings: this.settings().map(({ id }) => ({
          id,
          mark: doc.settings[id]?.marks[home] ?? null,
          held: doc.settings[id]?.held[home] ?? [],
        })),
        plugins: await Promise.all(
          this.plugins().map((own) => this.pluginsThere(doc, own, home)),
        ),
      };
    });
    return read.finally(() => void this.reconcileAll());
  }

  async take(home: string, given: Given): Promise<void> {
    await this.inTurn(async () => {
      const laying = await this.open();
      const { doc } = laying;
      const roots = this.roots();
      for (const path of given.gone) {
        await this.quietly(() => releaseFile(laying, roots, path, home));
        delete doc.refused[home]?.[path];
      }
      for (const { path, data, exec } of given.files) {
        const bytes = Buffer.from(data, 'base64');
        try {
          const spot = spotOf(roots, path);
          if (spot === null) {
            throw new Error('not a place this server takes');
          }
          await layFile(laying, spot, home, bytes, exec);
          delete doc.refused[home]?.[path];
        } catch (error) {
          (doc.refused[home] ??= {})[path] = {
            mark: fileMark(bytes, exec),
            why: wordsOf(error),
          };
        }
      }
      await this.ledger.save(doc);
      for (const wanted of given.settings) {
        await this.takeSettings(doc, home, wanted);
      }
      for (const { id, mark, marketplaces, plugins } of given.plugins) {
        const own = this.plugins().find((known) => known.id === id);
        if (own !== undefined) {
          (doc.plugins[id] ??= noPlugins()).wanted[home] = {
            mark,
            marketplaces: marketplaces.filter((one) => own.allows(one)),
            plugins: plugins.filter((plugin) => own.allowsPlugin(plugin)),
          };
        }
      }
      await this.ledger.save(doc);
    });
    void this.reconcileAll();
  }

  override async erase(home: string): Promise<string[]> {
    const left: string[] = [];
    await this.inTurn(async () => {
      const laying = await this.open();
      const { doc } = laying;
      const roots = this.roots();
      for (const path of Object.keys(doc.files)) {
        const isDone = await this.quietly(() =>
          releaseFile(laying, roots, path, home),
        );
        if (!isDone) {
          left.push(spotOf(roots, path)?.full ?? path);
        }
      }
      delete doc.refused[home];
      for (const { id, file } of this.settings()) {
        const laid = doc.settings[id];
        if (laid !== undefined) {
          await this.takeSettings(doc, home, {
            id,
            mark: '',
            values: {},
            lists: {},
          });
          if ((laid.held[home] ?? []).length > 0) {
            left.push(file);
          }
          delete laid.marks[home];
          delete laid.held[home];
        }
      }
      for (const laid of Object.values(doc.plugins)) {
        delete laid.wanted[home];
      }
      await this.ledger.save(doc);
    });
    // A plugin may take minutes to go, and the Mac waits for the answer.
    void this.reconcileAll();
    return left.length === 0 ? [] : [named(left)];
  }

  async answer(
    there: There,
    _machine: SyncedMachine,
  ): Promise<SyncAnswer<Given>> {
    const tree = await collectOwn(this.roots(), this.home);
    const said = new Map(there.files.map((file) => [file.path, file]));
    const refused = new Map(there.refused.map((no) => [no.path, no]));
    const files: Given['files'] = [];
    const standing: OwnFile[] = [];
    const changed: string[] = [];
    const taken: string[] = [];
    const notWritten = new Map<string, string[]>();
    for (const file of tree.files) {
      const at = said.get(file.key);
      const no = refused.get(file.key);
      if (no?.mark === file.mark) {
        notWritten.set(no.why, [...(notWritten.get(no.why) ?? []), file.shown]);
      } else if (typeof at?.theirs === 'string' && at.theirs !== file.mark) {
        taken.push(file.shown);
      } else {
        standing.push(file);
        if (at?.mine !== file.mark) {
          files.push({
            path: file.key,
            data: file.data.toString('base64'),
            exec: file.exec,
          });
        } else if (at.changed) {
          changed.push(file.shown);
        }
      }
    }
    const here = new Set(tree.files.map(({ key }) => key));
    const gone = there.files
      .filter(
        ({ path, mine }) =>
          mine !== null && !here.has(path) && !tree.holds(path),
      )
      .map(({ path }) => path);

    const stayed = [
      ...[...tree.left].map(
        ([why, names]) => `${LEFT_WORDS[why]}: ${named(names)}.`,
      ),
      ...(changed.length === 0
        ? []
        : [
            `Changed on the server, so kept that way there until you change yours: ${named(changed)}.`,
          ]),
      ...(taken.length === 0
        ? []
        : [
            `Another Mac of yours gave the server a different one first: ${named(taken)}.`,
          ]),
      ...[...notWritten].map(
        ([why, names]) =>
          `Not written on the server (${why}): ${named(names)}.`,
      ),
    ];
    const settings = await this.settingsAnswer(there, stayed);
    const plugins = await this.pluginsAnswer(there, stayed);

    const gives = inLots(files)
      .map((lot, at) => ({
        files: lot,
        gone: at === 0 ? gone : [],
        settings: at === 0 ? settings.gives : [],
        plugins: at === 0 ? plugins.gives : [],
      }))
      .filter((given) => Object.values(given).some((list) => list.length > 0));
    return {
      gives,
      holds: heldWords(standing, settings.count, plugins.count),
      stayed,
      again:
        plugins.coming || plugins.gives.length > 0
          ? Date.now() + INSTALLING_LOOK_MS
          : null,
    };
  }

  /** Nothing is watched: the engine looks before a chat starts there, and every ten minutes. */
  onChanged(): () => void {
    return () => undefined;
  }

  private async settingsAnswer(
    there: There,
    stayed: string[],
  ): Promise<{ gives: Given['settings']; count: number }> {
    const gives: Given['settings'] = [];
    let count = 0;
    for (const own of this.settings()) {
      const at = there.settings.find(({ id }) => id === own.id);
      let mine;
      try {
        mine = await own.read();
      } catch (error) {
        stayed.push(`${own.file} stayed on this Mac: ${wordsOf(error)}`);
        continue;
      }
      stayed.push(...mine.stayed);
      let withKeys = 0;
      for (const [key, items] of Object.entries(mine.lists)) {
        mine.lists[key] = items.filter((item) => !carriesKey(item));
        withKeys += items.length - mine.lists[key].length;
      }
      if (withKeys > 0) {
        stayed.push(
          `${counted(withKeys, 'rule')} in ${own.file} ${withKeys === 1 ? 'holds' : 'hold'} a key, so not sent.`,
        );
      }
      const size =
        Object.keys(mine.values).length +
        Object.values(mine.lists).reduce((sum, list) => sum + list.length, 0);
      count += Math.max(size - (at?.held.length ?? 0), 0);
      const mark = markOf([mine.values, mine.lists]);
      if (at && at.mark !== mark && (at.mark !== null || size > 0)) {
        gives.push({
          id: own.id,
          mark,
          values: mine.values,
          lists: mine.lists,
        });
      }
      if (at && at.held.length > 0) {
        stayed.push(
          `Left as they are on the server, in ${own.file}: ${named(at.held)}.`,
        );
      }
    }
    return { gives, count };
  }

  private async pluginsAnswer(
    there: There,
    stayed: string[],
  ): Promise<{ gives: Given['plugins']; count: number; coming: boolean }> {
    const gives: Given['plugins'] = [];
    let count = 0;
    let installing = false;
    for (const own of this.plugins()) {
      const at = there.plugins.find(({ id }) => id === own.id);
      let mine;
      try {
        mine = await own.read();
      } catch (error) {
        stayed.push(`The plugins stayed on this Mac: ${wordsOf(error)}`);
        continue;
      }
      stayed.push(...mine.stayed);
      const mark = markOf([mine.marketplaces, mine.plugins]);
      if (at === undefined) {
        continue;
      }
      if (at.mark !== mark && (at.mark !== null || mine.plugins.length > 0)) {
        gives.push({
          id: own.id,
          mark,
          marketplaces: mine.marketplaces,
          plugins: mine.plugins,
        });
      }
      const wanted = new Set(mine.plugins);
      count += at.installed.filter((plugin) => wanted.has(plugin)).length;
      const coming = at.installing.filter((plugin) =>
        wanted.has(plugin),
      ).length;
      if (coming > 0) {
        installing = true;
        stayed.push(
          `${counted(coming, 'plugin')} still being installed on the server.`,
        );
      }
      for (const { plugin, why } of at.failed) {
        if (wanted.has(plugin)) {
          stayed.push(
            `The plugin ${plugin} was not installed on the server: ${why}`,
          );
        }
      }
    }
    return { gives, count, coming: installing };
  }

  private async takeSettings(
    doc: Ledger,
    home: string,
    wanted: Given['settings'][number],
  ): Promise<void> {
    const own = this.settings().find(({ id }) => id === wanted.id);
    if (own === undefined) {
      return;
    }
    const laid = (doc.settings[own.id] ??= newLaidSettings());
    try {
      await laySettings(laid, own, home, wanted, () => this.ledger.save(doc));
    } catch (error) {
      delete laid.marks[home];
      laid.held[home] = [`could not be changed: ${wordsOf(error)}`];
    }
  }

  private async pluginsThere(
    doc: Ledger,
    own: OwnPlugins,
    home: string,
  ): Promise<There['plugins'][number]> {
    const laid = doc.plugins[own.id];
    const wanted = laid?.wanted[home];
    const here =
      wanted === undefined
        ? []
        : (await own.installed().catch(() => ({ plugins: [] }))).plugins;
    const missing = (wanted?.plugins ?? []).filter(
      (plugin) => !here.includes(plugin),
    );
    return {
      id: own.id,
      mark: wanted?.mark ?? null,
      installed: (wanted?.plugins ?? []).filter((plugin) =>
        here.includes(plugin),
      ),
      installing: missing.filter(
        (plugin) =>
          laid!.failed[plugin] === undefined && !laid!.ours.includes(plugin),
      ),
      failed: missing.flatMap((plugin) => {
        const why = laid!.failed[plugin]?.why;
        return why === undefined ? [] : [{ plugin, why }];
      }),
    };
  }

  /** Ends once the plugin commands known of now are through. */
  reconcileAll(): Promise<void> {
    for (const own of this.plugins()) {
      this.installs = this.installs
        .then(() => this.reconcile(own))
        .catch((error: unknown) =>
          this.logger.warn(`plugins are not in step: ${wordsOf(error)}`),
        );
    }
    return this.installs;
  }

  /**
   * Installs what some Mac wants and takes out what Geniro installed and none
   * does. One the server had is never touched, and one taken out there stays
   * out while the Macs' lists stand.
   */
  private async reconcile(own: OwnPlugins): Promise<void> {
    await this.claimTried(own);
    const laid = (await this.inTurn(() => this.ledger.read())).plugins[own.id];
    if (laid === undefined) {
      return;
    }
    const lists = Object.values(laid.wanted);
    const plugins = [
      ...new Set(lists.flatMap((list) => list.plugins)),
    ].toSorted();
    const markets = new Map(
      lists.flatMap((list) => list.marketplaces).map((one) => [one.name, one]),
    );
    const list = markOf(plugins);

    for (const plugin of laid.ours.filter((one) => !plugins.includes(one))) {
      await this.quietly(async () => {
        if ((await own.installed()).plugins.includes(plugin)) {
          await own.uninstall(plugin);
        }
        await this.amend(own.id, (now) => {
          now.ours = now.ours.filter((one) => one !== plugin);
        });
      });
    }
    for (const market of laid.markets.filter((one) => !markets.has(one))) {
      await this.quietly(async () => {
        const here = await own.installed();
        if (
          here.marketplaces.includes(market) &&
          !here.plugins.some((plugin) => plugin.endsWith(`@${market}`))
        ) {
          await own.removeMarketplace(market);
        }
        await this.amend(own.id, (now) => {
          now.markets = now.markets.filter((one) => one !== market);
        });
      });
    }
    for (const plugin of plugins) {
      const here = await own.installed();
      const failed = laid.failed[plugin];
      if (
        here.plugins.includes(plugin) ||
        laid.ours.includes(plugin) ||
        (failed?.list === list && Date.now() - failed.at < RETRY_AFTER_MS)
      ) {
        continue;
      }
      try {
        const name = plugin.slice(plugin.lastIndexOf('@') + 1);
        if (!here.marketplaces.includes(name)) {
          const market = markets.get(name);
          if (market === undefined) {
            throw new Error('its marketplace is not one this server takes');
          }
          await own.addMarketplace(market);
          await this.amend(own.id, (now) => {
            now.markets.push(name);
          });
        }
        await this.amend(own.id, (now) => {
          now.trying = plugin;
        });
        await own.install(plugin);
        await this.amend(own.id, (now) => {
          now.ours.push(plugin);
          delete now.trying;
          delete now.failed[plugin];
        });
      } catch (error) {
        await this.amend(own.id, (now) => {
          delete now.trying;
          now.failed[plugin] = { at: Date.now(), list, why: wordsOf(error) };
        });
      }
    }
  }

  /** One whose installing a crash cut off is Geniro's once it stands there. */
  private async claimTried(own: OwnPlugins): Promise<void> {
    const { plugins } = await this.inTurn(() => this.ledger.read());
    const tried = plugins[own.id]?.trying;
    if (tried === undefined) {
      return;
    }
    const stands = (await own.installed()).plugins.includes(tried);
    await this.amend(own.id, (now) => {
      delete now.trying;
      if (stands) {
        now.ours.push(tried);
      }
    });
  }

  private amend(
    id: string,
    change: (laid: LaidPlugins) => void,
  ): Promise<void> {
    return this.inTurn(async () => {
      const doc = await this.ledger.read();
      change((doc.plugins[id] ??= noPlugins()));
      await this.ledger.save(doc);
    });
  }

  /** The ledger as it stands, with what a crash cut off settled. */
  private async open(): Promise<Laying> {
    const laying = { ledger: this.ledger, doc: await this.ledger.read() };
    await recover(laying, this.roots());
    return laying;
  }

  private own(): OwnFiles[] {
    return [...this.adapters.all().values()].flatMap((adapter) => {
      const own = adapter.ownFiles();
      return own instanceof OwnFiles ? [own] : [];
    });
  }

  private roots(): OwnRoot[] {
    return this.own().flatMap((own) => own.roots);
  }

  private settings(): OwnSettings[] {
    return this.own().flatMap((own) => own.settings ?? []);
  }

  private plugins(): OwnPlugins[] {
    return this.own().flatMap((own) => own.plugins ?? []);
  }

  /** One file that cannot be taken out does not keep the rest. */
  private async quietly(work: () => Promise<void>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (error) {
      this.logger.warn(wordsOf(error));
      return false;
    }
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const mine = this.turns.then(work, work);
    this.turns = mine.catch(() => undefined);
    return mine;
  }
}

/** A command allowed once is kept as it was run, a token in it included. */
function carriesKey(rule: string): boolean {
  return rule.split(/[\s"'=(),]+/).some(looksLikeCredential);
}

function noPlugins(): LaidPlugins {
  return { wanted: {}, ours: [], markets: [], failed: {} };
}

function named(names: readonly string[]): string {
  const more = names.length - NAMED;
  return `${names.slice(0, NAMED).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}

/** "4 rules, 12 skills, 3 plugins"; a skill is its folder, however many files it holds. */
function heldWords(
  files: readonly OwnFile[],
  settings: number,
  plugins: number,
): string | null {
  const things = new Map<string, Set<string>>();
  for (const { key, entry } of files) {
    const one = entry.byFolder
      ? key.split('/').slice(0, entry.path.split('/').length + 2)
      : key.split('/');
    const known = things.get(entry.noun) ?? new Set<string>();
    things.set(entry.noun, known.add(one.join('/')));
  }
  const counts = new Map([...things].map(([noun, set]) => [noun, set.size]))
    .set('setting', settings)
    .set('plugin', plugins);
  const words = NOUN_ORDER.flatMap((noun) => {
    const count = counts.get(noun) ?? 0;
    return count === 0 ? [] : [counted(count, noun)];
  });
  return words.length === 0 ? null : words.join(', ');
}

function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
