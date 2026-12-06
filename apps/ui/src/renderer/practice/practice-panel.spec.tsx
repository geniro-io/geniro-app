// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_PRACTICE,
  type PracticeProgress,
} from '../../shared/contracts';
import {
  PracticeColumn,
  PracticePhoneBar,
  PracticeTitleChip,
} from './practice-panel';
import type { RemovalPlan } from './sample-items';
import type {
  PracticeController,
  PracticeReward,
  RemovalOutcome,
} from './use-practice';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const PLAN: RemovalPlan = {
  overlays: [],
  team: null,
  threads: [{ id: 'r1', title: 'Fix the login bug' }],
  groups: [{ id: 'g1', name: 'Billing', keptForRealThreads: true }],
  project: null,
  configs: [],
  folder: null,
};

function controllerOf(
  steps: PracticeProgress['steps'],
  reward: PracticeReward | null = null,
  plan: RemovalPlan = PLAN,
) {
  return {
    practice: { ...DEFAULT_PRACTICE, startedAt: 'now', steps },
    sampleItems: { runIds: new Set<string>(), projectId: null, teamSlug: null },
    sampleProject: null,
    sampleTeamName: null,
    projectPreset: null,
    reward,
    busy: null,
    error: null,
    start: vi.fn(),
    setHidden: vi.fn(),
    skip: vi.fn(),
    undoSkip: vi.fn(),
    keep: vi.fn(),
    planRemoval: vi.fn(async () => plan),
    remove: vi.fn(async (): Promise<RemovalOutcome> => ({ removed: true })),
  } satisfies PracticeController;
}

let mounted: { root: Root; container: HTMLElement }[] = [];

async function mount(ui: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => {
    root.render(ui);
  });
  return container;
}

afterEach(() => {
  for (const { root, container } of mounted) {
    act(() => root.unmount());
    container.remove();
  }
  mounted = [];
});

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

