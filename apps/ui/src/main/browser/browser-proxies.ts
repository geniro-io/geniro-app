import type { DialElsewhere, EgressProxy } from './egress-proxy';
import { startEgressProxy } from './egress-proxy';

export interface BrowserProxiesDeps {
  /** The machine the chat works on; null for this Mac. Rejects while nobody can say. */
  machineOf: (runId: string) => Promise<string | null>;
  dial: (machineId: string, port: number) => ReturnType<DialElsewhere>;
}

/**
 * The way out of each chat's browser: one proxy for the chats of this Mac and
 * one for each machine, where `localhost` is the machine's.
 */
export class BrowserProxies {
  private readonly proxies = new Map<string | null, Promise<EgressProxy>>();

  constructor(private readonly deps: BrowserProxiesDeps) {}

  async of(runId: string): Promise<EgressProxy> {
    return this.proxyOf(await this.deps.machineOf(runId));
  }

  async close(): Promise<void> {
    const started = [...this.proxies.values()];
    this.proxies.clear();
    await Promise.allSettled(
      started.map(async (proxy) => (await proxy).close()),
    );
  }

  private proxyOf(machineId: string | null): Promise<EgressProxy> {
    const known = this.proxies.get(machineId);
    if (known !== undefined) {
      return known;
    }
    const started = startEgressProxy(
      machineId === null
        ? {}
        : { elsewhere: (port) => this.deps.dial(machineId, port) },
    );
    this.proxies.set(machineId, started);
    started.catch(() => this.proxies.delete(machineId));
    return started;
  }
}
