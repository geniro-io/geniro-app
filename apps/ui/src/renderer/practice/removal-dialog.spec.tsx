// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_PRACTICE } from '../../shared/contracts';
import { expectAskedAnew, pastDoubleTap } from '../__tests__/changed-question';
import { removalBlocks, useSampleRemoval } from './removal-dialog';
import type { RemovalPlan } from './sample-items';
import type {
  PracticeController,
  RemovalOutcome,
  RemovalProgress,
} from './use-practice';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const TEAM = 'Plan, build, review (sample)';

const FULL: RemovalPlan = {
  projectTeams: [{ slug: 'shop-team', name: 'Shop team' }],
  team: { slug: 'sample-team', name: TEAM, keptForOtherProjects: false },
  threads: [
    { id: 'r1', title: 'Fix the login bug' },
    { id: 'r2', title: 'Add a dark mode toggle' },
    { id: 'r3', title: 'Write release notes' },
  ],
  groups: [{ id: 'g1', name: 'Billing', keptForRealThreads: false }],
  project: { id: 'p1', name: 'Shop website (sample)', cards: 3 },
  configs: [{ id: 'c1', name: 'Quick fix' }],
  folder: {
    path: '/Users/me/Library/Geniro/practice/shop-website',
    keptForRealThreads: false,
    keptForRealProject: false,
  },
};

const LEFT: RemovalPlan = {
  projectTeams: [],
  team: null,
  threads: [],
  groups: [],
  project: null,
  configs: [],
  folder: FULL.folder,
};

type Remove = (
  plan: RemovalPlan,
  progress?: RemovalProgress,
) => Promise<RemovalOutcome>;

function controllerWith(plan: RemovalPlan, remove: Remove) {
  return {
    practice: { ...DEFAULT_PRACTICE, startedAt: 'now' },
    sampleItems: { runIds: new Set<string>(), projectId: null, teamSlug: null },
    sampleProject: null,
    sampleProjectMissing: false,
    sampleTeamName: null,
    projectPreset: null,
    reward: null,
    busy: null,
    error: null,
    start: vi.fn(),
    setHidden: vi.fn(),
    setChipRemoved: vi.fn(),
    markOfferShown: vi.fn(),
    skip: vi.fn(),
    undoSkip: vi.fn(),
    keep: vi.fn(),
    planRemoval: vi.fn(async () => plan),
    remove: vi.fn(remove),
  } satisfies PracticeController;
}

function Harness({
  controller,
  onRestart,
}: {
  controller: PracticeController;
  onRestart?: () => void;
}): React.JSX.Element {
  const removal = useSampleRemoval(controller, onRestart);
  return (
    <div>
      <button type="button" onClick={removal.ask}>
        Ask
      </button>
      <p data-testid="caller-error">{removal.error}</p>
      {removal.dialog}
    </div>
  );
}

let mounted: { root: Root; container: HTMLElement }[] = [];

afterEach(() => {
  for (const { root, container } of mounted) {
    act(() => root.unmount());
    container.remove();
  }
  mounted = [];
});

async function open(
  controller: PracticeController,
  onRestart?: () => void,
): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => {
    root.render(<Harness controller={controller} onRestart={onRestart} />);
  });
  await click(button(container, 'Ask'));
  return container;
}

function button(scope: ParentNode, text: string): HTMLButtonElement {
  const found = [...scope.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === text,
  );
  if (!found) {
    throw new Error(`button not found: ${text}`);
  }
  return found;
}

async function click(target: HTMLElement): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

function block(id: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    `[data-slot="practice-removal-block"][data-block="${id}"]`,
  );
  if (!found) {
    throw new Error(`block not found: ${id}`);
  }
  return found;
}

function states(): Record<string, string | undefined> {
  return Object.fromEntries(
    [
      ...document.querySelectorAll<HTMLElement>(
        '[data-slot="practice-removal-block"]',
      ),
    ].map((item): [string, string | undefined] => [
      item.dataset.block ?? '',
      item.dataset.state,
    ]),
  );
}

function title(): string | null | undefined {
  return document.querySelector('[data-slot="dialog-title"]')?.textContent;
}

describe('removalBlocks', () => {
  it('groups the plan into the project, the team, the threads and the folder, each with one line', () => {
    expect(
      removalBlocks(FULL).map((view) => [view.id, view.name, view.line]),
    ).toEqual([
      [
        'project',
        'Shop website (sample)',
        'Its board and 3 cards, a saved setup, a team of its own',
      ],
      ['team', TEAM, 'Made by the practice for step 6'],
      ['threads', '3 sample threads', 'and the group “Billing”'],
      ['folder', 'Sample folder', '…/practice/shop-website'],
    ]);
  });

  it('says why a team, a group and a folder stay', () => {
    const views = removalBlocks({
      ...FULL,
      project: null,
      configs: [],
      projectTeams: [],
      team: { ...FULL.team!, keptForOtherProjects: true },
      groups: [{ id: 'g1', name: 'Billing', keptForRealThreads: true }],
      folder: { ...FULL.folder!, keptForRealThreads: true },
    });

    expect(views.map((view) => [view.id, view.line, view.stays])).toEqual([
      ['team', 'One of your projects uses it', true],
      ['threads', 'The group “Billing” stays: it holds your threads', false],
      ['folder', 'One of your threads works in it', true],
    ]);
  });
});

