// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  INSTRUCTION_ITEMS,
  ITEMS,
  SYSTEM_ITEMS,
} from '../__fixtures__/recommendations';
import {
  RecommendationsApplyContext,
  RecommendationsKeepContext,
  RecommendationsMeasureContext,
  type RecommendationsMeasurer,
  type SystemRecommendationsApplier,
  SystemRecommendationsApplyContext,
} from './recommendations-apply-context';
import { RecommendationsBlock } from './recommendations-block';
import { ThreadUiMemoryContext } from './thread-ui-memory';
import type { RecommendationsEntry } from './transcript-groups';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

const ENTRY: RecommendationsEntry = {
  type: 'recommendations',
  id: 'i5',
  createdAt: '2026-10-14T10:00:00.000Z',
  seq: 5,
  memberId: null,
  parentToolUseId: null,
  runId: 'analysis',
  card: {
    summary: null,
    timing: null,
    teamStats: null,
    hotspots: [],
    members: [],
    sourceKind: 'team',
    instructionReview: null,
    items: ITEMS,
  },
  applied: null,
  appliedAction: null,
  appliedChoices: {},
  outcomes: {},
};

async function render(
  apply: (runId: string, cardSeq: number, ids: string[]) => Promise<void>,
): Promise<HTMLDivElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <RecommendationsApplyContext.Provider value={apply}>
        <RecommendationsBlock entry={ENTRY} />
      </RecommendationsApplyContext.Provider>,
    );
  });
  return container;
}

const APPLY = /^Apply( \d+)? selected$/;

function button(el: HTMLElement, name: string | RegExp): HTMLButtonElement {
  return [...el.querySelectorAll('button')].find((b) =>
    name instanceof RegExp
      ? name.test(b.textContent ?? '')
      : b.textContent?.includes(name) ||
        b.getAttribute('aria-label')?.startsWith(name),
  ) as HTMLButtonElement;
}

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.click();
  });
}

