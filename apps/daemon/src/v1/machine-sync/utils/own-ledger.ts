import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { atomicWrite } from '../../../utils/atomic-file';
import type {
  Marketplace,
  SettingValue,
} from '../../agents/adapters/own-files';

export interface LaidFile {
  /** The Macs that want it here, the one that laid it first. */
  givers: string[];
  /** The mark of what was laid; null while the first write is on its way. */
  laid: string | null;
  /** The mark being written now. */
  pending?: string;
  /** It stood here already as the Mac has it, so it is never taken out. */
  adopted?: boolean;
  /** The server's own versions put aside, each with the rights it had, the newest last. */
  aside: { name: string; mode: number }[];
}

export interface LaidValue {
  givers: string[];
  laid: SettingValue;
  /** What stood there before; null when the key did not. */
  prior: SettingValue | null;
  written: boolean;
}

export interface LaidItem {
  givers: string[];
  /** It stood in the list already. */
  had: boolean;
  written: boolean;
}

export interface LaidSettings {
  /** There was no such file before Geniro wrote one. */
  made?: boolean;
  values: Record<string, LaidValue>;
  lists: Record<string, Record<string, LaidItem>>;
  /** The mark of what each Mac gave last, once it was dealt with. */
  marks: Record<string, string>;
  /** What each Mac gave and did not get, each with why. */
  held: Record<string, string[]>;
}

export interface LaidPlugins {
  /** What each Mac wants installed. */
  wanted: Record<
    string,
    { mark: string; marketplaces: Marketplace[]; plugins: string[] }
  >;
  /** Installed by Geniro, so taken out by it. */
  ours: string[];
  /** Being installed: found there after a crash, it is Geniro's. */
  trying?: string;
  /** Added by Geniro. */
  markets: string[];
  failed: Record<string, { at: number; list: string; why: string }>;
}

export interface Ledger {
  files: Record<string, LaidFile>;
  /** Folders made for the files, taken out again once empty. */
  folders: string[];
  /** Files each Mac gave that were not written, each with why. */
  refused: Record<string, Record<string, { mark: string; why: string }>>;
  settings: Record<string, LaidSettings>;
  plugins: Record<string, LaidPlugins>;
}

/** What Geniro laid on this machine for its Macs, and what it put aside for that. */
export class OwnLedger {
  constructor(private readonly folder: string) {}

  async read(): Promise<Ledger> {
    let text: string;
    try {
      text = await readFile(this.path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
      return { files: {}, folders: [], refused: {}, settings: {}, plugins: {} };
    }
    return JSON.parse(text) as Ledger;
  }

  async save(ledger: Ledger): Promise<void> {
    await mkdir(this.folder, { recursive: true, mode: 0o700 });
    await atomicWrite(this.path, JSON.stringify(ledger), {
      mode: 0o600,
      fsync: true,
    });
  }

  async putAside(data: Buffer): Promise<string> {
    const name = randomUUID();
    await mkdir(join(this.folder, 'aside'), { recursive: true, mode: 0o700 });
    await atomicWrite(this.asidePath(name), data, {
      mode: 0o600,
      fsync: true,
    });
    return name;
  }

  aside(name: string): Promise<Buffer> {
    return readFile(this.asidePath(name));
  }

  dropAside(name: string): Promise<void> {
    return rm(this.asidePath(name), { force: true });
  }

  private get path(): string {
    return join(this.folder, 'ledger.json');
  }

  private asidePath(name: string): string {
    return join(this.folder, 'aside', name);
  }
}
