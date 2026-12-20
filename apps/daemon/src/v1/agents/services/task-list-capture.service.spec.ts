import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import type { AgentEventBus } from './agent-events.bus';
import { TaskListCaptureService } from './task-list-capture.service';

function listRow(
  memberId: string,
  tasks: { id: string; status: string }[],
  callId?: string,
) {
  return {
    memberId,
    payload: JSON.stringify({
      mode: 'snapshot',
      tasks: tasks.map((task) => ({
        ...task,
        title: `task ${task.id}`,
        activeForm: null,
      })),
      ...(callId === undefined ? {} : { callId }),
    }),
  };
}

async function captured(rows: ReturnType<typeof listRow>[]) {
  const events = new Subject<{ runId: string; item: { kind: string } }>();
  const service = new TaskListCaptureService(
    { taskListRows: vi.fn(async () => rows) } as unknown as ItemDao,
    {
      getById: vi.fn(async () => ({ taskList: null })),
      updateWithoutActivity: vi.fn(async () => undefined),
    } as unknown as RunDao,
    { fork: () => ({}) } as never,
    {
      all: () => events,
      publishRunStatus: vi.fn(),
    } as unknown as AgentEventBus,
  );
  service.onModuleInit();
  events.next({ runId: 'run-1', item: { kind: 'task_list' } });
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  return service;
}

describe('TaskListCaptureService.hasOpenTasks', () => {
  it('reads a conversation whose own list holds a task not yet completed', async () => {
    const service = await captured([
      listRow('lead', [
        { id: '1', status: 'completed' },
        { id: '2', status: 'in_progress' },
      ]),
    ]);

    expect(service.hasOpenTasks('run-1', 'lead', null)).toBe(true);
  });

  it("reads a list of completed tasks, another conversation's list and an unread run as none", async () => {
    const service = await captured([
      listRow('lead', [{ id: '1', status: 'completed' }]),
      listRow('builder', [{ id: '1', status: 'pending' }], 'call-1'),
    ]);

    expect(service.hasOpenTasks('run-1', 'lead', null)).toBe(false);
    expect(service.hasOpenTasks('run-1', 'builder', null)).toBe(false);
    expect(service.hasOpenTasks('run-1', 'builder', 'call-1')).toBe(true);
    expect(service.hasOpenTasks('run-2', 'lead', null)).toBe(false);
  });
});
