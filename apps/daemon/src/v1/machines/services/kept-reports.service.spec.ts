import { ConflictException } from '@packages/common';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { McpToolResult } from '../../mcp/mcp.types';
import type { KeptReportDao } from '../dao/kept-report.dao';
import type { HomeAskOf } from '../machines.types';
import type { HomeAsks } from './home-asks.service';
import { MAC_AWAY_CODE, MAC_LEFT_CODE } from './home-asks.service';
import { KeptReports } from './kept-reports.service';

const said = (text: string): HomeAskOf<'tool'> => ({
  kind: 'tool',
  name: 'update_task',
  args: { report: text },
  memberId: 'agent',
  conversationId: null,
});
const written: McpToolResult = { content: [], isError: false };

let rows: { id: string; runId: string; ask: string; createdAt: Date }[];
let asked: HomeAskOf<'tool'>[];
let fails: string | null;
let arrive: (home: string) => void;
let reports: KeptReports;

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  rows = [];
  asked = [];
  fails = null;
  const dao: Pick<KeptReportDao, 'keep' | 'of' | 'runIds' | 'drop'> = {
    keep: async (row) => void rows.push({ ...row }),
    of: async (runId) => rows.filter((row) => row.runId === runId) as never,
    runIds: async () => [...new Set(rows.map(({ runId }) => runId))],
    drop: async (id) => {
      rows = rows.filter((row) => row.id !== id);
    },
  };
  const home = {
    homeOf: () => 'mac',
    onArrived: (listener: (home: string) => void) => {
      arrive = listener;
      return () => undefined;
    },
    ask: vi.fn(async (_runId: string, ask: HomeAskOf<'tool'>) => {
      if (fails === MAC_AWAY_CODE) {
        vi.setSystemTime(Date.now() + 10_000);
        throw new ConflictException(fails, 'away');
      }
      asked.push(ask);
      if (fails !== null) {
        throw new ConflictException(fails, 'refused');
      }
      return written;
    }),
  };
  reports = new KeptReports(
    dao as unknown as KeptReportDao,
    home as unknown as HomeAsks,
  );
  reports.onModuleInit();
});

it('keeps nothing of what the Mac wrote', async () => {
  await expect(reports.send('run', said('one'))).resolves.toBe(written);
  expect(rows).toEqual([]);
  expect(asked[0]).not.toHaveProperty('late');
});

it('writes what was kept in the order it was said and how long ago, the wait for the Mac included, before anything new', async () => {
  fails = MAC_AWAY_CODE;
  await reports.send('run', said('one'));
  await reports.send('run', said('two'));
  fails = null;
  await reports.send('run', said('three'));
  expect(asked.map(({ args, late }) => [args.report, late])).toEqual([
    ['one', 20_000],
    ['two', 10_000],
    ['three', undefined],
  ]);
  expect(rows).toEqual([]);
});

it('asks again under the same id for what the Mac may have written', async () => {
  fails = MAC_LEFT_CODE;
  const answer = await reports.send('run', said('one'));
  expect(answer.isError).toBe(false);
  fails = null;
  arrive('another');
  arrive('mac');
  await vi.waitFor(() => expect(rows).toEqual([]));
  expect(asked).toHaveLength(2);
  expect(asked[1]!.once).toBe(asked[0]!.once);
});

it('tells the agent of a refusal and keeps nothing', async () => {
  fails = 'NOT_A_HOME_TOOL';
  await expect(reports.send('run', said('one'))).rejects.toThrow('refused');
  expect(rows).toEqual([]);
});
