import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { BaseException } from '@packages/common';

import { environment } from '../../../environments';
import { PluginPlaceDao } from '../dao/plugin-place.dao';
import type { PluginPlaceState } from '../entity/plugin-place.entity';
import type {
  Plugin,
  PluginLastRun,
  PluginScheduleFile,
  StoredPlugin,
} from '../plugins.types';
import { planFrom, plannedRun, sameLocalDay } from '../utils/plugin-next-run';
import {
  PLUGIN_FAILURES_MAX,
  PluginButtonRunService,
} from './plugin-button-run.service';
import { PluginEventBus } from './plugin-events.bus';
import { PluginInstallsService } from './plugin-installs.service';
import { PluginRunnerService } from './plugin-runner.service';
import { PluginStoreService } from './plugin-store.service';

const TICK_MS = 60_000;
/** Runs of schedules at once; a press of the user's is not one. */
const RUNS_AT_ONCE = 2;
const INTERRUPTED = 'Geniro was closed while it ran';
const ALREADY_RUNNING = 'It was already running';

interface ScheduledPlace {
  slug: string;
  plugin: Plugin;
  schedule: PluginScheduleFile;
  pluginId: string;
  projectId: string;
}

/**
 * Presses the plugins' own buttons at the times the user set, in the daemon,
 * with no window or chat open. A time missed while the Mac slept or Geniro was
 * closed is made up once, on the same day alone. A stand never runs one.
 */
