import { describe, expect, it } from 'vitest';

import type {
  TrackerCall,
  TrackerRead,
} from '../../mcp-registry/services/mcp-tracker-reads.service';
import {
  TrackerReadError,
  TrackerToolError,
} from '../../mcp-registry/utils/tracker-read-error';
import {
  fakeLinear,
  type FakeLinearIssue,
  linearIssue,
} from '../__tests__/fake-linear';
import { LISTED_TEXT_MAX } from './issue-text';
import { linearTracker } from './linear-tracker';

function reader(issues: FakeLinearIssue[]) {
  const tools = fakeLinear(issues);
  const calls: TrackerCall[] = [];
  const read = async (call: TrackerCall): Promise<unknown> => {
    calls.push(call);
    try {
      return await Promise.resolve(tools[call.tool]!.answer(call.args));
    } catch (error) {
      throw new TrackerToolError((error as Error).message);
    }
  };
  return { read, calls };
}

const list = (read: TrackerRead) => linearTracker.list(read, null, () => read);

const issuesOf = (count: number): FakeLinearIssue[] =>
  Array.from({ length: count }, (_, n) => linearIssue(`ENG-${n + 1}`));

describe('a list of Linear issues', () => {
  it('brings what a person reads before taking one, its text shortened and made passive as on a card', async () => {
    const { read } = reader([
      linearIssue('ENG-1', {
        description: `![shot](/tmp/a.png) ${'x'.repeat(LISTED_TEXT_MAX)}`,
        priority: 'Urgent',
        dueDate: '2027-01-15',
        labels: ['Bug', 'payments'],
        status: 'In Progress',
        statusType: 'started',
      }),
    ]);

    const [issue] = (await list(read)).issues;

    expect(issue).toMatchObject({
      stage: 'started',
      priority: 'urgent',
      type: 'bug',
      labels: ['payments'],
      dueDate: '2027-01-15',
    });
    expect(issue?.description).toHaveLength(LISTED_TEXT_MAX);
    expect(issue?.description).toMatch(
      /^! \[shot\] \(\/tmp\/a\.png\)[^]*The rest is in Linear: https:/,
    );
  });

  it('reads the texts of fifty in five calls after the list', async () => {
    const { read, calls } = reader(issuesOf(60));

    const { issues } = await list(read);

    expect(issues).toHaveLength(50);
    expect(calls.map(({ tool }) => tool)).toEqual([
      'ListIssues',
      ...Array.from({ length: 5 }, () => 'RetrieveEntities'),
    ]);
  });

  it('still lists every issue when some texts cannot be read, says why and asks for them once', async () => {
    const { read, calls } = reader(issuesOf(12));
    let texts = 0;

    const { issues, textFailures } = await list(async (call) => {
      const answer = await read(call);
      texts += call.tool === 'RetrieveEntities' ? 1 : 0;
      if (texts === 2) {
        throw new TrackerReadError('TRACKER_NO_ANSWER');
      }
      return answer;
    });

    expect(issues).toHaveLength(12);
    const unread = issues.filter(
      ({ description }) => description === undefined,
    );
    expect(unread).toHaveLength(2);
    expect(unread[0]?.priority).toBeUndefined();
    expect(textFailures.map(({ code }) => code)).toEqual([
      'TRACKER_NO_ANSWER',
      'TRACKER_NO_ANSWER',
    ]);
    expect(calls).toHaveLength(3);
  });
});

it('keeps what the list said of an issue where its text comes without it', async () => {
  const { read } = reader([
    linearIssue('ENG-1', { status: 'In Progress', statusType: 'started' }),
    linearIssue('ENG-2'),
  ]);

  const { issues } = await list(async (call) => {
    const answer = await read(call);
    if (call.tool !== 'RetrieveEntities') {
      return answer;
    }
    const { entities } = answer as { entities: Record<string, unknown>[] };
    return {
      entities: entities.map(
        ({ status: _s, statusType: _t, url: _u, updatedAt: _d, ...entity }) =>
          entity.identifier === 'ENG-2'
            ? { ...entity, status: null, url: null, updatedAt: null }
            : entity,
      ),
    };
  });

  expect(issues[0]).toMatchObject({
    description: 'Text of ENG-1',
    status: { name: 'In Progress', kind: 'started' },
    stage: 'started',
    url: 'https://linear.app/acme/issue/ENG-1/slug',
    updatedAt: '2026-12-01T10:00:00.000Z',
  });
  expect(issues[1]).toMatchObject({ status: null, url: null, updatedAt: null });
});

it('tells a text Linear did not send from an empty one, so Refresh never wipes a card', async () => {
  const [unsaid, empty] = [
    linearIssue('ENG-1', { description: undefined }),
    linearIssue('ENG-2', { description: null }),
  ];
  const { read } = reader([unsaid, empty]);

  const readings = await linearTracker.issues(read, [unsaid.id, empty.id]);

  expect(readings.get(unsaid.id)).not.toHaveProperty('description');
  expect(readings.get(empty.id)).toHaveProperty('description', null);
});
