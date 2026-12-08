// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_PRACTICE,
  type PracticeProgress,
} from '../../shared/contracts';
import type { PracticeController } from '../practice/use-practice';
import { PracticeSettingsRow } from './practice-settings-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const WITH_SAMPLES: PracticeProgress['sample'] = {
  ...DEFAULT_PRACTICE.sample,
  runIds: ['r1'],
};

function controllerOf(practice: PracticeProgress): PracticeController {
  return {
    practice,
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
    planRemoval: vi.fn(async () => null),
    remove: vi.fn(),
  };
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function mount(
  practice: PracticeProgress,
  handlers: { onStart?: () => void; onContinue?: () => void } = {},
): Promise<{ controller: PracticeController; labels: () => string[] }> {
  const controller = controllerOf(practice);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <PracticeSettingsRow
        practice={controller}
        onStart={handlers.onStart ?? vi.fn()}
        onContinue={handlers.onContinue ?? vi.fn()}
      />,
    );
  });
  return {
    controller,
    labels: () =>
      [...container!.querySelectorAll('button')]
        .map((item) => item.textContent?.trim() ?? '')
        .filter((text) => text !== ''),
  };
}

function press(label: string): Promise<void> {
  const target = [...container!.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === label,
  )!;
  return act(async () => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container?.remove();
});

describe('PracticeSettingsRow', () => {
  it('offers Start and nothing to remove before the practice began', async () => {
    const onStart = vi.fn();
    const { labels } = await mount(DEFAULT_PRACTICE, { onStart });

    expect(labels()).toEqual(['Start']);
    await press('Start');

    expect(onStart).toHaveBeenCalledOnce();
  });

  it('offers to show the chip again once it was removed', async () => {
    const { controller, labels } = await mount({
      ...DEFAULT_PRACTICE,
      chipRemoved: true,
    });

    expect(labels()).toContain('Show the chip');
    await press('Show the chip');

    expect(controller.setChipRemoved).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('offers no chip control while the chip is kept', async () => {
    const { labels } = await mount(DEFAULT_PRACTICE);

    expect(labels()).not.toContain('Show the chip');
  });

  it('offers Continue and Remove sample items while the practice is open', async () => {
    const onContinue = vi.fn();
    const onStart = vi.fn();
    const { labels } = await mount(
      { ...DEFAULT_PRACTICE, startedAt: 'now', sample: WITH_SAMPLES },
      { onContinue, onStart },
    );

    expect(labels()).toEqual(['Continue', 'Remove sample items…']);
    await press('Continue');

    expect(onContinue).toHaveBeenCalledOnce();
    expect(onStart).not.toHaveBeenCalled();
  });

  it('asks for the removal plan on Remove sample items…, which carries no tooltip', async () => {
    const { controller } = await mount({
      ...DEFAULT_PRACTICE,
      startedAt: 'now',
      sample: WITH_SAMPLES,
    });

    const removeButton = [...container!.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === 'Remove sample items…',
    )!;
    expect(removeButton.hasAttribute('title')).toBe(false);
    await press('Remove sample items…');

    expect(controller.planRemoval).toHaveBeenCalledOnce();
  });

  it('says the practice is finished, with its count, and offers Start again beside Remove', async () => {
    const onStart = vi.fn();
    await mount(
      {
        ...DEFAULT_PRACTICE,
        startedAt: 'now',
        sample: WITH_SAMPLES,
        steps: {
          pin: 'done',
          color: 'done',
          group: 'done',
          project: 'done',
          config: 'skipped',
          team: 'skipped',
          rule: 'skipped',
        },
      },
      { onStart },
    );

    expect(container!.textContent).toContain('Finished · 4 of 7 done');
    const labels = [...container!.querySelectorAll('button')]
      .map((item) => item.textContent?.trim() ?? '')
      .filter((text) => text !== '');
    expect(labels).toEqual(['Start again', 'Remove sample items…']);
    await press('Start again');

    expect(onStart).toHaveBeenCalledOnce();
  });

  it('describes the seven steps before the practice began', async () => {
    await mount(DEFAULT_PRACTICE);

    expect(container!.textContent).toContain(
      'Seven short steps on sample items: threads, a project, a team and its rules.',
    );
  });

  it('offers Start again beside Remove when a kept practice left samples', async () => {
    const onStart = vi.fn();
    const { labels } = await mount(
      {
        ...DEFAULT_PRACTICE,
        startedAt: 'now',
        outcome: 'kept',
        sample: WITH_SAMPLES,
      },
      { onStart },
    );

    expect(labels()).toEqual(['Start again', 'Remove sample items…']);
    await press('Start again');

    expect(onStart).toHaveBeenCalledOnce();
  });
});