@Injectable()
export class PluginScheduleService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(PluginScheduleService.name);
  private ticker: ReturnType<typeof setInterval> | null = null;
  private looks: Promise<void> = Promise.resolve();
  private readonly running = new Set<Promise<void>>();
  /** Whose runs an earlier launch left open were closed already. */
  private recovered = false;

  constructor(
    private readonly store: PluginStoreService,
    private readonly installs: PluginInstallsService,
    private readonly places: PluginPlaceDao,
    private readonly runner: PluginRunnerService,
    private readonly buttons: PluginButtonRunService,
    private readonly events: PluginEventBus,
  ) {}

  onApplicationBootstrap(): void {
    this.ticker = setInterval(() => void this.tick(), TICK_MS);
    this.ticker.unref();
    void this.tick();
  }

  onModuleDestroy(): void {
    if (this.ticker !== null) {
      clearInterval(this.ticker);
    }
  }

  /** Whether any schedule has a run ahead, so the daemon must not idle out. */
  async waits(): Promise<boolean> {
    if (environment.standMode) {
      return false;
    }
    for (const place of await this.scheduled()) {
      const { pausedAt } = await this.places.read(
        place.pluginId,
        place.projectId,
      );
      if (pausedAt === null) {
        return true;
      }
    }
    return false;
  }

  /**
   * Look once: end what is gone, plan what is new and start what is due. Looks go
   * one after another, so what a caller just changed is read. Settles when the
   * look ends, not the runs.
   */
  tick(now?: Date): Promise<void> {
    this.looks = this.looks
      .then(() => this.look(now ?? new Date()))
      .catch((error: unknown) => {
        this.logger.error(
          `plugin schedules could not be read: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    return this.looks;
  }

  /** Settles once every run it started has ended; for specs. */
  async idle(): Promise<void> {
    await this.looks;
    await Promise.all(this.running);
  }

  private async look(now: Date): Promise<void> {
    await this.installs.endGone();
    if (!this.recovered) {
      await this.recover(now);
      this.recovered = true;
    }
    if (environment.standMode) {
      return;
    }
    for (const place of await this.scheduled()) {
      const state = await this.places.read(place.pluginId, place.projectId);
      if (state.pausedAt !== null) {
        continue;
      }
      const plan = plannedRun(place.schedule, state, now);
      const nextRunAt = plan?.nextRunAt ?? state.nextRunAt!;
      const due = this.dueAt(place.schedule, nextRunAt, now);
      if (due === null) {
        if (nextRunAt > now) {
          await this.keepPlan(place, plan);
        } else {
          await this.keepPlan(place, planFrom(place.schedule, now));
        }
        continue;
      }
      if (this.running.size >= RUNS_AT_ONCE) {
        await this.keepPlan(place, plan);
        continue;
      }
      const claimed: PluginLastRun = {
        startedAt: now.toISOString(),
        finishedAt: null,
        by: 'schedule',
        state: 'running',
        reason: null,
      };
      // The next time and the open run in one write: a crash from here on leaves a run to recover, never a lost time.
      await this.places.write(place.pluginId, place.projectId, {
        ...planFrom(place.schedule, now),
        lastRun: JSON.stringify(claimed),
      });
      this.start(place, claimed);
    }
  }

  /** The newest time that came due today, or null: one missed on a day past is let go. */
  private dueAt(
    schedule: PluginScheduleFile,
    nextRunAt: Date,
    now: Date,
  ): Date | null {
    let due: Date | null = null;
    for (let at = nextRunAt; at <= now; at = planFrom(schedule, at).nextRunAt) {
      due = at;
    }
    return due !== null && sameLocalDay(due, now) ? due : null;
  }

  private start(place: ScheduledPlace, claimed: PluginLastRun): void {
    const { slug, projectId } = place;
    const run: Promise<void> = this.runner
      .runScheduled(slug, projectId)
      .then(() => undefined)
      .catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          `plugin ${slug} was not run by its schedule: ${reason}`,
        );
        return this.skipped(
          place,
          claimed,
          error instanceof BaseException && error.errorCode === 'PLUGIN_BUSY'
            ? ALREADY_RUNNING
            : reason,
        );
      })
      .catch((error: unknown) => {
        this.logger.error(
          `why plugin ${slug} was not run is not kept: ${error instanceof Error ? error.message : String(error)}`,
        );
      })
      .finally(() => {
        this.running.delete(run);
        void this.tick();
      });
    this.running.add(run);
  }

  /** A run that never began: say why in the block, unless another run took its place there. */
  private async skipped(
    { slug, pluginId, projectId }: ScheduledPlace,
    claimed: PluginLastRun,
    reason: string,
  ): Promise<void> {
    const { lastRun } = await this.places.read(pluginId, projectId);
    if (lastRun !== JSON.stringify(claimed)) {
      return;
    }
    await this.places.write(pluginId, projectId, {
      lastRun: JSON.stringify({
        ...claimed,
        finishedAt: new Date().toISOString(),
        state: 'skipped',
        reason,
      } satisfies PluginLastRun),
    });
    this.events.publish({ slug });
  }

  private async keepPlan(
    { pluginId, projectId }: ScheduledPlace,
    plan: Pick<PluginPlaceState, 'nextRunAt' | 'plannedFrom'> | null,
  ): Promise<void> {
    if (plan !== null) {
      await this.places.write(pluginId, projectId, plan);
    }
  }

  /** Every place a switched-on schedule of an approved plugin runs for. */
  private async scheduled(): Promise<ScheduledPlace[]> {
    const found: ScheduledPlace[] = [];
    for (const stored of await this.store.list()) {
      const plugin = scheduledPlugin(stored);
      if (plugin?.schedule === undefined) {
        continue;
      }
      const pluginId = await this.installs.idOf(stored.slug, plugin.name);
      const projects =
        plugin.folders.length === 0
          ? ['']
          : await this.runner.projectsOf(plugin);
      found.push(
        ...projects.map((projectId) => ({
          slug: stored.slug,
          plugin,
          schedule: plugin.schedule!,
          pluginId,
          projectId,
        })),
      );
    }
    return found;
  }

  /**
   * A run an earlier launch left open failed with it. One of the schedule's is
   * made up today, unless it has failed so often that the schedule stops.
   */
  private async recover(now: Date): Promise<void> {
    const names = await this.installs.names();
    for (const place of await this.places.list()) {
      const run =
        place.lastRun === null
          ? null
          : (JSON.parse(place.lastRun) as PluginLastRun);
      const slug = names.get(place.pluginId)?.slug ?? null;
      if (run === null || run.state !== 'running' || slug === null) {
        continue;
      }
      const stored = await this.store.get(slug);
      if (!stored?.approved?.plugin) {
        continue;
      }
      await this.buttons.settle(
        {
          slug,
          plugin: stored.approved.plugin,
          approved: stored.approved,
          projectId: place.projectId,
          by: run.by,
        },
        place.pluginId,
        run.startedAt,
        { state: 'failed', reason: INTERRUPTED, waits: false, notices: [] },
      );
      if (
        run.by === 'schedule' &&
        place.failures + 1 < PLUGIN_FAILURES_MAX &&
        sameLocalDay(new Date(run.startedAt), now) &&
        stored.approved.plugin.schedule !== undefined
      ) {
        await this.places.write(place.pluginId, place.projectId, {
          ...planFrom(stored.approved.plugin.schedule, now),
          nextRunAt: now,
        });
      }
    }
  }
}

function scheduledPlugin({ state, plugin }: StoredPlugin): Plugin | null {
  return state === 'approved' &&
    plugin?.enabled === true &&
    plugin.schedule?.on === true
    ? plugin
    : null;
}
