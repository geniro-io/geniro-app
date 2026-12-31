import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { budgetedReads } from '../../agents/utils/before-deadline';
import { eventLoopSlicer } from '../../agents/utils/event-loop-slices';
import { pollsSpendFor } from '../../agents/utils/polled-spend';
import { TeamChangeLogService } from '../../teams/services/team-change-log.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import { backUpTeam, sameBackupOf } from '../../teams/utils/team-backup';
import { diffTeams } from '../../teams/utils/team-diff';
import {
  canonicalGraphJson,
  canonicalGraphOf,
  canonicalGraphYaml,
  recordedTurnCap,
  teamOfCanonical,
  teamVersionOf,
  withVersionedPartOf,
} from '../../teams/utils/team-version';
import { TeamVersionDao } from '../dao/team-version.dao';
import { UsageActivityDao } from '../dao/usage-activity.dao';
import { UsageEventDao } from '../dao/usage-event.dao';
import type {
  TeamVersionGraph,
  TeamVersionReachWire,
  TeamVersionRestoredWire,
  TeamVersionsWire,
  VersionChangesWire,
} from '../stats.types';
import { foldTeamVersions } from '../utils/team-versions-fold';
import { versionDiff } from '../utils/version-diff';

/** Diffs kept in memory; past it the cache starts over. */
const DIFF_CACHE_LIMIT = 500;

/**
 * One team's runs by team version, for the Teams screen. Every read is batched
 * over the team's run ids, and the figures come from one pure fold
 * (`foldTeamVersions`) over the rows as read.
 */
@Injectable()
export class TeamVersionsService {
  /**
   * Diffs between two versions, by slug and both versions. A version is the hash of its
   * graph, so a pair's diff never changes, and the table is re-read after every recorded
   * turn: without this each re-read would diff every version again.
   */
  private readonly diffs = new Map<string, VersionChangesWire | null>();

  constructor(
    private readonly em: EntityManager,
    private activityDao: UsageActivityDao,
    private usageDao: UsageEventDao,
    private versionDao: TeamVersionDao,
    private readonly adapters: AgentAdapterRegistry,
    private store: TeamStoreService,
    private changeLog: TeamChangeLogService,
  ) {
    this.activityDao = budgetedReads(activityDao);
    this.usageDao = budgetedReads(usageDao);
    this.versionDao = budgetedReads(versionDao);
    this.store = budgetedReads(store);
    this.changeLog = budgetedReads(changeLog);
  }

  async read(slug: string): Promise<TeamVersionsWire> {
    const em = this.em.fork();
    const threads = await this.activityDao.threadRowsBySlug(slug, em);
    const adapters = this.adapters.all();
    const graphs = await this.versionDao.graphsOf(slug, em);
    const current = await this.currentGraph(slug);
    const unrecorded =
      current !== null &&
      !graphs.some((graph) => graph.version === current.version)
        ? current
        : null;
    const slice = eventLoopSlicer();
    const ordered = unrecorded === null ? graphs : [...graphs, unrecorded];
    for (const [index, next] of ordered.slice(1).entries()) {
      this.changesOf(slug, ordered[index]!, next);
      await slice();
    }
    return foldTeamVersions({
      slug,
      currentVersion: current?.version ?? null,
      unrecorded,
      threads,
      usage: await this.usageDao.rowsByRuns(
        threads.map((thread) => thread.runId),
        em,
      ),
      polledKinds: [...adapters.keys()].filter((kind) =>
        pollsSpendFor(adapters, kind),
      ),
      graphs,
      changesOf: (previous, next) => this.changesOf(slug, previous, next),
    });
  }