describe('useSampleRemoval', () => {
  it('ticks the blocks off in the order the removal reports, holds them, then closes', async () => {
    let finish: (outcome: RemovalOutcome) => void = () => undefined;
    let progress: RemovalProgress = {};
    const controller = controllerWith(FULL, (_plan, given) => {
      progress = given ?? {};
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    await open(controller);

    await click(button(document.body, 'Remove sample items'));
    expect(controller.remove).toHaveBeenCalledWith(FULL, expect.anything());
    expect(title()).toBe('Removing sample items…');

    await act(async () => {
      progress.onStep?.('configs', 'running');
    });
    expect(states().project).toBe('running');
    await act(async () => {
      for (const step of ['configs', 'project-teams', 'project'] as const) {
        progress.onStep?.(step, 'done');
      }
      progress.onStep?.('team', 'running');
    });
    expect(states()).toEqual({
      project: 'done',
      team: 'running',
      threads: 'pending',
      folder: 'pending',
    });
    await act(async () => {
      for (const step of ['team', 'threads', 'groups', 'folder'] as const) {
        progress.onStep?.(step, 'done');
      }
      progress.onRemoved?.();
    });
    expect(title()).toBe('Sample items removed');
    expect(Object.values(states())).toEqual(['done', 'done', 'done', 'done']);
    expect(document.body.textContent).not.toContain('Cancel');

    await act(async () => finish({ kind: 'removed' }));
    expect(document.querySelector('[data-slot="practice-removal"]')).toBeNull();
  });

  it('shows a failure once, in the place of the lead line, marks the block that failed and tries again with what is left', async () => {
    const controller = controllerWith(FULL, async (_plan, progress) => {
      for (const step of [
        'configs',
        'project-teams',
        'project',
        'team',
        'threads',
        'groups',
      ] as const) {
        progress?.onStep?.(step, 'done');
      }
      progress?.onStep?.('folder', 'failed');
      return {
        kind: 'failed',
        step: 'folder',
        plan: LEFT,
        error: 'The sample folder could not be removed.',
      };
    });
    const container = await open(controller);
    const above = (): Element[] => [
      ...document.querySelectorAll('[data-slot="practice-removal"] > :not(ul)'),
    ];
    expect(above()).toHaveLength(1);
    const room = /(?:^| )h-\[\d+px\]/;
    expect(above()[0]?.className).toMatch(room);

    await click(button(document.body, 'Remove sample items'));

    expect(title()).toBe('The sample folder was not removed');
    expect(above()).toHaveLength(1);
    expect(above()[0]?.className).toMatch(room);
    expect(states()).toEqual({
      project: 'done',
      team: 'done',
      threads: 'done',
      folder: 'failed',
    });
    const errors = document.querySelectorAll('[role="alert"]');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBe(above()[0]);
    expect(errors[0]?.textContent).toBe(
      'The sample folder could not be removed.',
    );
    expect(block('folder').textContent).toContain('Not removed');
    expect(
      container.querySelector('[data-testid="caller-error"]')?.textContent,
    ).toBe('');

    await pastDoubleTap();
    controller.remove.mockImplementationOnce(async () => ({ kind: 'removed' }));
    await click(button(document.body, 'Try again'));
    expect(controller.remove).toHaveBeenLastCalledWith(LEFT, expect.anything());
  });

  it('keeps room in both buttons for the names they take before and after a failure', async () => {
    const names = (text: string): (string | undefined)[] => {
      const label = button(document.body, text).querySelector<HTMLElement>(
        '[data-other]',
      );
      return [label?.textContent ?? undefined, label?.dataset.other].sort();
    };
    await open(
      controllerWith(FULL, async () => ({
        kind: 'failed',
        step: 'project',
        plan: FULL,
        error: 'busy',
      })),
      vi.fn(),
    );
    const cancel = names('Cancel');
    const confirm = names('Remove and start');
    const padding = (text: string): string[] =>
      button(document.body, text).className.match(/(?:^| )px-\S+/g) ?? [];
    const confirmPadding = padding('Remove and start');
    expect(cancel).toEqual(['Cancel', 'Close']);
    expect(confirm).toEqual(['Remove and start', 'Try again']);

    await click(button(document.body, 'Remove and start'));

    expect(names('Close')).toEqual(cancel);
    expect(names('Try again')).toEqual(confirm);
    expect(confirmPadding).toHaveLength(1);
    expect(padding('Try again')).toEqual(confirmPadding);
  });

  it('shows the new list and removes nothing when a project took the team while the dialog was open', async () => {
    const taken: RemovalPlan = {
      ...FULL,
      team: { ...FULL.team!, keptForOtherProjects: true },
    };
    const controller = controllerWith(FULL, async () => ({
      kind: 'changed',
      plan: taken,
      changed: ['team'],
    }));
    await open(controller);

    act(() => button(document.body, 'Remove sample items').focus());
    await click(button(document.body, 'Remove sample items'));

    await expectAskedAnew(button(document.body, 'Remove sample items'));
    expect(controller.remove).toHaveBeenCalledOnce();
    expect(title()).toBe('Remove sample items?');
    expect(
      document.querySelector('[data-slot="practice-removal-changed"]')
        ?.textContent,
    ).toContain('The list changed while it was open');
    const team = block('team');
    expect(team.dataset.changed).toBe('true');
    expect(team.dataset.state).toBe('stays');
    expect(
      team.querySelector('[data-slot="practice-removal-stays"]')?.textContent,
    ).toBe('Stays');
    expect(
      team.querySelector('[data-slot="practice-removal-line"]')?.textContent,
    ).toBe('One of your projects uses it');
    expect(team.textContent?.match(/Stays/g)).toHaveLength(1);

    await pastDoubleTap();
    controller.remove.mockImplementationOnce(async () => ({ kind: 'removed' }));
    await click(button(document.body, 'Remove sample items'));
    expect(controller.remove).toHaveBeenLastCalledWith(
      taken,
      expect.anything(),
    );
  });

  it('offers nothing to remove when nothing the practice made is left', async () => {
    await open(controllerWith(LEFT_EMPTY, async () => ({ kind: 'removed' })));

    expect(document.body.textContent).toContain(
      'Nothing the practice made is left.',
    );
    expect(button(document.body, 'Remove sample items').disabled).toBe(true);
  });
});

describe('useSampleRemoval before a new practice', () => {
  it('removes the old items first, then starts', async () => {
    const onRestart = vi.fn();
    let finish: (outcome: RemovalOutcome) => void = () => undefined;
    const controller = controllerWith(
      FULL,
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await open(controller, onRestart);

    expect(title()).toBe('Remove the old sample items first?');
    await click(button(document.body, 'Remove and start'));
    expect(controller.remove).toHaveBeenCalledWith(FULL, expect.anything());
    expect(onRestart).not.toHaveBeenCalled();

    await act(async () => finish({ kind: 'removed' }));
    expect(onRestart).toHaveBeenCalledOnce();
    expect(title()).toBeUndefined();
  });

  it('starts and removes nothing on Keep them and start', async () => {
    const onRestart = vi.fn();
    const controller = controllerWith(FULL, async () => ({ kind: 'removed' }));
    await open(controller, onRestart);

    await click(button(document.body, 'Keep them and start'));

    expect(onRestart).toHaveBeenCalledOnce();
    expect(controller.remove).not.toHaveBeenCalled();
  });

  it('starts nothing on Cancel', async () => {
    const onRestart = vi.fn();
    const controller = controllerWith(FULL, async () => ({ kind: 'removed' }));
    await open(controller, onRestart);

    await click(button(document.body, 'Cancel'));

    expect(onRestart).not.toHaveBeenCalled();
    expect(controller.remove).not.toHaveBeenCalled();
    expect(title()).toBeUndefined();
  });

  it('starts at once when only the sample folder is left', async () => {
    const onlyFolder = vi.fn();
    await open(
      controllerWith(LEFT, async () => ({ kind: 'removed' })),
      onlyFolder,
    );
    expect(onlyFolder).toHaveBeenCalledOnce();
  });

  it('starts nothing when the list cannot be read, says so and reads it again on Try again', async () => {
    const onRestart = vi.fn();
    const controller = controllerWith(FULL, async () => ({ kind: 'removed' }));
    controller.planRemoval.mockRejectedValueOnce(new Error('daemon busy'));
    await open(controller, onRestart);

    expect(title()).toBe('The old sample items could not be checked');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      'daemon busy',
    );
    expect(onRestart).not.toHaveBeenCalled();

    await click(button(document.body, 'Try again'));

    expect(title()).toBe('Remove the old sample items first?');
    expect(onRestart).not.toHaveBeenCalled();
    expect(controller.remove).not.toHaveBeenCalled();
  });

  it('leaves the last practice as it was when the unread list is cancelled', async () => {
    const onRestart = vi.fn();
    const controller = controllerWith(FULL, async () => ({ kind: 'removed' }));
    controller.planRemoval.mockRejectedValueOnce(new Error('daemon busy'));
    await open(controller, onRestart);

    await click(button(document.body, 'Cancel'));

    expect(title()).toBeUndefined();
    expect(onRestart).not.toHaveBeenCalled();
    expect(controller.planRemoval).toHaveBeenCalledOnce();
  });
});

const LEFT_EMPTY: RemovalPlan = { ...LEFT, folder: null };
