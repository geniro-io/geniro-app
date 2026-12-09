import { describe, expect, it, vi } from 'vitest';

import type { TeamProposalBroker } from '../../../agents/services/team-proposal.broker';
import type { ScheduleWire } from '../../../schedules/schedules.types';
import type {
  ListedSchedule,
  ScheduleProposalCard,
  ScheduleProposalsService,
} from '../../../schedules/services/schedule-proposals.service';
import type { McpCallContext } from '../../mcp.types';
import { ListSchedulesTool } from '../list-schedules/list-schedules.tool';
import { readProposeScheduleArgs } from './propose-schedule.reader';
import { ProposeScheduleTool } from './propose-schedule.tool';

const context: McpCallContext = {
  runId: 'run-1',
  memberId: 'agent',
  conversationId: null,
} as McpCallContext;

const daily = {
  kind: 'daily',
  time: '09:00',
  date: null,
  weekday: null,
  everyHours: null,
} as const;

const wire = {
  id: 'sched-1',
  projectId: 'p1',
  name: 'Nightly',
  prompt: 'tidy',
  target: {
    agentKind: null,
    teamSlug: null,
    model: null,
    effort: null,
    modelParameters: {},
    approval: 'auto',
    configDir: null,
  },
  repeat: daily,
  enabled: true,
  pausedReason: null,
  nextFireAt: '2030-01-16T09:00:00.000Z',
  lastRun: {
    fireId: 'f',
    runId: null,
    state: 'done',
    at: '2030-01-15T09:00:00.000Z',
  },
} as unknown as ScheduleWire;

const gate = (offered: boolean) =>
  ({ canPropose: () => offered }) as unknown as TeamProposalBroker;

describe('readProposeScheduleArgs', () => {
  it('fills the repeat fields a kind does not use and drops null arguments', () => {
    expect(
      readProposeScheduleArgs({
        action: 'create',
        name: 'Nightly',
        prompt: 'tidy',
        repeat: { kind: 'daily', time: '09:00' },
        team: null,
      }),
    ).toEqual({
      ok: true,
      query: {
        action: 'create',
        name: 'Nightly',
        prompt: 'tidy',
        repeat: daily,
      },
    });
  });

  it('refuses a once on a day the calendar lacks and keeps a leap day', () => {
    const once = (date: string) =>
      readProposeScheduleArgs({
        action: 'create',
        name: 'Once',
        prompt: 'tidy',
        repeat: { kind: 'once', time: '10:00', date },
      }).ok;

    expect(once('2027-02-29')).toBe(false);
    expect(once('2027-04-31')).toBe(false);
    expect(once('2028-02-29')).toBe(true);
  });

  it('refuses an unknown field, an unknown action and an unknown repeat kind', () => {
    expect(
      readProposeScheduleArgs({ action: 'create', cron: '* * * * *' }).ok,
    ).toBe(false);
    expect(readProposeScheduleArgs({ action: 'delete' }).ok).toBe(false);
    expect(
      readProposeScheduleArgs({
        action: 'create',
        repeat: { kind: 'every-minute' },
      }).ok,
    ).toBe(false);
  });
});

