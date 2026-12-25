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
    sampleProjectMissing: false,
    sampleTeamName: null,
    projectPreset: null,
    reward,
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

const SAMPLE_PROJECT = {
  id: 'p1',
  name: 'Shop website (sample)',
  folder: '/practice',
  agentKind: null,
  model: null,
  teamSlug: null,
  instructionBlocks: [],
};

function exampleHidden(step: Element): boolean {
  return (
    step
      .querySelector('[data-slot="practice-step-example"]')
      ?.getAttribute('aria-hidden') === 'true'
  );
}

/** What a button reads as, without the name it only keeps room for. */
function shownName(target: Element): string {
  const copy = target.cloneNode(true) as Element;
  copy
    .querySelectorAll('[aria-hidden="true"]')
    .forEach((node) => node.remove());
  return copy.textContent?.trim() ?? '';
}

describe('PracticeColumn', () => {
  it('asks for a model once the sample project exists without one', async () => {
    const container = await mount(
      <PracticeColumn
        controller={controllerOf(
          { pin: 'done', color: 'done', group: 'done' },
          null,
          PLAN,
          SAMPLE_PROJECT,
        )}
        onShowMe={vi.fn()}
      />,
    );

    const current = container.querySelector('[aria-current="step"]')!;
    expect(
      current.querySelector('[data-slot="practice-step-instead"]')?.textContent,
    ).toBe('Project made. Now pick a model in Runs with.');
    expect(exampleHidden(current)).toBe(true);
  });

  it('says steps 5 to 7 need the sample project while there is none, and offers to create it', async () => {
    const upTo = [
      { pin: 'done', color: 'done', group: 'done', project: 'skipped' },
      { config: 'skipped' },
      { team: 'skipped' },
    ] as const;
    let steps: PracticeProgress['steps'] = {};
    for (const [index, id] of (['config', 'team', 'rule'] as const).entries()) {
      steps = { ...steps, ...upTo[index] };
      const onShowMe = vi.fn();
      const controller = { ...controllerOf(steps), sampleProjectMissing: true };
      const container = await mount(
        <PracticeColumn controller={controller} onShowMe={onShowMe} />,
      );

      const current = container.querySelector<HTMLElement>(
        '[aria-current="step"]',
      )!;
      expect(current.dataset.step).toBe(id);
      expect(
        current.querySelector('[data-slot="practice-step-instead"]')
          ?.textContent,
      ).toBe('This step works in the sample project. Create it first.');
      expect(exampleHidden(current)).toBe(true);
      const action = current.querySelector('button')!;
      expect(shownName(action)).toBe('Create the sample project');
      await click(action);
      expect(onShowMe).toHaveBeenCalledExactlyOnceWith(id);
      expect(button(current, 'Skip')).toBeDefined();
    }
  });

  it('keeps the room of the example, the warning and both button names while the projects are read, made or missing', async () => {
    for (const steps of [
      { pin: 'done', color: 'done', group: 'done' },
      { pin: 'done', color: 'done', group: 'done', project: 'done' },
      {
        pin: 'done',
        color: 'done',
        group: 'done',
        project: 'done',
        config: 'done',
      },
    ] as const) {
      const laidOut = async (
        sampleProjectMissing: boolean,
        sampleProject: PracticeController['sampleProject'],
      ): Promise<string[]> => {
        const container = await mount(
          <PracticeColumn
            controller={{
              ...controllerOf(steps, null, PLAN, sampleProject),
              sampleProjectMissing,
            }}
            onShowMe={vi.fn()}
          />,
        );
        const current = container.querySelector('[aria-current="step"]')!;
        return [
          ...current.querySelectorAll(
            '[data-slot="practice-step-sentence"], [data-slot="practice-step-example"], [data-slot="practice-step-warning"], button',
          ),
        ].map((node) => node.textContent ?? '');
      };
      const unread = await laidOut(false, null);

      expect(await laidOut(true, null)).toEqual(unread);
      expect(await laidOut(false, SAMPLE_PROJECT)).toEqual(unread);
    }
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
  it('removes the chip for good from its options, without hiding or showing the practice', async () => {
    const controller = controllerOf({ pin: 'done' });
    await mount(<PracticeTitleChip controller={controller} />);

    await click(
      document.body.querySelector<HTMLElement>(
        '[data-slot="practice-title-chip-close"]',
      )!,
    );
    const remove = [
      ...document.body.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((node) => node.textContent?.trim() === 'Remove completely');
    await click(remove!);

    expect(controller.setChipRemoved).toHaveBeenCalledExactlyOnceWith(true);
    expect(controller.setHidden).not.toHaveBeenCalled();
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
