import { lstat } from 'node:fs/promises';

import { z } from 'zod';

/** One file or folder tree of a CLI's own folder that travels to the user's servers. */
export interface OwnEntry {
  /** Below the root, with `/`. */
  readonly path: string;
  readonly kind: 'file' | 'tree';
  /** What the user calls one of them, such as "skill". */
  readonly noun: string;
  /** A tree where each folder at the top is one of them, whatever it holds. */
  readonly byFolder?: boolean;
  /** Names at the top of a tree that the vendor fills by itself. */
  readonly vendor?: readonly string[];
}

export interface OwnRoot {
  /** As it stands on the wire. Two CLIs that name one folder give it one id. */
  readonly id: string;
  readonly dir: string;
  readonly entries: readonly OwnEntry[];
}

export const settingValueSchema = z.union([
  z.string().max(2_000),
  z.number(),
  z.boolean(),
  z.array(z.string().max(500)).max(200),
  z.record(z.string().max(100), z.union([z.string().max(2_000), z.boolean()])),
]);
export type SettingValue = z.infer<typeof settingValueSchema>;

/** Keys of a settings file: a value of its own, or a list whose items are merged. */
export interface SettingsValues {
  values: Record<string, SettingValue>;
  lists: Record<string, string[]>;
}

export interface SettingsChange {
  /** Null takes the key out. */
  set: Record<string, SettingValue | null>;
  add: Record<string, string[]>;
  remove: Record<string, string[]>;
}

/** The safe part of a CLI's settings, the same class on both ends. */
export abstract class OwnSettings {
  abstract readonly id: string;
  /** The file, as the user knows it. */
  abstract readonly file: string;
  /** On the Mac: what a server may take; what is only good here stays, told why. */
  abstract read(): Promise<SettingsValues & { stayed: string[] }>;
  /** On the server: whether a Mac may set this key, and to this value. */
  abstract allows(key: string, value: SettingValue): boolean;
  abstract allowsList(key: string): boolean;
  /** On the server: what stands there, of the keys it takes. */
  abstract current(): Promise<SettingsValues>;
  /** On the server: whether the file is there at all. */
  abstract isThere(): Promise<boolean>;
  /** On the server: takes the file away when there is nothing in it. */
  abstract dropEmpty(): Promise<void>;
  /** Answers the keys it could not write, each with why. */
  abstract write(change: SettingsChange): Promise<Record<string, string>>;
}

/** A link that leads nowhere counts: whoever made it stands there. */
export function isFileThere(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    (error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      throw error;
    },
  );
}

export interface Marketplace {
  name: string;
  /** What the CLI is told to add it by. */
  source: string;
}

export interface PluginList {
  marketplaces: Marketplace[];
  plugins: string[];
}

/** The plugins of a CLI, installed on a server by the CLI's own commands. */
export abstract class OwnPlugins {
  abstract readonly id: string;
  /** On the Mac: the plugins the user has on; what cannot be had elsewhere stays, told why. */
  abstract read(): Promise<PluginList & { stayed: string[] }>;
  /** On the server: whether it may be asked to add or install by these words. */
  abstract allows(marketplace: Marketplace): boolean;
  abstract allowsPlugin(plugin: string): boolean;
  /** On the server: what is there, by any hand. */
  abstract installed(): Promise<{ marketplaces: string[]; plugins: string[] }>;
  abstract addMarketplace(marketplace: Marketplace): Promise<void>;
  abstract install(plugin: string): Promise<void>;
  abstract uninstall(plugin: string): Promise<void>;
  abstract removeMarketplace(name: string): Promise<void>;
}

/**
 * The user's own files of one CLI that their servers get: rules, skills, the
 * safe part of the settings and the plugins. Which of them exist is the CLI's
 * fact; how they travel is `machine-sync`'s.
 */
export abstract class OwnFiles {
  abstract readonly roots: readonly OwnRoot[];
  readonly settings: OwnSettings | null = null;
  readonly plugins: OwnPlugins | null = null;
}
