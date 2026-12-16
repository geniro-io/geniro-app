import { Injectable, type OnModuleInit } from '@nestjs/common';

import { isQuietStop } from '../utils/monitor-text';
import { AgentEventBus } from './agent-events.bus';
import { MonitorRegistry } from './monitor.registry';
import { MonitorStopNotes } from './monitor-stop-notes.service';

/**
 * Tells clients the moment a run's set of running monitors changes, so run
 * state's `monitors` is re-read then: the row recording an end can wait for
 * the agent's turn to finish, while the monitor is already gone. The count
 * rides along for every row's badge.
 */
@Injectable()
export class MonitorAnnouncer implements OnModuleInit {
  constructor(
    private readonly monitors: MonitorRegistry,
    private readonly bus: AgentEventBus,
    private readonly stops: MonitorStopNotes,
  ) {}

  onModuleInit(): void {
    this.monitors.subscribe((event) => {
      // A quiet stop is announced by its note, so no window reads the thread
      // as done in between.
      if (event.type !== 'batch' && !isQuietStop(event)) {
        this.announce(event.monitor.owner.runId);
      }
    });
    this.stops.onChanged((runId) => this.announce(runId));
  }

  private announce(runId: string): void {
    this.bus.publishRunStatus({
      runId,
      status: null,
      monitorsChangedAt: Date.now(),
      monitorsOpen: this.monitors.stillRunning(runId).length,
      monitorsStopped: this.stops.count(runId),
    });
  }
}