describe('PracticeColumn', () => {
  it('opens the current step with its sentence, example and two buttons', async () => {
    const controller = controllerOf({ pin: 'done' });
    const container = await mount(
      <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
    );

    expect(container.textContent).toContain('Practice');
    expect(
      container.querySelector('[data-slot="practice-progress"]')?.textContent,
    ).toBe('1 of 7 done · about 6 min left');
    const current = container.querySelector('[aria-current="step"]')!;
    expect((current as HTMLElement).dataset.step).toBe('color');
    expect(current.textContent).toContain(
      'Colour threads to spot them at a glance.',
    );
    expect(current.textContent).toContain('Example ·');
    expect(button(current as HTMLElement, 'Show me')).toBeTruthy();
    expect(button(current as HTMLElement, 'Skip')).toBeTruthy();
    expect(
      container.querySelector('[data-step="group"]')?.textContent,
    ).not.toContain('Example ·');
  });

  it('shows the current step as a violet card with its own bar', async () => {
    const container = await mount(
      <PracticeColumn controller={controllerOf({})} onShowMe={vi.fn()} />,
    );

    const current = container.querySelector('[aria-current="step"]')!;
    expect(current.classList).toContain('practice-next-fill');
    expect(
      current.querySelector('[data-slot="attention-bar"]')?.classList,
    ).toContain('bg-violet');
    expect(current.textContent).toContain('Next step · 1 of 7');
  });

  it('points at the step on Show me and marks nothing done', async () => {
    const controller = controllerOf({});
    const onShowMe = vi.fn();
    const container = await mount(
      <PracticeColumn controller={controller} onShowMe={onShowMe} />,
    );

    await click(button(container, 'Show me'));

    expect(onShowMe).toHaveBeenCalledWith('pin');
    expect(controller.skip).not.toHaveBeenCalled();
    expect(controller.undoSkip).not.toHaveBeenCalled();
    expect(controller.keep).not.toHaveBeenCalled();
    expect(
      container.querySelector('[data-step="pin"]')?.getAttribute('data-state'),
    ).toBe('open');
  });

  it('skips the current step on Skip', async () => {
    const controller = controllerOf({});
    const container = await mount(
      <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
    );

    await click(button(container, 'Skip'));

    expect(controller.skip).toHaveBeenCalledExactlyOnceWith('pin');
    expect(controller.undoSkip).not.toHaveBeenCalled();
  });

  it('offers Do it on a skipped step and takes the skip back', async () => {
    const controller = controllerOf({ pin: 'skipped' });
    const container = await mount(
      <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
    );

    await click(button(container, 'Do it'));

    expect(controller.undoSkip).toHaveBeenCalledExactlyOnceWith('pin');
    expect(controller.skip).not.toHaveBeenCalled();
  });

  it("shows a rewarded step's result line", async () => {
    const controller = controllerOf({ pin: 'done' }, { step: 'pin', key: 1 });
    const container = await mount(
      <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
    );

    expect(
      container.querySelector('[data-slot="practice-result"]')?.textContent,
    ).toBe('Pinned. It stays first in its group.');
    const plus = container.querySelector('[data-slot="practice-plus"]');
    expect(plus?.parentElement?.textContent).toBe('Practice+1');
    expect(plus?.closest('[data-slot="practice-ring"]')).toBeNull();
  });

  it('shows no end section while a step is open', async () => {
    const container = await mount(
      <PracticeColumn controller={controllerOf({})} onShowMe={vi.fn()} />,
    );

    expect(container.querySelector('[data-slot="practice-end"]')).toBeNull();
  });

  describe('when every step is done or skipped', () => {
    const settled = {
      pin: 'done',
      color: 'skipped',
      group: 'done',
      project: 'done',
      config: 'skipped',
      team: 'done',
      rule: 'skipped',
    } as const;

    it('keeps the sample items on Keep them', async () => {
      const controller = controllerOf(settled);
      const container = await mount(
        <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
      );

      expect(
        container.querySelector('[data-slot="practice-progress"]')?.textContent,
      ).toBe('All steps done');
      await click(button(container, 'Keep them'));

      expect(controller.keep).toHaveBeenCalledOnce();
      expect(controller.remove).not.toHaveBeenCalled();
    });

    it('lists what goes, with no tooltip on its button, before Remove removes exactly that plan', async () => {
      const controller = controllerOf(settled);
      const container = await mount(
        <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
      );

      const removeButton = button(container, 'Remove sample items');
      expect(removeButton.hasAttribute('title')).toBe(false);
      await click(removeButton);
      expect(controller.planRemoval).toHaveBeenCalledOnce();
      expect(controller.remove).not.toHaveBeenCalled();

      const list = document.querySelector(
        '[data-slot="practice-removal-list"]',
      )!;
      expect(
        [...list.querySelectorAll('li')].map((item) => item.textContent),
      ).toEqual([
        'Sample thread “Fix the login bug”',
        'Group “Billing” stays: it holds your own threads',
      ]);

      await click(button(document.body, 'Remove'));
      expect(controller.remove).toHaveBeenCalledExactlyOnceWith(PLAN);
    });

    it('lists only what is left once a removal fails part way', async () => {
      const controller = controllerOf(settled);
      controller.remove.mockResolvedValueOnce({
        removed: false,
        plan: {
          overlays: [],
          team: null,
          threads: [],
          groups: [],
          project: null,
          configs: [],
          folder: {
            path: '/practice',
            keptForRealThreads: false,
            keptForRealProject: false,
          },
        },
      });
      const container = await mount(
        <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
      );

      await click(button(container, 'Remove sample items'));
      await click(button(document.body, 'Remove'));

      const list = document.querySelector(
        '[data-slot="practice-removal-list"]',
      )!;
      expect(
        [...list.querySelectorAll('li')].map((item) => item.textContent),
      ).toEqual(['The sample folder']);
    });
  });
});

describe('PracticeTitleChip', () => {
  it('reads the progress and shows the hidden practice on a press', async () => {
    const controller = controllerOf({ pin: 'done' });
    const container = await mount(
      <PracticeTitleChip controller={controller} />,
    );

    const chip = container.querySelector<HTMLButtonElement>(
      '[data-slot="practice-title-chip"]',
    )!;
    expect(chip.textContent).toBe('Practice 1/7');
    await click(chip);

    expect(controller.setHidden).toHaveBeenCalledExactlyOnceWith(false);
  });
});