describe('RecommendationsBlock', () => {
  it("applies this card's selection for its own run, then shows it as sent", async () => {
    const apply = vi.fn().mockResolvedValue(undefined);
    const el = await render(apply);

    await click(button(el, 'W-1'));
    await click(button(el, APPLY));

    expect(apply).toHaveBeenCalledWith('analysis', 5, ['W-1'], {});
    expect(
      el
        .querySelector('[data-slot="recommendations-card"]')!
        .getAttribute('data-state'),
    ).toBe('applying');
    expect(el.querySelector('[data-slot="recommendations-footer"]')).toBeNull();
  });

  it("keeps the selection open with the daemon's sentence when the Apply is refused", async () => {
    const apply = vi
      .fn()
      .mockRejectedValue(
        new Error(
          'daemon POST /v1/chats/analysis/recommendations/apply failed (409): {"code":"RUN_BUSY","message":"the analysis is still working — apply once it has finished"}',
        ),
      );
    const el = await render(apply);

    await click(button(el, 'W-1'));
    await click(button(el, APPLY));

    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'the analysis is still working',
    );
    expect(
      el
        .querySelector('[data-slot="recommendations-card"]')!
        .getAttribute('data-state'),
    ).toBe('selecting');
    expect(button(el, APPLY).disabled).toBe(false);
  });

  it('keeps the ticked items through a redraw of the row, within the thread', async () => {
    const mount = async (): Promise<HTMLDivElement> => {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      await act(async () => {
        root!.render(
          <ThreadUiMemoryContext.Provider value="analysis-keep">
            <RecommendationsApplyContext.Provider value={vi.fn()}>
              <RecommendationsBlock entry={ENTRY} />
            </RecommendationsApplyContext.Provider>
          </ThreadUiMemoryContext.Provider>,
        );
      });
      return container;
    };
    const first = await mount();
    await click(button(first, 'W-1'));
    act(() => root?.unmount());
    first.remove();

    const again = await mount();

    expect(
      again.querySelector('[data-slot="recommendations-footer"]')?.textContent,
    ).toContain('Apply 1 selected');
  });

  it("sends a system card's button to the system applier, never the thread Apply, and shows every item as sent for Keep as report", async () => {
    const apply = vi.fn().mockResolvedValue(undefined);
    const systemApply = vi
      .fn<SystemRecommendationsApplier['apply']>()
      .mockResolvedValue({ recorded: true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const entry: RecommendationsEntry = {
      ...ENTRY,
      card: { ...ENTRY.card, sourceKind: 'system', items: SYSTEM_ITEMS },
    };
    await act(async () => {
      root!.render(
        <RecommendationsApplyContext.Provider value={apply}>
          <SystemRecommendationsApplyContext.Provider
            value={{
              projects: [
                { id: 'p1', name: 'Billing', folder: '/work/billing' },
              ],
              apply: systemApply,
            }}>
            <RecommendationsBlock entry={entry} />
          </SystemRecommendationsApplyContext.Provider>
        </RecommendationsApplyContext.Provider>,
      );
    });
    const el = container;

    expect(button(el, APPLY)).toBeUndefined();
    await click(
      el.querySelector<HTMLElement>(
        '[data-slot="split-button"] [data-menu-trigger]',
      )!,
    );
    const keep = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((option) => option.textContent?.includes('Keep as report'))!;
    await click(keep);
    await click(
      el.querySelector<HTMLButtonElement>('[data-slot="split-button"] button')!,
    );

    expect(systemApply).toHaveBeenCalledWith('analysis', 5, 'report', [], null);
    expect(apply).not.toHaveBeenCalled();
    expect(
      el
        .querySelector('[data-slot="recommendations-card"]')!
        .getAttribute('data-state'),
    ).toBe('applying');
  });
});

describe('RecommendationsBlock — Keep as report', () => {
  async function renderKept(
    keep: (runId: string, cardSeq: number) => Promise<void>,
  ): Promise<HTMLDivElement> {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <RecommendationsApplyContext.Provider value={vi.fn()}>
          <RecommendationsKeepContext.Provider value={keep}>
            <RecommendationsBlock entry={ENTRY} />
          </RecommendationsKeepContext.Provider>
        </RecommendationsApplyContext.Provider>,
      );
    });
    return container;
  }

  it('keeps the whole card for its own run and then says it was kept', async () => {
    const keep = vi.fn().mockResolvedValue(undefined);
    const el = await renderKept(keep);

    await click(button(el, 'Keep as report'));

    expect(keep).toHaveBeenCalledWith('analysis', 5);
    expect(el.textContent).toContain('You kept it as a report');
    expect(button(el, 'Keep as report')).toBeUndefined();
  });

  it("stays open with the daemon's sentence when the keep is refused", async () => {
    const keep = vi
      .fn()
      .mockRejectedValue(
        new Error(
          'daemon POST /v1/chats/analysis/recommendations/keep failed (409): {"code":"ALREADY_APPLIED","message":"the card at seq 5 has already been applied"}',
        ),
      );
    const el = await renderKept(keep);

    await click(button(el, 'Keep as report'));

    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'already been applied',
    );
    expect(button(el, 'Keep as report')).toBeDefined();
  });

  it('reads a card settled by an earlier keep as kept, not applied', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <RecommendationsBlock
          entry={{
            ...ENTRY,
            applied: ITEMS.map((item) => item.id),
            appliedAction: 'report',
          }}
        />,
      );
    });

    expect(container.textContent).toContain('You kept it as a report');
  });
});
describe('RecommendationsBlock: a contradiction', () => {
  const entry: RecommendationsEntry = {
    ...ENTRY,
    card: { ...ENTRY.card, items: INSTRUCTION_ITEMS },
  };
  const mount = async (
    props: {
      entry?: RecommendationsEntry;
      apply?: (...args: unknown[]) => Promise<void>;
      measure?: RecommendationsMeasurer;
    } = {},
  ): Promise<HTMLDivElement> => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <ThreadUiMemoryContext.Provider value="analysis-choice">
          <RecommendationsApplyContext.Provider value={props.apply ?? vi.fn()}>
            <RecommendationsMeasureContext.Provider
              value={props.measure ?? null}>
              <RecommendationsBlock entry={props.entry ?? entry} />
            </RecommendationsMeasureContext.Provider>
          </RecommendationsApplyContext.Provider>
        </ThreadUiMemoryContext.Provider>,
      );
    });
    return container;
  };
  const radio = (el: HTMLElement, option: string): HTMLInputElement =>
    el.querySelector<HTMLInputElement>(
      `[data-slot="recommendation-option"][data-option="${option}"] input`,
    )!;

  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  it('keeps the pick through a redraw of the row, sends it with Apply, and keeps it marked', async () => {
    const apply = vi.fn().mockResolvedValue(undefined);
    const first = await mount({ apply });
    await act(async () => radio(first, 'b').click());
    act(() => root?.unmount());
    first.remove();

    const again = await mount({ apply });
    expect(radio(again, 'b').checked).toBe(true);
    await click(button(again, APPLY));

    expect(apply).toHaveBeenCalledWith('analysis', 5, ['W-11'], {
      'W-11': 'b',
    });
    expect(radio(again, 'b').checked).toBe(true);
    expect(radio(again, 'b').disabled).toBe(true);
  });

  it('marks the option the stored Apply names, over what this window picked', async () => {
    const first = await mount();
    await act(async () => radio(first, 'b').click());
    act(() => root?.unmount());
    first.remove();

    const applied = await mount({
      entry: {
        ...entry,
        applied: ['W-11'],
        appliedChoices: { 'W-11': 'a' },
      },
    });

    expect([radio(applied, 'a').checked, radio(applied, 'b').checked]).toEqual([
      true,
      false,
    ]);
  });

  it('measures the ticked items for this card of this run', async () => {
    vi.useFakeTimers();
    const measure = vi
      .fn<RecommendationsMeasurer>()
      .mockResolvedValue({ textChange: null, unavailable: null });
    const el = await mount({ measure });

    await act(async () => radio(el, 'a').click());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(measure).toHaveBeenCalledWith('analysis', 5, ['W-11'], {
      'W-11': 'a',
    });
  });
});