  /**
   * Write a recorded version back as the team: its mode, members, trigger, instruction
   * blocks, stages and active-turn cap. What is no part of a version (the team's name,
   * description, lessons setting and commit marking, a member's avatar and commit address)
   * stays as the file has it; a version recorded while teams were node graphs is restored
   * converted (`teamFromWorkflow`). The file as it stood is backed up first (`.backups/`, as an applied change
   * does), and the write quotes the hash it was read at, so a save landing in between is
   * refused rather than overwritten. A version is restorable only while its team is
   * recorded: an inferred one never was.
   *
   * The team being replaced is recorded too when no run has stamped it (an edit not run
   * yet), numbered as of now, so the table keeps it and it can be restored back. One a
   * run has stamped already has its row: recorded, or inferred and kept unnumbered.
   */
  async restore(
    slug: string,
    version: string,
    baseHash: string | undefined,
  ): Promise<TeamVersionRestoredWire> {
    const { graphs, recorded, current, next } = await this.restoring(
      slug,
      version,
    );
    const { directory } = this.store.locate(slug);
    if (baseHash !== undefined && baseHash !== current.hash) {
      throw new ConflictException(
        'TEAM_CHANGED',
        `Team '${slug}' changed since this copy was read — reload it before restoring`,
      );
    }
    const backup =
      (await sameBackupOf(directory, slug, current.source)) ??
      (await backUpTeam(directory, slug, current.source));
    const replaced = current.team;
    const replacedVersion = teamVersionOf(replaced);
    const em = this.em.fork();
    if (
      replacedVersion !== version &&
      !(await this.activityDao.threadRowsBySlug(slug, em)).some(
        (thread) => thread.version === replacedVersion,
      )
    ) {
      await this.versionDao.register(
        slug,
        replacedVersion,
        canonicalGraphJson(canonicalGraphOf(replaced)),
        new Date(),
        em,
      );
    }
    const saved = await this.store.save(slug, next, current.hash);
    await this.changeLog.record({
      slug,
      source: 'restore',
      before: replaced,
      after: saved.team,
      summary: `Restored version ${graphs.indexOf(recorded) + 1} (${version})`,
      backup,
    });
    return {
      slug,
      version: teamVersionOf(saved.team),
      hash: saved.hash,
      backup,
    };
  }

  /** What restoring `version` would change beside this team. */
  async reach(slug: string, version: string): Promise<TeamVersionReachWire> {
    const { next } = await this.restoring(slug, version);
    return this.store.reachOfSave(slug, next);
  }

  /** The team restoring `version` writes, over the one the library holds. */
  private async restoring(slug: string, version: string) {
    const graphs = await this.versionDao.graphsOf(slug, this.em.fork());
    const recorded = graphs.find((graph) => graph.version === version);
    if (recorded === undefined) {
      throw new NotFoundException(
        'TEAM_VERSION_NOT_FOUND',
        `Version ${version} of '${slug}' has no recorded team`,
      );
    }
    const graph = teamOfCanonical(recorded.graph);
    if (graph === null) {
      throw new BadRequestException(
        'TEAM_VERSION_UNREADABLE',
        `Version ${version} of '${slug}' no longer reads as a team`,
      );
    }
    const current = await this.store.whole(slug);
    if (current === null) {
      throw new NotFoundException(
        'TEAM_NOT_FOUND',
        `No team '${slug}' in the library`,
      );
    }
    return {
      graphs,
      recorded,
      current,
      next: withVersionedPartOf(current.team, graph),
    };
  }

  private changesOf(
    slug: string,
    previous: TeamVersionGraph,
    next: TeamVersionGraph,
  ): VersionChangesWire | null {
    const key = JSON.stringify([slug, previous.version, next.version]);
    const cached = this.diffs.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const before = canonicalGraphYaml(previous.graph);
    const after = canonicalGraphYaml(next.graph);
    const beforeTeam = teamOfCanonical(previous.graph);
    const afterTeam = teamOfCanonical(next.graph);
    const changes =
      before === null ||
      after === null ||
      beforeTeam === null ||
      afterTeam === null
        ? null
        : {
            ...versionDiff(slug, before, after),
            teamDiff: diffTeams(
              { ...beforeTeam, ...recordedTurnCap(previous.graph) },
              { ...afterTeam, ...recordedTurnCap(next.graph) },
            ),
          };
    if (this.diffs.size >= DIFF_CACHE_LIMIT) {
      this.diffs.clear();
    }
    this.diffs.set(key, changes);
    return changes;
  }

  /** The library's team and its version, or null when the file is gone or no longer reads. */
  private async currentGraph(slug: string): Promise<TeamVersionGraph | null> {
    try {
      const { team } = await this.store.get(slug);
      return {
        version: teamVersionOf(team),
        graph: canonicalGraphJson(canonicalGraphOf(team)),
        firstSeenAt: new Date(),
      };
    } catch {
      return null;
    }
  }
}
