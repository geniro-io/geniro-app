import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import { BadRequestException } from '@packages/common';
import { z } from 'zod';

import { environment } from '../../../environments';
import { atomicWriteSync } from '../../../utils/atomic-file';
import type { AgentKind } from '../../runs/runs.types';
import { AgentAdapterRegistry } from './agent-adapter.registry';

/** `<userData>/` file naming the account connections off for every agent. */
export const ACCOUNT_CONNECTIONS_FILE_NAME =
  'mcp-servers/account-connections.json';

/** What is off for every agent on one agent app, whichever account it runs on. */
export interface AccountConnectionsOff {
  /** Every connection of the accounts, one connected later included. */
  all: boolean;
  /** The connections switched off one by one, as the agent app names them. */
  names: readonly string[];
}

const FileSchema = z.object({
  version: z.literal(1),
  agents: z.record(
    z.string(),
    z.object({ all: z.boolean(), names: z.array(z.string()) }),
  ),
});
type FileContent = z.infer<typeof FileSchema>;

const NOTHING_OFF: AccountConnectionsOff = { all: false, names: [] };

/**
 * The connections an agent app's account brings that the user switched off for
 * every agent. Geniro's own record: no turn loads them, and nothing in the
 * agent app's own settings changes.
 */
@Injectable()
export class AccountConnections {
  private readonly logger = new Logger(AccountConnections.name);
  private readonly file: string;
  private content: FileContent | null = null;

  constructor(
    private readonly adapters: AgentAdapterRegistry,
    options: { file?: string } = {},
  ) {
    this.file =
      options.file ??
      join(environment.userDataDir, ACCOUNT_CONNECTIONS_FILE_NAME);
  }

  off(agent: AgentKind): AccountConnectionsOff {
    return this.load().agents[agent] ?? NOTHING_OFF;
  }

  isOff(agent: AgentKind, name: string): boolean {
    const { all, names } = this.off(agent);
    return names.includes(name) || (all && this.isOfAccount(agent, name));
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

  /** Every agent app whose account connections can be kept off, with what is off now. */
  offByAgent(): {
    agent: AgentKind;
    names: string[];
    allPrefix: string | null;
  }[] {
    return [...this.adapters.all()].flatMap(([agent, adapter]) => {
      const { accountConnections, accountConnectorPrefix } =
        adapter.getConfig().mcp;
      if (accountConnections === null) {
        return [];
      }
      const { all, names } = this.off(agent);
      return [
        {
          agent,
          names: [...names],
          allPrefix: all ? accountConnectorPrefix : null,
        },
      ];
    });
  }

  /** Switches one connection, or with `name` null every one of the account's. */
  set(agent: AgentKind, name: string | null, off: boolean): void {
    const { accountConnections } = this.adapters.for(agent).getConfig().mcp;
    if (
      accountConnections === null ||
      (name === null
        ? accountConnections.single !== null
        : !this.isOfAccount(agent, name))
    ) {
      throw new BadRequestException(
        'ACCOUNT_CONNECTION_UNKNOWN',
        `${name ?? 'every connection'} is not a connection of the account ${agent} runs on that Geniro can switch`,
      );
    }
    const { all, names } = this.off(agent);
    const next =
      name === null
        ? { all: off, names: [...names] }
        : {
            all,
            names: off
              ? [...new Set([...names, name])].sort()
              : names.filter((entry) => entry !== name),
          };
    const content: FileContent = {
      version: 1,
      agents: { ...this.load().agents, [agent]: next },
    };
    mkdirSync(dirname(this.file), { recursive: true });
    atomicWriteSync(this.file, `${JSON.stringify(content, null, 2)}\n`);
    this.content = content;
  }

  private load(): FileContent {
    this.content ??= this.read();
    return this.content;
  }

  private read(): FileContent {
    let text: string;
    try {
      text = readFileSync(this.file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(`${this.file} could not be read: ${String(err)}`);
      }
      return { version: 1, agents: {} };
    }
    try {
      return FileSchema.parse(JSON.parse(text));
    } catch (err) {
      this.logger.warn(
        `${this.file} is not readable, so every account connection is on: ${String(err)}`,
      );
      return { version: 1, agents: {} };
    }
  }
}
