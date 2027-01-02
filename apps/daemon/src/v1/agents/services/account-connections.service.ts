import { existsSync, linkSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import { BadRequestException } from '@packages/common';
import { z } from 'zod';

import { environment } from '../../../environments';
import { atomicWriteSync } from '../../../utils/atomic-file';
import type { AgentKind } from '../../runs/runs.types';
import type {
  AccountConnectionsOff,
  AgentTurnInput,
} from '../adapters/adapter.types';
import { AgentAdapterRegistry } from './agent-adapter.registry';

/** `<userData>/` file naming the account connections off for every agent. */
export const ACCOUNT_CONNECTIONS_FILE_NAME =
  'mcp-servers/account-connections.json';

const RememberedSchema = z.object({
  configDir: z.string().nullable(),
  at: z.number(),
  names: z.array(z.string()),
});
/** The connections one profile was known to have when a switch was last pressed. */
export type RememberedConnections = z.infer<typeof RememberedSchema>;

const AgentEntrySchema = z.object({
  all: z.boolean(),
  names: z.array(z.string()),
  /** When something was last switched on: what was read before it may lack that. */
  onAt: z.number().optional(),
  remembered: z.array(RememberedSchema).optional(),
});
const FileSchema = z.object({
  version: z.literal(1),
  agents: z.record(z.string(), AgentEntrySchema),
});
type FileContent = z.infer<typeof FileSchema>;

const NOTHING_OFF: AccountConnectionsOff = { all: false, names: [] };

/** By agent app, what is off on the Mac a run was started from; null for a run of this Geniro. */
type HomeConnectionsOff = Readonly<
  Partial<Record<string, AccountConnectionsOff>>
> | null;

/**
 * The connections an agent app's account brings that the user switched off for
 * every agent. Geniro's own record: no process Geniro starts loads them, and
 * nothing in the agent app's own settings changes. While the record cannot be
 * read every one is off, since nothing says which the user left on.
 */
@Injectable()
export class AccountConnections {
  private readonly logger = new Logger(AccountConnections.name);
  private readonly file: string;
  private readonly now: () => number;
  private content: FileContent | null = null;
  private unreadableSaid: string | null = null;
  private homeOf: (runId: string) => HomeConnectionsOff = () => null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly adapters: AgentAdapterRegistry,
    options: { file?: string; now?: () => number } = {},
  ) {
    this.file =
      options.file ??
      join(environment.userDataDir, ACCOUNT_CONNECTIONS_FILE_NAME);
    this.now = options.now ?? Date.now;
  }

  /** The record exists and cannot be read, so every account connection is off. */
  unreadable(): boolean {
    return this.load() === null;
  }

  useHomes(homeOf: (runId: string) => HomeConnectionsOff): void {
    this.homeOf = homeOf;
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** For a run another Geniro started here: what is off there and what is off here. What that one did not say is off. */
  offFor(agent: AgentKind, runId: string): AccountConnectionsOff {
    const here = this.off(agent);
    const home = this.homeOf(runId);
    if (home === null) {
      return here;
    }
    const there = home[agent] ?? this.everyOneOff(agent) ?? NOTHING_OFF;
    return {
      all: here.all || there.all,
      names: [...new Set([...here.names, ...there.names])],
    };
  }

  off(agent: AgentKind): AccountConnectionsOff {
    const content = this.load();
    if (content === null) {
      return this.everyOneOff(agent) ?? NOTHING_OFF;
    }
    const entry = content.agents[agent];
    return entry === undefined
      ? NOTHING_OFF
      : { all: entry.all, names: entry.names };
  }

  isOff(agent: AgentKind, name: string, runId?: string): boolean {
    const { all, names } =
      runId === undefined ? this.off(agent) : this.offFor(agent, runId);
    return names.includes(name) || (all && this.isOfAccount(agent, name));
  }

  /** Whether a turn prepared earlier still leaves out everything that is off now. */
  leavesOut(
    agent: AgentKind,
    turn: Pick<AgentTurnInput, 'mcpDisabled' | 'accountConnectionsOff'>,
    runId: string,
  ): boolean {
    const { all, names } = this.offFor(agent, runId);
    return (
      (!all || turn.accountConnectionsOff === true) &&
      names.every((name) => turn.mcpDisabled?.includes(name) === true)
    );
  }

  /** When something of this agent app's account was last switched on, epoch ms; 0 for never. */
  lastSwitchedOn(agent: AgentKind): number {
    return this.load()?.agents[agent]?.onAt ?? 0;
  }

  /** What each profile was known to have when a switch was last pressed. */
  remembered(agent: AgentKind): readonly RememberedConnections[] {
    return this.load()?.agents[agent]?.remembered ?? [];
  }

  /** Whether the agent app takes `name` from the account rather than from a config file. */
  isOfAccount(agent: AgentKind, name: string): boolean {
    const { accountConnections, accountConnectorPrefix } = this.adapters
      .for(agent)
      .getConfig().mcp;
    if (accountConnections === null) {
      return false;
    }
    return accountConnections.single === null
      ? accountConnectorPrefix !== null &&
          name.startsWith(accountConnectorPrefix)
      : name === accountConnections.single.server;
  }

  /** What is off now, by agent app, as another Geniro is told of it. */
  everyOff(): Record<string, { all: boolean; names: string[] }> {
    return Object.fromEntries(
      this.offByAgent().map(({ agent }) => {
        const { all, names } = this.off(agent);
        return [agent, { all, names: [...names] }];
      }),
    );
  }

  /** Every agent app whose account connections can be kept off, with what is off now. */
  offByAgent(): {
    agent: AgentKind;
    account: string;
    connectors: string;
    prefix: string | null;
    single: { name: string; label: string } | null;
    all: boolean;
    names: string[];
    unreadable: boolean;
  }[] {
    const unreadable = this.unreadable();
    return [...this.adapters.all()].flatMap(([agent, adapter]) => {
      const { accountConnections, accountConnectorPrefix } =
        adapter.getConfig().mcp;
      if (accountConnections === null) {
        return [];
      }
      const { account, connectors, single } = accountConnections;
      const { all, names } = this.off(agent);
      return [
        {
          agent,
          account,
          connectors,
          prefix: single === null ? accountConnectorPrefix : null,
          single:
            single === null
              ? null
              : { name: single.server, label: single.label },
          all,
          names: [...names],
          unreadable,
        },
      ];
    });
  }

  /**
   * Switches one connection, or with `name` null every one of the account's.
   * `known` is what each profile has now: what runs without a connection no
   * longer names it, so its row would be gone before it is switched on again.
   */
  set(
    agent: AgentKind,
    name: string | null,
    off: boolean,
    known: readonly Omit<RememberedConnections, 'at'>[] = [],
  ): void {
    const { accountConnections } = this.adapters.for(agent).getConfig().mcp;
    if (
      accountConnections === null ||
      (name === null
        ? accountConnections.single !== null
        : !this.isOfAccount(agent, name))
    ) {
      throw new BadRequestException(
        'ACCOUNT_CONNECTION_UNKNOWN',
        `${name ?? 'every MCP server'} is not an MCP server of the account ${agent} runs on that Geniro can switch`,
      );
    }
    const now = this.now();
    const readable = this.load();
    const agents = readable?.agents ?? this.everythingOff();
    const { all, names } = this.off(agent);
    const onAt = off ? agents[agent]?.onAt : now;
    const content: FileContent = {
      version: 1,
      agents: {
        ...agents,
        [agent]: {
          ...(name === null
            ? { all: off, names: [...names] }
            : {
                all,
                names: off
                  ? [...new Set([...names, name])].sort()
                  : names.filter((entry) => entry !== name),
              }),
          ...(onAt === undefined ? {} : { onAt }),
          remembered: known.map((profile) => ({ ...profile, at: now })),
        },
      },
    };
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      if (readable === null && existsSync(this.file)) {
        linkSync(this.file, `${this.file}.unreadable-${now}`);
      }
      atomicWriteSync(this.file, `${JSON.stringify(content, null, 2)}\n`);
    } catch (err) {
      throw new BadRequestException(
        (err as NodeJS.ErrnoException).code ?? 'ACCOUNT_CONNECTIONS_NOT_SAVED',
        `the file that says which MCP servers are off could not be written: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    this.content = content;
    for (const listener of this.listeners) {
      listener();
    }
  }

  private everyOneOff(agent: AgentKind): AccountConnectionsOff | null {
    const { accountConnections } = this.adapters.for(agent).getConfig().mcp;
    if (accountConnections === null) {
      return null;
    }
    return accountConnections.single === null
      ? { all: true, names: [] }
      : { all: false, names: [accountConnections.single.server] };
  }

  private everythingOff(): FileContent['agents'] {
    return Object.fromEntries(
      [...this.adapters.all()].flatMap(([agent]) => {
        const off = this.everyOneOff(agent);
        return off === null
          ? []
          : [[agent, { all: off.all, names: [...off.names] }]];
      }),
    );
  }

  /** Null while the record exists and cannot be read; asked again each time, since that may pass. */
  private load(): FileContent | null {
    this.content ??= this.read();
    return this.content;
  }

  private read(): FileContent | null {
    try {
      const content = FileSchema.parse(
        JSON.parse(readFileSync(this.file, 'utf8')),
      );
      this.unreadableSaid = null;
      return content;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return { version: 1, agents: {} };
      }
      const said = String(err);
      if (this.unreadableSaid !== said) {
        this.unreadableSaid = said;
        this.logger.warn(
          `${this.file} cannot be read, so every account MCP server stays off: ${said}`,
        );
      }
      return null;
    }
  }
}
