import type { Tool } from '@modelcontextprotocol/client';

import { type QueuedCall, ScriptCapabilityError } from '../script-capability';

/** How many of one script's calls a server is sent at once; the rest wait. */
export const SERVER_CALLS_AT_ONCE = 6;

interface Lane {
  running: number;
  readonly queue: (() => void)[];
  waited: number;
  sentAgain: number;
}

const stoppedInQueue = (): ScriptCapabilityError =>
  new ScriptCapabilityError('the script stopped before this call went out');

function counted(count: number): string {
  return `${count} ${count === 1 ? 'call' : 'calls'}`;
}

/** What one script's calls to the MCP servers share. */
export class ServerCalls {
  private readonly lanes = new Map<string, Lane>();
  private readonly lists = new Map<string, Promise<Tool[] | null>>();
  private readonly signed = new Set<string>();

  async inTurn<T>(
    server: string,
    signal: AbortSignal,
    queued: QueuedCall | undefined,
    work: () => Promise<T>,
  ): Promise<T> {
    if (signal.aborted) {
      throw stoppedInQueue();
    }
    const lane = this.laneOf(server);
    if (lane.running < SERVER_CALLS_AT_ONCE) {
      lane.running += 1;
    } else {
      lane.waited += 1;
      await new Promise<void>((resolve, reject) => {
        const leave = (): void => {
          signal.removeEventListener('abort', stop);
          queued?.(null);
        };
        const turn = (): void => {
          leave();
          resolve();
        };
        const stop = (): void => {
          leave();
          lane.queue.splice(lane.queue.indexOf(turn), 1);
          reject(stoppedInQueue());
        };
        lane.queue.push(turn);
        signal.addEventListener('abort', stop, { once: true });
        queued?.(stop);
      });
    }
    try {
      return await work();
    } finally {
      // The slot passes to the next call as it is, so none slips in between.
      const next = lane.queue.shift();
      if (next === undefined) {
        lane.running -= 1;
      } else {
        next();
      }
    }
  }

  sentAgain(server: string): void {
    this.laneOf(server).sentAgain += 1;
  }

  /** The server's tools as this script last read them, read now when it has not yet; null when they could not be. */
  listed(
    server: string,
    list: () => Promise<Tool[] | null>,
  ): Promise<Tool[] | null> {
    const known = this.lists.get(server);
    if (known !== undefined) {
      return known;
    }
    const listing = list();
    this.lists.set(server, listing);
    return listing;
  }

  /** The server's tools read now, whatever this script read before. */
  async listedNow(
    server: string,
    list: () => Promise<Tool[] | null>,
  ): Promise<Tool[] | null> {
    const tools = await list();
    if (tools !== null) {
      this.lists.set(server, Promise.resolve(tools));
    }
    return tools;
  }

  /** The tools this script last read, without asking the server. */
  async known(server: string): Promise<Tool[] | null> {
    return (await this.lists.get(server)) ?? null;
  }

  /** True the first time it is asked of a tool, so its signature is given once. */
  firstRefusal(server: string, tool: string): boolean {
    const key = JSON.stringify([server, tool]);
    const first = !this.signed.has(key);
    this.signed.add(key);
    return first;
  }

  /** The line of the script's logs that says which calls were held back, if any. */
  logLines(): string[] {
    const parts = (
      of: (lane: Lane) => number,
      said: (calls: string, server: string) => string,
    ): string[] =>
      [...this.lanes]
        .filter(([, lane]) => of(lane) > 0)
        .map(([server, lane]) => said(counted(of(lane)), server));
    const held = [
      ...parts(
        (lane) => lane.waited,
        (calls, server) =>
          `${calls} to ${server} waited for a free place, ${SERVER_CALLS_AT_ONCE} at a time`,
      ),
      ...parts(
        (lane) => lane.sentAgain,
        (calls, server) =>
          `${calls} to ${server} sent again after a rate limit`,
      ),
    ];
    return held.length === 0 ? [] : [`mcp: ${held.join('; ')}`];
  }

  private laneOf(server: string): Lane {
    let lane = this.lanes.get(server);
    if (lane === undefined) {
      lane = { running: 0, queue: [], waited: 0, sentAgain: 0 };
      this.lanes.set(server, lane);
    }
    return lane;
  }
}
