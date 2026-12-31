// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pluginBlock, pluginPart } from '../__fixtures__/plugin-blocks';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { pullRequestResult } from '../__fixtures__/pull-request-follows';
import { threadInspectorProps } from '../__fixtures__/thread-inspector';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import type { ShellRun } from './shell-activity';
import type { AgentTaskRow } from './task-payload';
import {
  PlaceFacts,
  repositoryOf,
  ThreadDetails,
  type ThreadDetailsProps,
} from './thread-details';
import { TaskOpenContext } from './thread-title';
import { ThreadUiMemoryContext } from './thread-ui-memory';
import type { ChangesReading } from './use-changes-source';
import { PluginRuns } from './use-plugin-runs';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mount = mountIntoDocument();

beforeEach(() => {
  window.geniro = createPreloadStub({});
});

afterEach(() => {
  localStorage.clear();
  delete (window as { geniro?: unknown }).geniro;
});

const PLACE: ThreadDetailsProps['place'] = {
  cwd: '/work/trees/42',
  worktreeOf: '/work/atlas-web',
  project: null,
  workplace: 'worktree',
};

const shell = (id: string, command: string): ShellRun => ({
  id,
  command,
  description: null,
  background: true,
  handle: null,
  status: 'running',
  exitCode: null,
  startedAt: new Date(Date.now() - 5_000).toISOString(),
  agentId: null,
  callId: null,
  launchSeq: null,
  trackedSeq: null,
});

const step = (id: string, status: AgentTaskRow['status']): AgentTaskRow => ({
  id,
  title: `Step ${id}`,
  status,
  activeForm: null,
});

const CHANGED: ChangesReading = {
  summary: { files: 3, added: 40, removed: 2 },
  partial: false,
  approximate: false,
  note: null,
  parts: [],
  merged: null,
  pullRequests: 0,
  folders: 1,
  noun: 'file',
};

const props = (over: Partial<ThreadDetailsProps> = {}): ThreadDetailsProps => ({
  ...threadInspectorProps().details,
  onOpen: vi.fn(),
  stepsOpen: true,
  pullRequests: [],
  pages: 0,
  agents: 'Claude',
  helpers: null,
  notes: null,
  commands: [],
  watching: 0,
  messages: 0,
  agentSettings: null,
  connections: null,
  plugins: [],
  ...over,
});

const render = (over: Partial<ThreadDetailsProps> = {}): HTMLElement =>
  mount(
    <ThreadUiMemoryContext.Provider value="r1">
      <TaskOpenContext.Provider value={vi.fn()}>
        <ThreadDetails {...props(over)} />
      </TaskOpenContext.Provider>
    </ThreadUiMemoryContext.Provider>,
  );

const row = (el: HTMLElement, slot: string): HTMLElement | null =>
  el.querySelector(`[data-slot="${slot}"]`);

const rowNames = (el: HTMLElement): string[] =>
  [...el.querySelectorAll('[data-slot^="details-"]')]
    .map((each) => each.getAttribute('data-slot')!)
    .filter((slot) => slot !== 'details-group');

const EVERYTHING: Partial<ThreadDetailsProps> = {
  steps: {
    done: 0,
    total: 1,
    tasks: [step('1', 'pending')],
    live: false,
  },
  changes: { ...props().changes, reading: CHANGED },
  pullRequests: [pullRequestResult()],
  pages: 2,
  card: { projectId: 'p1', taskId: 't1', identifier: 'AT-7' },
  scheduleId: 'nightly',
  startedWith: 'Nightly script',
  startedFrom: 'slack',
  helpers: '3 · 1 running',
  commands: [shell('s1', 'pnpm dev')],
  watching: 1,
  connections: { value: '3 on', onOpen: vi.fn() },
  place: PLACE,
  plugins: [
    pluginPart({
      blocks: [pluginBlock({ name: 'Deploys' })],
      runs: new PluginRuns({ runId: 'r1' }, true),
    }),
  ],
};

