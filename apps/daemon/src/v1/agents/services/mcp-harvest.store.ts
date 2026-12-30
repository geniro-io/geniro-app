import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

import { environment } from '../../../environments';
import type { AgentKind } from '../../runs/runs.types';
import type {
  AgentMcpServer,
  AgentMcpServerStatus,
} from '../adapters/adapter.types';
import { isHostMcpServerName } from '../utils/host-question';
import { harvestKey, HarvestStore, parseHarvestKey } from './harvest-store';

/** `<userData>/` file the harvested MCP listings are kept in. */
export const MCP_HARVEST_FILE_NAME = 'mcp-harvest.json';

/**
 * Defensive bound per key. A configured MCP set is a handful of servers; this
 * only exists so a malformed report cannot fill the disk.
 */
const MAX_HARVESTED = 200;

/**
 * How long a harvested reading may be served before the panel goes back to the
 * CLI.
 *
 * Unbounded, this store does not merely cache — it SHADOWS. The harvest is
 * consulted ahead of the live listing, so once any turn has run in a folder,
 * the lapsed-TTL re-dial below it is never reached again for as long as the
 * harvest lives. A server the user adds to `.mcp.json` would then never appear
 * until they ran another turn or pressed Reconnect, and the disk file makes
 * that survive restarts.
 *
 * Ten minutes: comfortably longer than the listing's own TTL, so the harvest
 * still absorbs the burst of panel opens that follows a turn — which is the
 * whole point of having one — while a folder nobody has run in for a while
 * settles back to being read from the CLI.
 */
const HARVEST_MAX_AGE_MS = 10 * 60 * 1000;

const STATUSES: ReadonlySet<string> = new Set<AgentMcpServerStatus>([
  'connected',
  'failed',
  'pending',
  'loading',
  'disabled',
  'needs_auth',
  'unknown',
]);

/**
 * The MCP servers a CLI reported it had loaded, harvested from the
 * `mcp_servers` AgentEvent as turns run.
 *
 * This is what makes the panel answer instantly. Asking a CLI for its servers
 * with a one-shot subcommand is not a lookup — `claude mcp list` HEALTH-CHECKS,
 * dialling (and therefore starting) every configured server from cold, measured
 * at 6.7s here against nine servers, and bounded only by the slowest one. A
 * turn's own `system/init` names the same servers WITH their connection status
 * and costs nothing extra, because the turn was going to run anyway. That is
 * also why the CLI's own `/mcp` is instant while ours was not: it never
 * re-dials, it reads the session it already has.
 *
 * Keyed by `(agent, cwd, configDir)` — the same three dimensions
 * `AgentMcpService`'s own cache keys by, and for the same reason: a plugin
 * ships its own MCP servers, so two members on one CLI pointed at different
 * plugin directories genuinely load different sets, and one folder is
 * routinely used by both CLIs.
 *
 * Two things a harvest deliberately does NOT carry, both stated as null rather
 * than guessed (see {@link AgentMcpServer.target}):
 *
 * - **`target`/`transport`** — init reports a name and a status and nothing
 *   else, so the command line is unknown here. `AgentMcpService` fills it from
 *   a previous `mcp list` reading when it has one.
 * - **A settled status.** Init is a SNAPSHOT at turn start: a server still
 *   connecting reads `loading` and nothing later in that stream ever updates it
 *   (probe-verified on 2.1.222 — no MCP message follows init). A harvest with
 *   such a row only paints the panel while `AgentMcpService` dials the folder.
 */
@Injectable()
export class McpHarvestStore extends HarvestStore<AgentMcpServer> {
  constructor(options: { file?: string; now?: () => number } = {}) {
    super(
      options.file ?? join(environment.userDataDir, MCP_HARVEST_FILE_NAME),
      MAX_HARVESTED,
      HARVEST_MAX_AGE_MS,
      options.now,
    );
  }

  protected isEntry(value: unknown): value is AgentMcpServer {
    if (typeof value !== 'object' || value === null) {
      return false;
    }
    const row = value as Record<string, unknown>;
    const nullableString = (v: unknown): boolean =>
      v === null || typeof v === 'string';
    return (
      typeof row.name === 'string' &&
      typeof row.status === 'string' &&
      STATUSES.has(row.status) &&
      nullableString(row.target) &&
      nullableString(row.transport) &&
      nullableString(row.detail)
    );
  }

  /**
   * Record one turn's reported servers for the folder it ran in. De-duped by
   * name, first occurrence winning; an empty report is a no-op rather than an
   * eraser (see {@link HarvestStore.recordAt}).
   *
   * geniro's OWN endpoint is dropped here rather than at the two call sites —
   * see {@link isHostMcpServerName}. This is the one door every harvested row
   * passes through, which is the same reasoning `utils/redact.ts` records for
   * doing its work at one door: a third writer added later is covered without
   * its author knowing it had to be.
   */
  record(
    agent: AgentKind,
    cwd: string,
    configDir: string | null,
    servers: AgentMcpServer[],
  ): void {
    const cleaned: AgentMcpServer[] = [];
    const seen = new Set<string>();
    for (const server of servers) {
      const name = server.name.trim();
      if (name === '' || seen.has(name) || isHostMcpServerName(name)) {
        continue;
      }
      seen.add(name);
      cleaned.push({ ...server, name });
    }
    this.recordAt(harvestKey(agent, cwd, configDir ?? ''), cleaned);
  }

