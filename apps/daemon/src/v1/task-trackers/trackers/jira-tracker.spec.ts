import { describe, expect, it } from 'vitest';

import type { TrackerCall } from '../../mcp-registry/services/mcp-tracker-reads.service';
import { TrackerToolError } from '../../mcp-registry/utils/tracker-read-error';
import {
  fakeJira,
  type FakeJiraManners,
  type FakeJiraSite,
  jiraIssue,
} from '../__tests__/fake-jira';
import { jiraTracker } from './jira-tracker';

const issuesOf = (count: number, prefix = 'SHOP') =>
  Array.from({ length: count }, (_, n) => jiraIssue(`${prefix}-${n + 1}`));

function reader(sites: FakeJiraSite[], manners?: FakeJiraManners) {
  const tools = fakeJira(sites, manners);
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

const site = (over: Partial<FakeJiraSite> = {}): FakeJiraSite => ({
  id: 'cloud-1',
  name: 'acme',
  issues: [],
  ...over,
});

describe('a list of Jira issues', () => {
  it('is whole though the server gives five a page and says there is no next one', async () => {
    const { read } = reader([site({ issues: issuesOf(23) })], {
      page: 5,
      cursorSkips: true,
    });

    const list = await jiraTracker.list(read, null);

    expect(new Set(list.issues.map(({ key }) => key)).size).toBe(23);
    expect(list.more).toBe(false);
  });

  it('stops at fifty and says there is more', async () => {
    const { read, calls } = reader([site({ issues: issuesOf(80) })], {
      page: 5,
    });

    const list = await jiraTracker.list(read, null);

    expect(list.issues).toHaveLength(50);
    expect(list.more).toBe(true);
    expect(calls.length).toBeLessThanOrEqual(12);
  });

  it('says there is more when the server names no way to the rest', async () => {
    const { read } = reader([site({ issues: issuesOf(8) })], { page: 5 });
    const cursorless = async (call: TrackerCall): Promise<unknown> => {
      const answer = (await read(call)) as {
        issues?: { pageInfo: { endCursor: string | null } };
      };
      if (answer.issues !== undefined) {
        answer.issues.pageInfo.endCursor = null;
      }
      return answer;
    };

    const list = await jiraTracker.list(cursorless, null);

    expect(list.issues).toHaveLength(5);
    expect(list.more).toBe(true);
  });

  it('reads no more than fifty over several sites and names the silent one', async () => {
    const { read } = reader([
      site({ issues: issuesOf(60) }),
      site({ id: 'cloud-2', name: 'globex', issues: issuesOf(60, 'OPS') }),
      site({ id: 'cloud-3', name: 'initech', refuses: 'HTTP 500' }),
    ]);

    const list = await jiraTracker.list(read, null);

    expect(list.issues.length).toBeLessThanOrEqual(50);
    expect(new Set(list.issues.map(({ id }) => id.split(':')[0]))).toEqual(
      new Set(['cloud-1', 'cloud-2']),
    );
    expect(list).toMatchObject({ more: true, silentSites: ['initech'] });
  });

  it('never receives more than fifty different issues, however many sites answer', async () => {
    const { read } = reader(
      ['SHOP', 'OPS', 'APP'].map((prefix, n) =>
        site({
          id: `cloud-${n + 1}`,
          name: prefix.toLowerCase(),
          issues: issuesOf(60, prefix),
        }),
      ),
      { page: 5 },
    );
    const received = new Set<string>();
    const counted = async (call: TrackerCall): Promise<unknown> => {
      const answer = (await read(call)) as {
        issues?: { nodes: { key: string }[] };
      };
      answer.issues?.nodes.forEach(({ key }) => received.add(key));
      return answer;
    };

    const list = await jiraTracker.list(counted, null);

    expect(received.size).toBeLessThanOrEqual(50);
    expect(list.issues).toHaveLength(received.size);
    expect(list.more).toBe(true);
    expect(new Set(list.issues.map((issue) => issue.site))).toEqual(
      new Set(['shop', 'ops', 'app']),
    );
  });

  it('receives no more than fifty from a server that hands over whole pages of five whatever it is asked for', async () => {
    const { read } = reader(
      ['SHOP', 'OPS', 'APP'].map((prefix, n) =>
        site({
          id: `cloud-${n + 1}`,
          name: prefix.toLowerCase(),
          issues: issuesOf(60, prefix),
        }),
      ),
      { page: 5 },
    );
    const received = new Set<string>();
    const wholePages = async (call: TrackerCall): Promise<unknown> => {
      const answer = (await read({
        ...call,
        args: { ...call.args, maxResults: 5 },
      })) as { issues?: { nodes: { key: string }[] } };
      answer.issues?.nodes.forEach(({ key }) => received.add(key));
      return answer;
    };

    const list = await jiraTracker.list(
      (call) =>
        call.tool.startsWith('search') ? wholePages(call) : read(call),
      null,
    );

    expect(received.size).toBeLessThanOrEqual(50);
    expect(list.issues).toHaveLength(received.size);
    expect(list.more).toBe(true);
  });

  it('fails when every site does, and says so when the sign-in sees none', async () => {
    const silent = reader([site({ refuses: 'app is not installed (403)' })]);
    await expect(jiraTracker.list(silent.read, null)).rejects.toMatchObject({
      code: 'TRACKER_REFUSED',
    });
    await expect(jiraTracker.list(reader([]).read, null)).rejects.toMatchObject(
      { code: 'TRACKER_NO_SITE' },
    );
  });

  it('never lets the words of a search become a condition', async () => {
    const { read, calls } = reader([site({ issues: issuesOf(2) })]);

    await jiraTracker.list(read, 'cart" OR project = "SECRET \\');

    expect(calls.at(-1)?.args.jql).toBe(
      'statusCategory != Done AND summary ~ "cart or project secret" ORDER BY updated DESC',
    );
    const before = calls.length;
    expect((await jiraTracker.list(read, '"" --')).issues).toEqual([]);
    expect(calls.slice(before).map(({ tool }) => tool)).toEqual([
      'getAccessibleAtlassianResources',
    ]);
  });

  it('brings what a person reads before taking one, and leaves out what the server dropped', async () => {
    const issues = [
      jiraIssue('SHOP-1', {
        labels: ['payments'],
        description: '![shot](/tmp/a.png)',
        assignee: null,
      }),
    ];
    const whole = reader([site({ issues })]);
    const bare = reader([site({ issues })], {
      drops: [
        'description',
        'priority',
        'issuetype',
        'duedate',
        'labels',
        'project',
        'assignee',
      ],
    });

    expect((await jiraTracker.list(whole.read, null)).issues[0]).toMatchObject({
      stage: 'todo',
      description: '! [shot] (/tmp/a.png)',
      priority: 'high',
      type: 'bug',
      labels: ['payments'],
      project: 'Shop',
      assignee: null,
      dueDate: null,
    });
    const [left] = (await jiraTracker.list(bare.read, null)).issues;
    expect(JSON.parse(JSON.stringify(left))).toEqual({
      id: 'cloud-1:10001',
      key: 'SHOP-1',
      url: 'https://acme.atlassian.net/browse/SHOP-1',
      title: 'Issue SHOP-1',
      status: { name: 'To Do', kind: 'open' },
      stage: 'todo',
      updatedAt: '2026-12-01T10:00:01.000Z',
      site: null,
      cut: false,
    });
  });

  it('opens the issue a link names on its own site only', async () => {
    const { read } = reader([
      site({ issues: issuesOf(2) }),
      site({ id: 'cloud-2', name: 'globex', issues: issuesOf(2) }),
    ]);

    const named = await jiraTracker.list(
      read,
      'https://globex.atlassian.net/browse/SHOP-2',
    );
    expect(named.issues.map(({ id }) => id)).toEqual(['cloud-2:10002']);
    expect((await jiraTracker.list(read, 'shop-2')).issues).toHaveLength(2);
    expect(
      (await jiraTracker.list(read, 'https://other.example/browse/SHOP-2'))
        .issues,
    ).toEqual([]);
  });
});

describe('one Jira issue', () => {
  it.each(['data', 'nodes', 'plain'] as const)(
    'reads the same whether it comes wrapped as %s',
    async (wraps) => {
      const { read } = reader([site({ issues: issuesOf(1) })], { wraps });

      const found = await jiraTracker.issues(read, ['cloud-1:10001']);

      expect(found.get('cloud-1:10001')).toMatchObject({
        key: 'SHOP-1',
        url: 'https://acme.atlassian.net/browse/SHOP-1',
        title: 'Issue SHOP-1',
        description: 'Text of SHOP-1',
        cut: false,
        type: 'bug',
        priority: 'high',
      });
    },
  );

  it('tells a dropped description from an empty one, so Refresh never wipes a card', async () => {
    const issues = [jiraIssue('SHOP-1', { description: null })];
    const empty = reader([site({ issues })]);
    const dropped = reader([site({ issues })], {
      drops: ['description', 'issuetype', 'priority', 'updated'],
    });

    expect(
      (await jiraTracker.issues(empty.read, ['cloud-1:10001'])).get(
        'cloud-1:10001',
      ),
    ).toMatchObject({ description: null });
    expect(
      (await jiraTracker.issues(dropped.read, ['cloud-1:10001'])).get(
        'cloud-1:10001',
      ),
    ).toMatchObject({
      description: undefined,
      type: undefined,
      priority: undefined,
      updatedAt: null,
    });
  });

  it('turns HTML and Atlassian documents into words and marks them shortened', async () => {
    const html = reader(
      [
        site({
          issues: [
            jiraIssue('SHOP-1', {
              description: '<p>One &amp; two</p><ul><li>three</li></ul>',
            }),
          ],
        }),
      ],
      { format: 'html' },
    );
    const adf = reader([
      site({
        issues: [
          jiraIssue('SHOP-1', {
            description: {
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'One & two' }],
                },
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'three' }],
                },
              ],
            },
          }),
        ],
      }),
    ]);

    for (const { read } of [html, adf]) {
      expect(
        (await jiraTracker.issues(read, ['cloud-1:10001'])).get(
          'cloud-1:10001',
        ),
      ).toMatchObject({ description: 'One & two\nthree', cut: true });
    }
  });

  it('tells an issue that is gone from a site that refused', async () => {
    const gone = { ...jiraIssue('SHOP-1'), gone: true };
    const { read } = reader([
      site({ issues: [gone] }),
      site({ id: 'cloud-2', name: 'globex', refuses: 'HTTP 429' }),
    ]);

    const found = await jiraTracker.issues(read, [
      'cloud-1:10001',
      'cloud-2:10001',
      'cloud-9:10001',
    ]);

    expect(found.get('cloud-1:10001')).toBe('missing');
    expect(found.get('cloud-2:10001')).toMatchObject({
      code: 'TRACKER_BUSY',
    });
    expect(found.get('cloud-9:10001')).toBe('missing');
  });
});
