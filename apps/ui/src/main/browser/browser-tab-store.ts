import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import {
  BROWSER_PAGE_WIDTHS,
  BROWSER_TAB_NAME_MAX,
  BROWSER_TAB_NAME_PATTERN,
  PROFILE_COLORS,
} from '../../shared/contracts';
import { isWebUrl } from './web-address';

/** `<userData>/` directory the tabs of each chat live in. */
export const BROWSER_TABS_DIR_NAME = 'browser-tabs';

const SAVED_TITLE_MAX = 300;

const savedTabSchema = z.object({
  id: z.string().min(1).max(128),
  url: z.string().max(8192).refine(isWebUrl),
  title: z.string().max(SAVED_TITLE_MAX),
  name: z
    .string()
    .max(BROWSER_TAB_NAME_MAX)
    .regex(BROWSER_TAB_NAME_PATTERN)
    .nullable(),
  color: z.enum(PROFILE_COLORS).nullable(),
  userNamed: z.boolean(),
  userColored: z.boolean(),
  openedBy: z.string().max(256).nullable(),
  ownCookiesLabel: z.string().max(64).nullable(),
  pageWidth: z
    .union(BROWSER_PAGE_WIDTHS.map((width) => z.literal(width)))
    .nullable(),
});

const savedTabsSchema = z.object({
  activeTabId: z.string().max(128).nullable(),
  tabs: z.array(savedTabSchema).max(200),
});

export type SavedTab = z.infer<typeof savedTabSchema>;
export type SavedTabs = z.infer<typeof savedTabsSchema>;

/** The address as it is kept: whole but for a user name and password in it. */
export function savedAddress(url: string): string | null {
  if (!isWebUrl(url)) {
    return null;
  }
  const address = new URL(url);
  address.username = '';
  address.password = '';
  return address.href;
}

export const savedTitle = (title: string): string =>
  title.slice(0, SAVED_TITLE_MAX);

const RUN_ID = /^[\w-]{1,128}$/;
const FILE = /^([\w-]{1,128})\.json$/;

/**
 * The tabs each chat had open, one file a chat, readable by the user alone: an
 * address can carry a key, so it is kept nowhere else and never logged.
 */
export class BrowserTabStore {
  constructor(private readonly dir: string) {}

  async read(runId: string): Promise<SavedTabs | null> {
    if (!RUN_ID.test(runId)) {
      return null;
    }
    let text: string;
    try {
      text = await readFile(this.pathOf(runId), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
    return savedTabsSchema.parse(JSON.parse(text));
  }

  async write(runId: string, saved: SavedTabs): Promise<void> {
    if (!RUN_ID.test(runId)) {
      return;
    }
    if (saved.tabs.length === 0) {
      await this.forget(runId);
      return;
    }
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const staged = `${this.pathOf(runId)}.tmp`;
    await writeFile(staged, JSON.stringify(saved), { mode: 0o600 });
    await rename(staged, this.pathOf(runId));
  }

  /** The same while the app quits, when nothing waits for a promise. */
  writeNow(runId: string, saved: SavedTabs): void {
    if (!RUN_ID.test(runId) || saved.tabs.length === 0) {
      return;
    }
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const staged = `${this.pathOf(runId)}.now.tmp`;
    writeFileSync(staged, JSON.stringify(saved), { mode: 0o600 });
    renameSync(staged, this.pathOf(runId));
  }

  async forget(runId: string): Promise<void> {
    if (RUN_ID.test(runId)) {
      await rm(this.pathOf(runId), { force: true });
    }
  }

  /** Removes the tabs of chats `keep` no longer vouches for. */
  async sweep(keep: (runId: string) => Promise<boolean>): Promise<void> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return;
      }
      throw error;
    }
    for (const name of names) {
      const runId = FILE.exec(name)?.[1];
      if (runId === undefined || !(await keep(runId))) {
        await rm(join(this.dir, name), { force: true });
      }
    }
  }

  private pathOf(runId: string): string {
    return join(this.dir, `${runId}.json`);
  }
}
