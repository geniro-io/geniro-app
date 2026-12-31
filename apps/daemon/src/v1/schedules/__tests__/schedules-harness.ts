import { vi } from 'vitest';

import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { ChatService } from '../../agents/services/chat.service';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import type { Run } from '../../runs/entity/run.entity';
import { fakeLiveWork } from '../../tasks/__tests__/fake-live-work';
import type { TaskRunsService } from '../../tasks/services/task-runs.service';
import type { SchedulesChangedEvent } from '../schedules.types';
import { ScheduleEventBus } from '../services/schedule-events.bus';
import { ScheduleFiresService } from '../services/schedule-fires.service';
import { ScheduleRunsService } from '../services/schedule-runs.service';
import { ScheduleSettleService } from '../services/schedule-settle.service';
import { SchedulesService } from '../services/schedules.service';
import type { schedulesDb } from './schedules-db';

/**
 * The schedules services wired over a real database; the doubles stand in for
 * what lives outside the module: the run starter, live work, the approval
 * registry, the chat archive and the agent adapters.
 */
export function buildSchedules(db: Awaited<ReturnType<typeof schedulesDb>>) {
  const events = new ScheduleEventBus();
  const emitted: SchedulesChangedEvent[] = [];
  events.allChanges().subscribe((event) => emitted.push(event));
  const projectEvents = new ProjectEventBus();
  const live = fakeLiveWork();
  const approvalRuns = new Set<string>();
  const approvals = {
    listByRun: (runId: string) => (approvalRuns.has(runId) ? [{}] : []),
  } as unknown as ApprovalRegistry;
  const archive = vi.fn(async (_runId: string) => undefined);
  const chats = {
    archive,
    archiveIdle: async (runId: string, isBusy: (run: Run) => boolean) => {
      const run = await db.runDao.getById(runId, db.em.fork());
      if (run === null || isBusy(run)) {
        return false;
      }
      await archive(runId);
      return true;
    },
  } as unknown as ChatService;
  let started = 0;
  const startProjectRun = vi.fn(async (_input: unknown) => ({
    runId: `started-run-${(started += 1)}`,
  }));
  const openFound = vi.fn(async (_run: Run, _prompt: string) => undefined);
  const worksElsewhere = vi.fn(
    async (..._asked: Parameters<TaskRunsService['worksElsewhere']>) => false,
  );
  const taskRuns = {
    startProjectRun,
    openFound,
    worksElsewhere,
  } as unknown as TaskRunsService;
  const adapters = {
    for: () => adapterReadingLimits,
    all: () => new Map([['claude', adapterReadingLimits]]),
  } as unknown as AgentAdapterRegistry;

  const machineRuns = new MachineRuns();
  const bus = new AgentEventBus(undefined, machineRuns);
  const machineActs = new MachineActs(machineRuns);
  const machineLinks = new MachineLinks();
  const runs = new ScheduleRunsService(
    db.em,
    db.runDao,
    db.fireDao,
    approvals,
    live.liveWork,
    chats,
    bus,
    events,
    machineActs,
    machineLinks,
  );
  const schedules = new SchedulesService(
    db.em,
    db.scheduleDao,
    db.fireDao,
    db.projectDao,
    db.runDao,
    projectEvents,
    events,
    runs,
  );
  const fires = new ScheduleFiresService(
    db.em,
    db.fireDao,
    db.projectDao,
    db.runDao,
    schedules,
    runs,
    taskRuns,
    events,
    db.machineStartDao,
  );
  const settle = new ScheduleSettleService(
    db.em,
    bus,
    db.runDao,
    db.itemDao,
    adapters,
    db.fireDao,
    schedules,
    fires,
    events,
  );
  return {
    machineRuns,
    machineActs,
    machineLinks,
    events,
    emitted,
    projectEvents,
    live,
    approvalRuns,
    archive,
    worksElsewhere,
    bus,
    startProjectRun,
    openFound,
    schedules,
    runs,
    fires,
    settle,
  };
}

const adapterReadingLimits = {
  failureFrom: (message: string) => ({
    class: message.includes('usage limit') ? 'rate_limited' : 'unknown',
  }),
};
