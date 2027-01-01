import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { Logger } from '@nestjs/common';

import { environment } from '../../../environments';
import { isWordedProblem } from '../utils/connection-problem';

/** `<userData>/` file the gateway keeps each registry server's last lists in. */
export const MCP_SERVER_LISTS_FILE_NAME = 'mcp-server-lists.json';

/** A list a CLI asks a server for while it starts, or the extensions the server declares. */
export type McpListKind =
  'tools' | 'prompts' | 'resources' | 'resourceTemplates' | 'extensions';

/** How the last connection under a server file went: no key, and only a worded reason. */
export interface McpKnownOutcome {
  ok: boolean;
  unauthorized: boolean;
  at: string;
  /** Why it failed, kept only when it is one of the worded reasons ({@link isWordedProblem}). */
  reason?: string;
}

interface Entry {
  /** The server file's hash the lists were given under. */
  definition: string;
  lists: Partial<Record<McpListKind, unknown>>;
  outcome?: McpKnownOutcome;
}

const FILE_VERSION = 1;

/** Each kind's shape: tools is the list itself, every other kind the result holding it. */
const SHAPES: Readonly<Record<McpListKind, (value: unknown) => boolean>> = {
  tools: (value) => Array.isArray(value) && value.every(isNamed),
  prompts: (value) => holdsArray(value, 'prompts'),
  resources: (value) => holdsArray(value, 'resources'),
  resourceTemplates: (value) => holdsArray(value, 'resourceTemplates'),
  extensions: (value) =>
    Array.isArray(value) && value.every((id) => typeof id === 'string'),
};

/**
 * The tools, prompts, resources and extension ids each registry server gave last, and
 * whether it was last reached, kept across launches so a CLI starting while
 * the server is slow still gets them and its row reads what it knew. Only what
 * the server offered, its file's hash and that outcome with a worded reason;
 * never a key, a header, a token or the text an error carried. An entry goes
 * with its server, or when its file changes.
 */
export class McpServerListsStore {
  private readonly logger = new Logger(McpServerListsStore.name);
  private entries: Map<string, Entry> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private queued = false;

  constructor(
    private readonly file: string = join(
      environment.userDataDir,
      MCP_SERVER_LISTS_FILE_NAME,
    ),
  ) {}

  /** What the server listed last under this file, or null. */
  known(id: string, definition: string, kind: McpListKind): unknown {
    const entry = this.load().get(id);
    if (entry === undefined) {
      return null;
    }
    if (entry.definition !== definition) {
      this.forget(id);
      return null;
    }
    return entry.lists[kind] ?? null;
  }

  /** Whether the server ever answered under this file, so its settings are not what fails. */
  answered(id: string, definition: string): boolean {
    const entry = this.load().get(id);
    return entry?.definition === definition && entry.lists.tools !== undefined;
  }

  /** How the last connection under this file went, or null. */
  knownOutcome(id: string, definition: string): McpKnownOutcome | null {
    const entry = this.load().get(id);
    return entry?.definition === definition ? (entry.outcome ?? null) : null;
  }

  rememberOutcome(
    id: string,
    definition: string,
    outcome: McpKnownOutcome,
  ): void {
    const entries = this.load();
    const entry = entries.get(id);
    const kept: McpKnownOutcome = {
      ok: outcome.ok,
      unauthorized: outcome.unauthorized,
      at: outcome.at,
      ...(outcome.reason !== undefined && isWordedProblem(outcome.reason)
        ? { reason: outcome.reason }
        : {}),
    };
    entries.set(id, {
      definition,
      lists: entry?.definition === definition ? entry.lists : {},
      outcome: kept,
    });
    this.save();
  }

  remember(
    id: string,
    definition: string,
    kind: McpListKind,
    value: unknown,
  ): void {
    const kept = withoutCursor(value);
    const entries = this.load();
    const entry = entries.get(id);
    const lists = entry?.definition === definition ? entry.lists : {};
    if (
      entry?.definition === definition &&
      JSON.stringify(lists[kind]) === JSON.stringify(kept)
    ) {
      return;
    }
    entries.set(id, {
      definition,
      lists: { ...lists, [kind]: kept },
      ...(entry?.definition === definition && entry.outcome !== undefined
        ? { outcome: entry.outcome }
        : {}),
    });
    this.save();
  }

  forget(id: string): void {
    if (this.load().delete(id)) {
      this.save();
    }
  }

  /** Settles once every change so far is on disk. */
  flushed(): Promise<void> {
    return this.writing;
  }

  private load(): Map<string, Entry> {
    if (this.entries !== null) {
      return this.entries;
    }
    this.entries = new Map();
    let text: string;
    try {
      text = readFileSync(this.file, 'utf8');
    } catch {
      return this.entries;
    }
    try {
      const parsed: unknown = JSON.parse(text);
      if (!isRecord(parsed) || parsed.version !== FILE_VERSION) {
        return this.entries;
      }
      for (const [id, raw] of Object.entries(
        isRecord(parsed.servers) ? parsed.servers : {},
      )) {
        const entry = entryOf(raw);
        if (entry !== null) {
          this.entries.set(id, entry);
        }
      }
    } catch (error) {
      this.logger.warn(
        `Starting with no known MCP server lists: ${this.file} does not parse (${error instanceof Error ? error.message : String(error)})`,
      );
    }
    return this.entries;
  }

  private save(): void {
    if (this.queued) {
      return;
    }
    this.queued = true;
    this.writing = this.writing
      .then(async () => {
        this.queued = false;
        const text = JSON.stringify({
          version: FILE_VERSION,
          servers: Object.fromEntries(this.load()),
        });
        const temporary = `${this.file}.${process.pid}.tmp`;
        await mkdir(dirname(this.file), { recursive: true });
        await writeFile(temporary, text, { mode: 0o600 });
        await rename(temporary, this.file);
      })
      .catch((error: unknown) => {
        this.logger.warn(
          `Could not keep the MCP server lists in ${this.file}: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
  }
}

function entryOf(raw: unknown): Entry | null {
  if (
    !isRecord(raw) ||
    typeof raw.definition !== 'string' ||
    !isRecord(raw.lists)
  ) {
    return null;
  }
  const lists: Entry['lists'] = {};
  for (const kind of Object.keys(SHAPES) as McpListKind[]) {
    const value = raw.lists[kind];
    if (value !== undefined && SHAPES[kind](value)) {
      lists[kind] = withoutCursor(value);
    }
  }
  const outcome = outcomeOf(raw.outcome);
  return {
    definition: raw.definition,
    lists,
    ...(outcome === null ? {} : { outcome }),
  };
}

function outcomeOf(raw: unknown): McpKnownOutcome | null {
  if (
    !isRecord(raw) ||
    typeof raw.ok !== 'boolean' ||
    typeof raw.unauthorized !== 'boolean' ||
    typeof raw.at !== 'string'
  ) {
    return null;
  }
  const reason =
    typeof raw.reason === 'string' && isWordedProblem(raw.reason)
      ? raw.reason
      : undefined;
  return {
    ok: raw.ok,
    unauthorized: raw.unauthorized,
    at: raw.at,
    ...(reason === undefined ? {} : { reason }),
  };
}

/** A next-page cursor belongs to the call that asked for it, so it is never kept. */
function withoutCursor(value: unknown): unknown {
  if (!isRecord(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => key !== 'nextCursor'),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNamed(value: unknown): boolean {
  return isRecord(value) && typeof value.name === 'string';
}

function holdsArray(value: unknown, key: string): boolean {
  return isRecord(value) && Array.isArray(value[key]);
}