describe('PracticePhoneBar', () => {
  it('names the current step and its number, and opens the sheet on a press', async () => {
    const onSheetOpenChange = vi.fn();
    const container = await mount(
      <PracticePhoneBar
        controller={controllerOf({})}
        onShowMe={vi.fn()}
        sheetOpen={false}
        onSheetOpenChange={onSheetOpenChange}
      />,
    );

    expect(
      container.querySelector('[data-slot="practice-phone-eyebrow"]')
        ?.textContent,
    ).toBe('Practice · 1 of 7');
    expect(
      container.querySelector('[data-slot="practice-phone-line"]')?.textContent,
    ).toBe('Pin a thread');
    await click(container.querySelector('button[aria-label="Open practice"]')!);

    expect(onSheetOpenChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('points at the current step on Show me and leaves the sheet shut', async () => {
    const onShowMe = vi.fn();
    const onSheetOpenChange = vi.fn();
    const container = await mount(
      <PracticePhoneBar
        controller={controllerOf({})}
        onShowMe={onShowMe}
        sheetOpen={false}
        onSheetOpenChange={onSheetOpenChange}
      />,
    );

    await click(button(container, 'Show me'));

    expect(onShowMe).toHaveBeenCalledExactlyOnceWith('pin');
    expect(onSheetOpenChange).not.toHaveBeenCalled();
  });

  it('offers no Show me once every step is settled', async () => {
    const container = await mount(
      <PracticePhoneBar
        controller={controllerOf({
          pin: 'done',
          color: 'skipped',
          group: 'done',
          project: 'done',
          config: 'skipped',
          team: 'done',
          rule: 'skipped',
        })}
        onShowMe={vi.fn()}
        sheetOpen={false}
        onSheetOpenChange={vi.fn()}
      />,
    );

    expect(container.textContent).not.toContain('Show me');
  });

  it("reads the rewarded step's first sentence, its progress and the +1 while one plays", async () => {
    const container = await mount(
      <PracticePhoneBar
        controller={controllerOf({ pin: 'done' }, { step: 'pin', key: 1 })}
        onShowMe={vi.fn()}
        sheetOpen={false}
        onSheetOpenChange={vi.fn()}
      />,
    );

    expect(
      container.querySelector('[data-slot="practice-phone-eyebrow"]')
        ?.textContent,
    ).toBe('Pinned · 1 of 7 done+1');
  });
});

describe('practice removal and finale', () => {
  it('lists the sample project with its board and cards, and its saved configuration', async () => {
    const controller = controllerOf(
      {
        pin: 'done',
        color: 'skipped',
        group: 'done',
        project: 'done',
        config: 'skipped',
        team: 'done',
        rule: 'skipped',
      },
      null,
      {
        overlays: [],
        team: null,
        threads: [],
        groups: [],
        project: { id: 'p1', name: 'Shop', cards: 0 },
        configs: [{ id: 'c1', name: 'Quick fix' }],
        folder: null,
      },
    );
    const container = await mount(
      <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
    );

    await click(button(container, 'Remove sample items'));

    const list = document.querySelector('[data-slot="practice-removal-list"]')!;
    expect(
      [...list.querySelectorAll('li')].map((item) => item.textContent),
    ).toEqual([
      'Sample project “Shop” with its board',
      'Saved configuration “Quick fix”',
    ]);
  });

  it.each([
    [1, 'Sample project “Shop” with its board and 1 card'],
    [3, 'Sample project “Shop” with its board and 3 cards'],
  ])(
    'names the %i cards that go with the sample project',
    async (cards, line) => {
      const controller = controllerOf(
        {
          pin: 'done',
          color: 'skipped',
          group: 'done',
          project: 'done',
          config: 'skipped',
          team: 'done',
          rule: 'skipped',
        },
        null,
        {
          overlays: [],
          team: null,
          threads: [],
          groups: [],
          project: { id: 'p1', name: 'Shop', cards },
          configs: [],
          folder: null,
        },
      );
      const container = await mount(
        <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
      );

      await click(button(container, 'Remove sample items'));

      const list = document.querySelector(
        '[data-slot="practice-removal-list"]',
      )!;
      expect(
        [...list.querySelectorAll('li')].map((item) => item.textContent),
      ).toEqual([line]);
    },
  );

  it('shows the finale once every step is settled, not after step 3 or step 5', async () => {
    const threeDone = await mount(
      <PracticeColumn
        controller={controllerOf({ pin: 'done', color: 'done', group: 'done' })}
        onShowMe={vi.fn()}
      />,
    );
    expect(threeDone.querySelector('[data-slot="practice-end"]')).toBeNull();
    const fiveDone = await mount(
      <PracticeColumn
        controller={controllerOf({
          pin: 'done',
          color: 'done',
          group: 'done',
          project: 'done',
          config: 'done',
        })}
        onShowMe={vi.fn()}
      />,
    );
    expect(fiveDone.querySelector('[data-slot="practice-end"]')).toBeNull();

    const settled = await mount(
      <PracticeColumn
        controller={controllerOf({
          pin: 'done',
          color: 'done',
          group: 'done',
          project: 'done',
          config: 'skipped',
          team: 'done',
          rule: 'skipped',
        })}
        onShowMe={vi.fn()}
      />,
    );
    expect(
      settled.querySelector('[data-slot="practice-end"]')?.textContent,
    ).toContain('You tried the basics');
  });
});

describe('the team and project rule steps in the panel', () => {
  const upToTeam = {
    pin: 'done',
    color: 'done',
    group: 'done',
    project: 'done',
    config: 'done',
  } as const;

  it('warns on the team step that the agent and model are replaced', async () => {
    const container = await mount(
      <PracticeColumn controller={controllerOf(upToTeam)} onShowMe={vi.fn()} />,
    );
    const current = container.querySelector('[aria-current="step"]')!;
    expect(current.textContent).toContain('Next step · 6 of 7');
    expect(current.textContent).toContain('Use a team in the project');
    expect(
      current.querySelector('[data-slot="practice-step-warning"]')?.textContent,
    ).toBe('Replaces its agent and model.');
  });

  it('shows no warning on the rule step', async () => {
    const container = await mount(
      <PracticeColumn
        controller={controllerOf({ ...upToTeam, team: 'done' })}
        onShowMe={vi.fn()}
      />,
    );
    const current = container.querySelector('[aria-current="step"]')!;
    expect(current.textContent).toContain('Add a rule just for this project');
    expect(
      current.querySelector('[data-slot="practice-step-warning"]'),
    ).toBeNull();
  });

  it('names the short word of the team result on the phone bar', async () => {
    const container = await mount(
      <PracticePhoneBar
        controller={controllerOf(
          { ...upToTeam, team: 'done' },
          { step: 'team', key: 1 },
        )}
        onShowMe={vi.fn()}
        sheetOpen={false}
        onSheetOpenChange={vi.fn()}
      />,
    );
    expect(
      container.querySelector('[data-slot="practice-phone-eyebrow"]')
        ?.textContent,
    ).toBe('Team on · 6 of 7 done+1');
  });

  it('lists the sample team and the project’s team changes before removing them', async () => {
    const plan: RemovalPlan = {
      overlays: [
        { slug: 'sample-team', teamName: 'Plan, build, review (sample)' },
      ],
      team: {
        slug: 'sample-team',
        name: 'Plan, build, review (sample)',
        keptForOtherProjects: false,
      },
      threads: [],
      groups: [],
      project: null,
      configs: [],
      folder: null,
    };
    const container = await mount(
      <PracticeColumn
        controller={controllerOf(
          { ...upToTeam, team: 'done', rule: 'done' },
          null,
          plan,
        )}
        onShowMe={vi.fn()}
      />,
    );
    await click(button(container, 'Remove sample items'));

    const list = document.querySelector('[data-slot="practice-removal-list"]')!;
    expect(
      [...list.querySelectorAll('li')].map((item) => item.textContent),
    ).toEqual([
      'Changes to “Plan, build, review (sample)” for the sample project',
      'Sample team “Plan, build, review (sample)”',
    ]);
  });

  it('says a sample team another project uses stays', async () => {
    const plan: RemovalPlan = {
      overlays: [],
      team: {
        slug: 'sample-team',
        name: 'Plan, build, review (sample)',
        keptForOtherProjects: true,
      },
      threads: [{ id: 'r1', title: 'Fix the login bug' }],
      groups: [],
      project: null,
      configs: [],
      folder: null,
    };
    const container = await mount(
      <PracticeColumn
        controller={controllerOf(
          { ...upToTeam, team: 'done', rule: 'done' },
          null,
          plan,
        )}
        onShowMe={vi.fn()}
      />,
    );
    await click(button(container, 'Remove sample items'));

    const list = document.querySelector('[data-slot="practice-removal-list"]')!;
    expect(
      [...list.querySelectorAll('li')].map((item) => item.textContent),
    ).toEqual([
      'Sample thread “Fix the login bug”',
      'Sample team “Plan, build, review (sample)” stays: one of your projects uses it',
    ]);
  });

  it('offers nothing to remove when the only item is a sample team another project uses', async () => {
    const plan: RemovalPlan = {
      overlays: [],
      team: {
        slug: 'sample-team',
        name: 'Plan, build, review (sample)',
        keptForOtherProjects: true,
      },
      threads: [],
      groups: [],
      project: null,
      configs: [],
      folder: null,
    };
    const container = await mount(
      <PracticeColumn
        controller={controllerOf(
          { ...upToTeam, team: 'done', rule: 'done' },
          null,
          plan,
        )}
        onShowMe={vi.fn()}
      />,
    );
    await click(button(container, 'Remove sample items'));

    expect(document.body.textContent).toContain(
      'Nothing the practice made is left.',
    );
  });
});