  /**
   * Correct one server's status in every harvest of one (agent, folder), after
   * a dial has just measured it.
   *
   * The harvest is what a read serves once the listing's TTL lapses, and it is
   * the state at TURN START — so without this a server the user has since
   * signed in to comes BACK as needing sign-in minutes after the panel showed
   * it connected, until the next turn happens to re-record the folder.
   * Scoped to the PROFILE the dial ran under: claude keeps an MCP
   * server's sign-in per config directory, so a server connected under one
   * profile may still need signing in under another, and painting it across
   * every profile's harvest would put a false "connected" on disk.
   */
  patchHealth(
    agent: AgentKind,
    cwd: string,
    configDir: string | null,
    server: string,
    health: { status: AgentMcpServer['status']; detail: string | null },
  ): void {
    this.patchAt(harvestKey(agent, cwd, configDir ?? ''), (row) =>
      row.name === server &&
      (row.status !== health.status || row.detail !== health.detail)
        ? { ...row, status: health.status, detail: health.detail }
        : row,
    );
  }

  /**
   * Mark `server` connected in every harvest of this agent that `reached`
   * names and still says it needs signing in — a sign-in seen to succeed in
   * one folder, carried to the others it reaches. Only `needs_auth` rows move:
   * any other status there is that folder's own fact about its own server.
   * `reached` is handed the row too, so the caller can refuse a same-named
   * server that points somewhere else.
   */
  patchSignedIn(
    agent: AgentKind,
    server: string,
    reached: (
      cwd: string,
      configDir: string | null,
      row: AgentMcpServer,
    ) => boolean,
  ): void {
    this.patchWhere(
      (key) => parseHarvestKey(key).agent === agent,
      (row, key) => {
        const [cwd, configDir] = parseHarvestKey(key).parts;
        return cwd !== undefined &&
          row.name === server &&
          row.status === 'needs_auth' &&
          reached(cwd, configDir ? configDir : null, row)
          ? { ...row, status: 'connected', detail: null }
          : row;
      },
    );
  }

  /** The folders this agent has harvests for, each once. */
  foldersOf(agent: AgentKind): string[] {
    const folders = new Set<string>();
    for (const key of this.recordKeys()) {
      const { agent: keyAgent, parts } = parseHarvestKey(key);
      if (keyAgent === agent && parts[0] !== undefined) {
        folders.add(parts[0]);
      }
    }
    return [...folders];
  }

  /** Every report this agent's turns left, whatever their age, for each folder and profile. */
  readingsOf(agent: AgentKind): {
    configDir: string | null;
    harvestedAt: number;
    servers: AgentMcpServer[];
  }[] {
    return this.recordKeys().flatMap((key) => {
      const { agent: keyAgent, parts } = parseHarvestKey(key);
      const record = keyAgent === agent ? this.recordAnyAt(key) : null;
      return record === null
        ? []
        : [
            {
              configDir: parts[1] ? parts[1] : null,
              harvestedAt: record.harvestedAt,
              servers: record.entries,
            },
          ];
    });
  }

  /** Forget everything a turn of this CLI reported — see `forgetAgentAt`. */
  forgetAgent(agent: AgentKind): void {
    this.forgetAgentAt(agent);
  }

  /** The last set this agent reported here, or null when it has not since `since` (epoch ms). */
  get(
    agent: AgentKind,
    cwd: string,
    configDir: string | null,
    since = 0,
  ): AgentMcpServer[] | null {
    const key = harvestKey(agent, cwd, configDir ?? '');
    return (this.recordAnyAt(key)?.harvestedAt ?? 0) < since
      ? null
      : withoutHostServer(this.getAt(key));
  }

  /**
   * The same set WHATEVER its age — for painting a panel while a dial runs,
   * never for answering one (see {@link HarvestStore.getAnyAt}).
   *
   * The age bound is about shadowing a live read, and a placeholder shadows
   * nothing: the dial that will replace it is already running. Without this the
   * bound reached the wrong decision by ten minutes — a folder whose last turn
   * was half an hour ago fell back to the handful of servers its config file
   * names, when a complete set was sitting on disk. The alternative there was
   * never fresher information, only less of it.
   */
  getStale(
    agent: AgentKind,
    cwd: string,
    configDir: string | null,
  ): AgentMcpServer[] | null {
    return withoutHostServer(
      this.getAnyAt(harvestKey(agent, cwd, configDir ?? '')),
    );
  }

  /**
   * {@link getStale} with the moment it was harvested — for a reading that
   * states its date, never for answering a listing.
   */
  getStaleReading(
    agent: AgentKind,
    cwd: string,
    configDir: string | null,
  ): { servers: AgentMcpServer[]; harvestedAt: number } | null {
    const record = this.recordAnyAt(harvestKey(agent, cwd, configDir ?? ''));
    const servers = withoutHostServer(record?.entries ?? null);
    return record === null || servers === null
      ? null
      : { servers, harvestedAt: record.harvestedAt };
  }
}

/**
 * Drop geniro's own endpoint from a set on the way OUT as well as on the way in.
 *
 * The write-side filter alone would leave every harvest already on disk showing
 * the row until that folder happened to run another turn — the file is
 * REPLACED per recording, never migrated, and a folder the user is not working
 * in today may not be re-recorded for weeks. Their own file held four such
 * rows, one per folder, so the fix would have looked like it had not landed.
 */
function withoutHostServer(
  servers: AgentMcpServer[] | null,
): AgentMcpServer[] | null {
  return servers === null
    ? null
    : servers.filter((server) => !isHostMcpServerName(server.name));
}
