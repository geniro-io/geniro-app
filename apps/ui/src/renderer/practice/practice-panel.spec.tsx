// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_PRACTICE,
  type PracticeProgress,
} from '../../shared/contracts';
import {
  PRACTICE_CONFETTI_MS,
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
  sampleProject: PracticeController['sampleProject'] = null,
) {
  return {
    practice: { ...DEFAULT_PRACTICE, startedAt: 'now', steps },
    sampleItems: { runIds: new Set<string>(), projectId: null, teamSlug: null },
    sampleProject,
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
    remove: vi.fn(async (): Promise<RemovalOutcome> => ({ kind: 'removed' })),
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
    const eyebrow = current.querySelector('p')!;
    expect(eyebrow.textContent).toBe('Next step');
  });

  it('draws every other step as one 40px line, a skipped one with a dashed ring that says Skipped', async () => {
    const container = await mount(
      <PracticeColumn
        controller={controllerOf({
          pin: 'done',
          color: 'skipped',
          group: 'done',
          project: 'done',
          config: 'done',
          team: 'done',
        })}
        onShowMe={vi.fn()}
      />,
    );

    const rows = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-slot="practice-step"]:not([aria-current]) > [data-slot="row"]',
      ),
    ];
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.classList).toContain('h-[40px]');
    }
    const skipped = container.querySelector(
      '[data-step="color"] [data-slot="practice-step-check"]',
    )!;
    expect(skipped.getAttribute('aria-label')).toBe('Skipped');
    expect(skipped.classList).toContain('border-dashed');
    expect(skipped.classList).toContain('border-hint');
  });

  it('names step 7 in a few words on its line and keeps the long title in its tooltip', async () => {
    const container = await mount(
      <PracticeColumn
        controller={controllerOf({ rule: 'skipped' })}
        onShowMe={vi.fn()}
      />,
    );

    const label = container.querySelector(
      '[data-step="rule"] [data-slot="practice-step-title"]',
    )!;
    expect(label.textContent).toBe('7. Add a project-only rule');
    expect(label.getAttribute('title')).toBe(
      'Add a rule just for this project',
    );
  });

  it('writes the steps still to do in ink and the done and skipped ones muted', async () => {
    const container = await mount(
      <PracticeColumn
        controller={controllerOf({ pin: 'done', color: 'skipped' })}
        onShowMe={vi.fn()}
      />,
    );

    const rowOf = (step: string): HTMLElement =>
      container.querySelector(`[data-step="${step}"] [data-slot="row"]`)!;
    expect(rowOf('pin').classList).toContain('text-muted-foreground');
    expect(rowOf('color').classList).toContain('text-muted-foreground');
    expect(rowOf('project').classList).toContain('text-foreground');
  });

  it('asks for a model once the sample project exists without one', async () => {
    const container = await mount(
      <PracticeColumn
        controller={controllerOf(
          { pin: 'done', color: 'done', group: 'done' },
          null,
          PLAN,
          {
            id: 'p1',
            name: 'Shop website (sample)',
            folder: '/practice',
            agentKind: null,
            model: null,
            teamSlug: null,
            instructionBlocks: [],
          },
        )}
        onShowMe={vi.fn()}
      />,
    );

    const current = container.querySelector('[aria-current="step"]')!;
    expect(
      current.querySelector('[data-slot="practice-step-sentence"]')
        ?.textContent,
    ).toBe('Project made. Now pick a model in Runs as.');
    expect(current.textContent).not.toContain('Example ·');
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

  it("shows a rewarded step's result in its own line, the whole result in its tooltip, so nothing moves", async () => {
    const controller = controllerOf({ pin: 'done' }, { step: 'pin', key: 1 });
    const container = await mount(
      <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
    );

    const result = container.querySelector('[data-slot="practice-result"]')!;
    expect(result.textContent).toBe('Pinned · it stays first');
    expect(result.getAttribute('title')).toBe(
      'Pinned. It stays first in its group.',
    );
    const row = result.closest('[data-slot="row"]')!;
    expect(row.classList).toContain('h-[40px]');
    expect(result.classList).toContain('absolute');
    expect(row.parentElement?.children).toHaveLength(1);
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

    it('counts what was done and skipped, and keeps the sample items on Keep them', async () => {
      const controller = controllerOf(settled);
      const container = await mount(
        <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
      );

      expect(
        container.querySelector('[data-slot="practice-progress"]')?.textContent,
      ).toBe('4 of 7 done · 3 skipped');
      expect(
        container.querySelector('[data-slot="practice-end-count"]')
          ?.textContent,
      ).toBe('4 of 7 done. Skipped steps wait for you.');
      const keep = button(container, 'Keep them');
      expect(keep.className).not.toMatch(/\bbg-(primary|accent)\b/);
      await click(keep);

      expect(controller.keep).toHaveBeenCalledOnce();
      expect(controller.remove).not.toHaveBeenCalled();
    });

    it('opens the removal blocks from a quiet Remove sample items… and removes exactly that plan', async () => {
      const controller = controllerOf(settled);
      const container = await mount(
        <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
      );

      const removeButton = button(container, 'Remove sample items…');
      expect(removeButton.className).not.toContain('bg-primary');
      await click(removeButton);
      expect(controller.planRemoval).toHaveBeenCalledOnce();
      expect(controller.remove).not.toHaveBeenCalled();
      expect(
        [
          ...document.querySelectorAll<HTMLElement>(
            '[data-slot="practice-removal-block"]',
          ),
        ].map((item) => item.dataset.block),
      ).toEqual(['threads']);

      await click(button(document.body, 'Remove sample items'));
      expect(controller.remove).toHaveBeenCalledExactlyOnceWith(
        PLAN,
        expect.anything(),
      );
    });

    it('shows a removal failure in the dialog only, not under the steps', async () => {
      const controller = controllerOf(settled);
      controller.remove.mockResolvedValueOnce({
        kind: 'failed',
        step: 'folder',
        plan: null,
        error: 'The sample folder could not be removed.',
      });
      const container = await mount(
        <PracticeColumn controller={controller} onShowMe={vi.fn()} />,
      );

      await click(button(container, 'Remove sample items…'));
      await click(button(document.body, 'Remove sample items'));

      expect(container.textContent).not.toContain(
        'The sample folder could not be removed.',
      );
      expect(document.body.textContent).toContain(
        'The sample folder could not be removed.',
      );
    });

    it('names the badge and says every step is done when none was skipped', async () => {
      const all = {
        pin: 'done',
        color: 'done',
        group: 'done',
        project: 'done',
        config: 'done',
        team: 'done',
        rule: 'done',
      } as const;
      const container = await mount(
        <PracticeColumn controller={controllerOf(all)} onShowMe={vi.fn()} />,
      );

      expect(
        container.querySelector('[data-slot="practice-progress"]')?.textContent,
      ).toBe('All 7 done');
      const end = container.querySelector('[data-slot="practice-end"]')!;
      expect(end.textContent).toContain('Geniro basics');
      expect(end.textContent).toContain('All 7 steps done. You’re ready.');
      expect(end.querySelector('[aria-label="What you tried"]')).toBeNull();
    });

    it('throws confetti once when the last step settles, not when the panel opens on a finished practice', async () => {
      const finished = await mount(
        <PracticeColumn
          controller={controllerOf(settled)}
          onShowMe={vi.fn()}
        />,
      );
      expect(
        finished.querySelector('[data-slot="practice-confetti"]'),
      ).toBeNull();

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      mounted.push({ root, container });
      const { rule: _rule, ...open } = settled;
      await act(async () => {
        root.render(
          <PracticeColumn controller={controllerOf(open)} onShowMe={vi.fn()} />,
        );
      });
      expect(
        container.querySelector('[data-slot="practice-confetti"]'),
      ).toBeNull();
      vi.useFakeTimers();
      try {
        await act(async () => {
          root.render(
            <PracticeColumn
              controller={controllerOf(settled)}
              onShowMe={vi.fn()}
            />,
          );
        });
        expect(
          container.querySelectorAll(
            '[data-slot="practice-confetti"] .practice-confetti-piece',
          ).length,
        ).toBeGreaterThan(0);
        expect(
          container.querySelector('[data-slot="practice-badge"]')?.classList,
        ).toContain('practice-check-pop');
        await act(async () => {
          vi.advanceTimersByTime(PRACTICE_CONFETTI_MS);
        });
        expect(
          container.querySelector('[data-slot="practice-confetti"]'),
        ).toBeNull();
      } finally {
        vi.useRealTimers();
      }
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

describe('the finale', () => {
  it('shows once every step is settled, not after step 3 or step 5', async () => {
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
    ).toContain('Geniro basics');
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
    expect(current.textContent).toContain('Use a team in the project');
    expect(
      current.querySelector('[data-slot="practice-step-warning"]')?.textContent,
    ).toBe('Replaces the project’s agent and model.');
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
});