describe('ProposeScheduleTool', () => {
  it('lists only where the gate offers it, with a schema naming the actions', () => {
    const proposals = {} as ScheduleProposalsService;
    const off = new ProposeScheduleTool(gate(false), proposals);
    const on = new ProposeScheduleTool(gate(true), proposals);

    expect(off.list(context)).toEqual([]);
    const [listing] = on.list(context);
    expect(listing?.name).toBe('propose_schedule');
    expect(JSON.stringify(listing?.inputSchema)).toContain('resume');
  });

  it('answers at once that the card waits for the user', async () => {
    const proposal: ScheduleProposalCard = {
      action: 'create',
      scheduleId: null,
      projectId: 'p1',
      projectName: 'Board',
      proposed: {
        name: 'Nightly',
        prompt: 'tidy',
        repeat: daily,
        target: wire.target,
        enabled: true,
      },
      before: null,
    };
    const propose = vi.fn(async () => ({ status: 'shown' as const, proposal }));
    const tool = new ProposeScheduleTool(gate(true), {
      propose,
    } as unknown as ScheduleProposalsService);

    const result = await tool.call(
      'propose_schedule',
      {
        action: 'create',
        name: 'Nightly',
        prompt: 'tidy',
        repeat: { kind: 'daily', time: '09:00' },
      },
      context,
    );

    expect(propose).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({ action: 'create', repeat: daily }),
      undefined,
    );
    expect(result.isError).toBe(false);
    expect(result.content[0]).toMatchObject({
      text: expect.stringContaining('Nothing changes until they approve'),
    });
  });

  it('raises the card of a script call with that call’s origin', async () => {
    const propose = vi.fn(async (..._args: unknown[]) => ({
      status: 'refused' as const,
      code: 'SCHEDULE_INVALID',
      message: 'that date and time is already past',
    }));
    const tool = new ProposeScheduleTool(gate(true), {
      propose,
    } as unknown as ScheduleProposalsService);

    await tool.call(
      'propose_schedule',
      {
        action: 'create',
        name: 'Nightly',
        prompt: 'tidy',
        repeat: { kind: 'daily', time: '09:00' },
      },
      { ...context, scriptCallId: 'x1#5' },
    );
    await tool.call(
      'propose_schedule',
      {
        action: 'create',
        name: 'Nightly',
        prompt: 'tidy',
        repeat: { kind: 'daily', time: '09:00' },
      },
      context,
    );

    expect(propose.mock.calls[0]).toEqual([
      'run-1',
      expect.objectContaining({ action: 'create' }),
      { scriptCallId: 'x1#5' },
    ]);
    expect(propose.mock.calls[1]![2]).toBeUndefined();
  });

  it('answers a refusal as an error with no card', async () => {
    const tool = new ProposeScheduleTool(gate(true), {
      propose: async () => ({
        status: 'refused' as const,
        code: 'SCHEDULE_INVALID',
        message: 'that date and time is already past',
      }),
    } as unknown as ScheduleProposalsService);

    const result = await tool.call(
      'propose_schedule',
      { action: 'create' },
      context,
    );

    expect(result.isError).toBe(true);
    expect(result.content[0]).toMatchObject({
      text: expect.stringContaining('No card was shown'),
    });
  });

  it('shows no card for a once on a day the calendar lacks', async () => {
    const propose = vi.fn();
    const tool = new ProposeScheduleTool(gate(true), {
      propose,
    } as unknown as ScheduleProposalsService);

    const result = await tool.call(
      'propose_schedule',
      {
        action: 'create',
        name: 'Leap',
        prompt: 'tidy',
        repeat: { kind: 'once', time: '10:00', date: '2027-02-29' },
      },
      context,
    );

    expect(result.isError).toBe(true);
    expect(propose).not.toHaveBeenCalled();
  });

  it('refuses a call from a chat the gate does not offer it to', async () => {
    const propose = vi.fn();
    const tool = new ProposeScheduleTool(gate(false), {
      propose,
    } as unknown as ScheduleProposalsService);

    const result = await tool.call(
      'propose_schedule',
      { action: 'pause', scheduleId: 'x' },
      context,
    );

    expect(result.isError).toBe(true);
    expect(propose).not.toHaveBeenCalled();
  });
});

describe('ListSchedulesTool', () => {
  it("answers each schedule's id, repeat, status, next and last run", async () => {
    const listed: ListedSchedule[] = [{ schedule: wire, projectName: 'Board' }];
    const tool = new ListSchedulesTool(gate(true), {
      list: async () => ({
        status: 'listed',
        scope: 'project Board',
        schedules: listed,
      }),
    } as unknown as ScheduleProposalsService);

    const result = await tool.call('list_schedules', {}, context);

    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain('sched-1');
    expect(text).toContain('every day at 09:00');
    expect(text).toContain('project Board (p1)');
    expect(text).toContain('next run 2030-01-16T09:00:00.000Z');
    expect(text).toContain('last run done');
  });

  it('passes the argument on and says so when there are none', async () => {
    const list = vi.fn(async () => ({
      status: 'listed' as const,
      scope: 'every project',
      schedules: [],
    }));
    const tool = new ListSchedulesTool(gate(true), {
      list,
    } as unknown as ScheduleProposalsService);

    const result = await tool.call(
      'list_schedules',
      { projectId: 'Board' },
      context,
    );

    expect(list).toHaveBeenCalledWith('run-1', 'Board');
    expect((result.content[0] as { text: string }).text).toContain(
      'No schedules',
    );
  });
});
