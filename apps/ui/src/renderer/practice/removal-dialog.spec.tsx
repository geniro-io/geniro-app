// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_PRACTICE } from '../../shared/contracts';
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
  overlays: [{ slug: 'sample-team', teamName: TEAM }],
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
  overlays: [],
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
}: {
  controller: PracticeController;
}): React.JSX.Element {
  const removal = useSampleRemoval(controller);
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

async function open(controller: PracticeController): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => {
    root.render(<Harness controller={controller} />);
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
        'Its board and 3 cards, a saved setup, a team rule',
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
      overlays: [],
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

  it('names a board with no cards, and a single card', () => {
    expect(
      removalBlocks({
        ...LEFT,
        project: { id: 'p', name: 'Shop', cards: 0 },
      })[0]?.line,
    ).toBe('Its board');
    expect(
      removalBlocks({
        ...LEFT,
        project: { id: 'p', name: 'Shop', cards: 1 },
      })[0]?.line,
    ).toBe('Its board and 1 card');
  });
});

describe('useSampleRemoval', () => {
  it('opens on the blocks, with nothing removed yet, and shows the details of a block on a press', async () => {
    const controller = controllerWith(FULL, async () => ({ kind: 'removed' }));
    await open(controller);

    expect(title()).toBe('Remove sample items?');
    expect(states()).toEqual({
      project: 'pending',
      team: 'pending',
      threads: 'pending',
      folder: 'pending',
    });
    expect(document.body.textContent).toContain('Can’t be undone');
    const project = block('project');
    const toggle = project.querySelector('button[aria-expanded]')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await click(toggle as HTMLElement);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(
      [
        ...project.querySelectorAll(
          '[data-slot="practice-removal-details"] li',
        ),
      ].map((item) => item.textContent),
    ).toEqual([
      'Board3 cards',
      'Saved setup “Quick fix”',
      `Rule for “${TEAM}” in this project`,
    ]);
    expect(controller.remove).not.toHaveBeenCalled();
  });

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
      for (const step of ['configs', 'overlays', 'project'] as const) {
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

  it('shows a failure once, on the block that failed, says the rest is removed and tries again with what is left', async () => {
    const controller = controllerWith(FULL, async (_plan, progress) => {
      for (const step of [
        'configs',
        'overlays',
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

    await click(button(document.body, 'Remove sample items'));

    expect(title()).toBe('The sample folder was not removed');
    expect(states()).toEqual({
      project: 'done',
      team: 'done',
      threads: 'done',
      folder: 'failed',
    });
    expect(
      document.querySelector('[data-slot="practice-removal-lead"]')
        ?.textContent,
    ).toBe('Everything else is removed. Only the folder is left.');
    const errors = document.querySelectorAll('[role="alert"]');
    expect(errors).toHaveLength(1);
    expect(block('folder').textContent).toContain(
      'The sample folder could not be removed.',
    );
    expect(
      container.querySelector('[data-testid="caller-error"]')?.textContent,
    ).toBe('');

    controller.remove.mockImplementationOnce(async () => ({ kind: 'removed' }));
    await click(button(document.body, 'Try again'));
    expect(controller.remove).toHaveBeenLastCalledWith(LEFT, expect.anything());
  });

  it('leaves the error to the place it was pressed from once the failed dialog is closed', async () => {
    const controller = controllerWith(FULL, async () => ({
      kind: 'failed',
      step: 'folder',
      plan: LEFT,
      error: 'The sample folder could not be removed.',
    }));
    const container = await open(controller);
    await click(button(document.body, 'Remove sample items'));

    await click(button(document.body, 'Close'));

    expect(document.querySelector('[data-slot="practice-removal"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="caller-error"]')?.textContent,
    ).toBe('The sample folder could not be removed.');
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

    await click(button(document.body, 'Remove sample items'));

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

  it('keeps a team another project uses and offers nothing when it is all that is left', async () => {
    await open(
      controllerWith(
        { ...LEFT_EMPTY, team: { ...FULL.team!, keptForOtherProjects: true } },
        async () => ({ kind: 'removed' }),
      ),
    );

    expect(states()).toEqual({ team: 'stays' });
    expect(document.body.textContent).toContain(
      'Everything the practice made is in use, so it stays.',
    );
    expect(button(document.body, 'Remove sample items').disabled).toBe(true);
  });

  it('cuts a long project name to one line and keeps it whole in its tooltip', async () => {
    const name = 'A very long sample project name '.repeat(4).trim();
    await open(
      controllerWith(
        { ...LEFT_EMPTY, project: { id: 'p', name, cards: 12 } },
        async () => ({ kind: 'removed' }),
      ),
    );

    const shown = block('project').querySelector(
      '[data-slot="practice-removal-name"]',
    )!;
    expect(shown.classList).toContain('truncate');
    expect(shown.getAttribute('title')).toBe(name);
  });
});

const LEFT_EMPTY: RemovalPlan = { ...LEFT, folder: null };