describe('ThreadDetails', () => {
  it('holds only what every chat has while nothing was made, and states what there is of each', () => {
    const el = render();

    expect(rowNames(el)).toEqual([
      'details-agents',
      'details-goals',
      'details-history',
      'details-notes',
      'details-time-and-cost',
    ]);
    expect(row(el, 'details-goals')!.textContent).toBe('GoalsNone');
    expect(row(el, 'details-time-and-cost')!.textContent).toBe(
      'Time and costNothing yet',
    );
  });

  it('keeps one order however much there is, a new row only joining it', () => {
    const everything = rowNames(render(EVERYTHING));

    expect(everything).toEqual([
      'details-steps',
      'details-changes',
      'details-pulls',
      'details-pages',
      'details-task',
      'details-schedule',
      'details-started-with',
      'details-source',
      'details-agents',
      'details-helpers',
      'details-goals',
      'details-history',
      'details-notes',
      'details-commands',
      'details-watching',
      'details-connections',
      'details-time-and-cost',
      'details-place',
      'details-plugin',
    ]);
    expect(row(render(EVERYTHING), 'details-source')!.textContent).toBe(
      'Started fromSlack',
    );
    const bare = rowNames(render());
    expect(everything.filter((slot) => bare.includes(slot))).toEqual(bare);
  });

  it('opens each row’s own page', () => {
    const onOpen = vi.fn();
    const onOpenTimeAndCost = vi.fn();
    const onOpenChanges = vi.fn();
    const el = render({
      ...EVERYTHING,
      messages: 2,
      changes: { ...props().changes, reading: CHANGED, onOpen: onOpenChanges },
      pullRequests: [
        pullRequestResult(),
        pullRequestResult({ state: 'merged' }),
      ],
      onOpen,
      onOpenTimeAndCost,
    });
    const press = (slot: string): void => {
      act(() => row(el, slot)!.click());
    };

    for (const slot of [
      'pulls',
      'pages',
      'agents',
      'helpers',
      'goals',
      'history',
      'notes',
      'commands',
      'watching',
      'messages',
      'place',
    ]) {
      press(`details-${slot}`);
      expect(onOpen).toHaveBeenLastCalledWith(slot);
    }
    press('details-changes');
    expect(onOpenChanges).toHaveBeenCalledTimes(1);
    press('details-time-and-cost');
    expect(onOpenTimeAndCost).toHaveBeenCalledTimes(1);
  });

  it('leads straight to the only pull request, and to the schedule’s page', () => {
    const el = render(EVERYTHING);

    expect(row(el, 'details-pulls')!.querySelector('a')!.href).toBe(
      pullRequestResult().ref.url,
    );
    expect(
      row(el, 'details-schedule')!.querySelector('a')!.getAttribute('href'),
    ).toBe('#/scheduled/nightly');
  });

  it('draws the steps still to do open, the rest behind a press; on a phone one row', () => {
    const steps = {
      done: 1,
      total: 8,
      live: true,
      tasks: [
        step('0', 'completed'),
        ...['1', '2', '3', '4', '5', '6', '7'].map((id) => step(id, 'pending')),
      ],
    };
    const open = row(render({ steps }), 'details-steps')!;

    expect(open.querySelectorAll('li')).toHaveLength(5);
    expect(open.textContent).not.toContain('Step 0');
    expect(row(open, 'details-steps-rest')!.textContent).toBe(
      '2 more · 1 finished',
    );

    const phone = row(render({ steps, stepsOpen: false }), 'details-steps')!;
    expect(phone.textContent).toBe('Steps1 of 8');
  });

  it('says a review waits, over the figures of the changes', () => {
    const el = render({
      changes: { ...props().changes, reading: CHANGED, reviewWaiting: true },
    });

    expect(row(el, 'details-changes')!.textContent).toContain('Review waiting');
  });

  it('says the total is unknown, in words that fit the row, while a folder is unread and files may count twice', () => {
    const el = mount(
      <ThreadDetails
        {...props({
          changes: {
            ...props().changes,
            reading: {
              ...CHANGED,
              partial: true,
              approximate: true,
              note: 'Git gave no answer about large.',
            },
          },
        })}
      />,
    );

    expect(row(el, 'details-changes')!.textContent).toBe(
      'ChangesTotal unknown',
    );
    expect(row(el, 'details-changes')!.title).toContain('about large');
  });

  it('says the time and cost', () => {
    const button = row(
      render({
        metrics: {
          ...props().metrics,
          settledMs: 252_000,
          turnCount: 6,
          costUsd: 1.25,
          costedTurns: 6,
        },
      }),
      'details-time-and-cost',
    )!;

    expect(button.textContent).toContain('4m 12s · $1.25');
    expect(button.title).toBe('Worked 4m 12s · 6 turns\nCost $1.25');
  });
});

describe('the place of a chat', () => {
  const settle = (): Promise<void> => act(async () => Promise.resolve());

  beforeEach(() => {
    window.geniro = createPreloadStub({
      getGitInfo: () =>
        Promise.resolve({
          isRepo: true,
          branch: 'fix/login',
          branches: [],
          dirty: false,
          worktrees: [],
          worktreeOf: '/work/atlas-web',
        }),
    });
  });

  it('is named by the repository a task works for, with its branch, not by the worktree’s folder', async () => {
    const el = render({ place: PLACE });
    await settle();

    expect(row(el, 'details-place')!.textContent).toBe('atlas-webfix/login');
  });

  it("says how a server's card chat works, and names its repository by this Mac's folder", async () => {
    const machine = {
      id: 'm1',
      name: 'dev-server',
      heardAt: '2026-01-01T00:00:00.000Z',
      gone: false,
      folder: '/Users/me/atlas-web',
      brought: null,
    };
    const el = mount(
      <PlaceFacts
        place={{
          cwd: '/srv/trees/42',
          worktreeOf: repositoryOf(machine, true, null),
          project: { name: 'atlas-web', color: null },
          workplace: 'machine',
          machine,
        }}
      />,
    );
    await settle();

    const facts = [...el.querySelectorAll('li')].map((fact) =>
      [...fact.children].slice(1).map((part) => part.textContent),
    );
    expect(facts).toContainEqual(['Runs on', 'dev-server']);
    expect(facts).toContainEqual(['Works', 'On a server']);
    expect(facts).toContainEqual(['Repository', '/Users/me/atlas-web']);
    expect(repositoryOf(machine, false, null)).toBeNull();
    expect(repositoryOf(null, true, '/work/atlas-web')).toBe('/work/atlas-web');
  });

  it('has no row in a chat with neither a folder nor a project', () => {
    const el = render({ place: { ...PLACE, cwd: null, worktreeOf: null } });

    expect(row(el, 'details-place')).toBeNull();
  });

  it('is told fact by fact on its page', async () => {
    const el = mount(<PlaceFacts place={PLACE} />);
    await settle();

    const facts = [...el.querySelectorAll('li')].map((fact) =>
      [...fact.children].slice(1).map((part) => part.textContent),
    );
    expect(facts).toContainEqual(['Folder', '/work/trees/42']);
    expect(facts).toContainEqual(['Branch', 'fix/login']);
    expect(facts).toContainEqual(['Repository', '/work/atlas-web']);
  });
});
