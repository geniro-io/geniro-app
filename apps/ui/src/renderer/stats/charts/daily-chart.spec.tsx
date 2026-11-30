// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { type DayPoint, toDayPoints } from '../chart-data';
import { valueTicks } from '../daily-metrics';
import { DailyChartCard, seriesMax, TokensChartCard } from './daily-chart';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(element);
  });
  return container;
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function days(
  rows: {
    cost?: number | null;
    threads?: number;
    added?: number | null;
    removed?: number | null;
    partial?: boolean;
    input?: number | null;
    output?: number | null;
  }[],
): DayPoint[] {
  return toDayPoints(
    rows.map((row, index) => ({
      date: `2026-08-${String(10 + index).padStart(2, '0')}`,
      totals: {
        turns: 2,
        costedTurns: 2,
        costUsd: row.cost === undefined ? 1 : row.cost,
        estimatedCostUsd: null,
        inputTokens: row.input === undefined ? 100 : row.input,
        outputTokens: row.output === undefined ? 20 : row.output,
        cacheReadTokens: null,
        cacheCreationTokens: null,
        thinkingTokens: null,
        workedMs: null,
      },
      activity: {
        threadsCreated: row.threads ?? 1,
        pullRequests: 0,
        linesAdded: row.added === undefined ? null : row.added,
        linesRemoved: row.removed === undefined ? null : row.removed,
        linesPartial: row.partial ?? false,
        activeThreads: 0,
        threadsWithWorkedTime: 0,
        avgWorkedMs: null,
      },
    })),
  );
}

describe('seriesMax', () => {
  it('is the largest value any day reached', () => {
    expect(
      seriesMax(
        days([{ cost: 1 }, { cost: 5 }, { cost: 2 }]),
        (day) => day.costUsd,
      ),
    ).toBe(5);
  });

  it('is null when no day measured it, so the chart can say so', () => {
    expect(
      seriesMax(
        days([{ cost: null }, { cost: null }]).map((day) => ({
          ...day,
          costUsd: null,
        })),
        (day) => day.costUsd,
      ),
    ).toBeNull();
  });
});

describe('valueTicks', () => {
  it('rises from zero to a rounded top that holds the largest value', () => {
    const ticks = valueTicks(26, 'auto');
    expect(ticks[0]).toBe(0);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(26);
    expect(valueTicks(26, 'auto')).toEqual([0, 10, 20, 30]);
  });

  it('keeps a count axis on whole numbers', () => {
    for (const max of [1, 2, 3, 7, 9, 23]) {
      for (const tick of valueTicks(max, 'whole')) {
        expect(Number.isInteger(tick)).toBe(true);
      }
    }
  });

  it('ticks a time axis on whole minutes past a minute', () => {
    expect(
      valueTicks(150_000, 'duration').every((tick) => tick % 60_000 === 0),
    ).toBe(true);
  });
});

describe('DailyChartCard', () => {
  const draw = (
    rows: Parameters<typeof days>[0],
    metric: Parameters<typeof DailyChartCard>[0]['metric'] = 'cost',
  ) =>
    render(
      <DailyChartCard
        days={days(rows)}
        metric={metric}
        range="Aug 10 – 12"
        phone={false}
      />,
    );

  it('draws one column per day, at most 24px wide, with a solid gridline per tick', () => {
    const el = draw([{ cost: 1 }, { cost: 3 }, { cost: 2 }]);

    const columns = el.querySelectorAll('[data-slot="daily-column"]');
    expect(columns.length).toBe(3);
    for (const column of columns) {
      expect(column.className).toContain('max-w-[24px]');
    }
    const grid = [...el.querySelectorAll('[data-slot="gridline"]')];
    expect(grid.length).toBeGreaterThan(0);
    for (const line of grid) {
      expect(line.className).not.toMatch(/dash/);
    }
  });

  it('rounds a column only at its data end', () => {
    const el = draw([{ cost: 1 }]);

    expect(el.querySelector('[data-slot="daily-bar"]')!.className).toContain(
      'rounded-t-[4px]',
    );
  });

  it('draws the series in chart-1 and the hovered column in foreground', () => {
    const el = draw([{ cost: 1 }]);

    const bar = el.querySelector<HTMLElement>('[data-slot="daily-bar"]')!;
    expect(bar.style.getPropertyValue('--bar')).toBe('var(--chart-1)');
    expect(bar.style.getPropertyValue('--bar-hovered')).toBe(
      'var(--foreground)',
    );
    expect(bar.className).toContain('group-hover/col:bg-[var(--bar-hovered)]');
  });

  it('leaves a day nobody measured without a column bar, not a zero one', () => {
    const rows = days([{ cost: 2 }, { cost: 2 }, { cost: 2 }]);
    rows[1] = { ...rows[1]!, costUsd: null };
    const el = render(
      <DailyChartCard days={rows} metric="cost" range="" phone={false} />,
    );

    const bars = [...el.querySelectorAll('[data-slot="daily-column"]')].map(
      (column) => column.querySelectorAll('[data-slot="daily-bar"]').length,
    );
    expect(bars).toEqual([1, 0, 1]);
    expect(
      el.querySelectorAll('[data-slot="daily-column"]')[1]!.textContent,
    ).toContain('—');
  });

  it('names the period beside Spend only, and on a desktop window only', () => {
    expect(
      draw([{ cost: 1 }]).querySelector('[data-slot="figure-block-hint"]')!
        .textContent,
    ).toBe('per day · Aug 10 – 12');
    act(() => root?.unmount());
    container?.remove();
    const phone = render(
      <DailyChartCard
        days={days([{ cost: 1 }])}
        metric="cost"
        range="Aug 10 – 12"
        phone
      />,
    );
    expect(
      phone.querySelector('[data-slot="figure-block-hint"]')!.textContent,
    ).toBe('per day');
    expect(
      phone.querySelector('[role="group"][aria-label="Chart mode"]'),
    ).toBeNull();
  });

  it('draws Lines as added above a centre line and removed below it, both in the one chart-1 hue', () => {
    const el = draw(
      [
        { added: 400, removed: 100 },
        { added: 200, removed: 300 },
      ],
      'lines',
    );

    const column = el.querySelector('[data-slot="daily-column"]')!;
    const [added, removed] = column.querySelectorAll<HTMLElement>(
      '[data-slot="daily-bar"]',
    );
    expect(added!.className).toContain('rounded-t-[4px]');
    expect(removed!.className).toContain('rounded-b-[4px]');
    for (const bar of [added!, removed!]) {
      expect(bar.style.getPropertyValue('--bar')).toBe('var(--chart-1)');
      expect(bar.style.getPropertyValue('--bar-hovered')).toBe(
        'var(--foreground)',
      );
    }
    expect(el.textContent).toContain('+400');
    expect(el.textContent).toContain('−400');
  });

  it('says a line figure that is a lower bound is one', () => {
    const el = draw([{ added: 12, removed: 3, partial: true }], 'lines');

    expect(el.querySelector('[data-slot="daily-tip"]')!.textContent).toContain(
      'at least +12 at least −3',
    );
  });

  it('says nothing was measured rather than drawing empty axes', () => {
    const rows = days([{ cost: 1 }]).map((day) => ({ ...day, costUsd: null }));
    const el = render(
      <DailyChartCard days={rows} metric="cost" range="" phone={false} />,
    );

    expect(
      el.querySelector('[data-slot="daily-chart-empty"]')!.textContent,
    ).toBe('Nothing measured in this period.');
    expect(el.querySelector('[data-slot="daily-column"]')).toBeNull();
  });

  it('draws the running total in chart-1, line and wash', () => {
    const el = draw([{ cost: 1 }, { cost: 2 }]);
    act(() => {
      [...el.querySelectorAll('button')]
        .find((button) => button.textContent === 'Running total')!
        .click();
    });

    const total = el.querySelector('[data-slot="running-total"]')!;
    expect(total.querySelector('polyline')!.getAttribute('stroke')).toBe(
      'var(--chart-1)',
    );
    expect(total.querySelector('polygon')!.getAttribute('fill')).toBe(
      'var(--chart-1)',
    );
  });

  it('keeps saying nothing was measured on Running total, never drawing a $0 line', () => {
    const rows = days([{ cost: 1 }, { cost: 2 }]).map((day) => ({
      ...day,
      costUsd: null,
      cumulativeUsd: 0,
    }));
    const el = render(
      <DailyChartCard days={rows} metric="cost" range="" phone={false} />,
    );
    const total = [...el.querySelectorAll('button')].find(
      (button) => button.textContent === 'Running total',
    )!;
    act(() => {
      total.click();
    });

    expect(
      el.querySelector('[data-slot="daily-chart-empty"]')!.textContent,
    ).toBe('Nothing measured in this period.');
    expect(el.textContent).not.toContain('$0');
  });

  it('shows a table of any metric with "Show all N" past four days', () => {
    const el = draw(
      Array.from({ length: 6 }, (_, index) => ({ threads: index })),
      'threads',
    );
    act(() => {
      el.querySelector<HTMLButtonElement>(
        'button[aria-label="Show as a table"]',
      )!.click();
    });

    const rows = () =>
      el.querySelectorAll('[role="rowgroup"]:last-child [role="row"]');
    expect(rows().length).toBe(4);
    const button = el.querySelector<HTMLButtonElement>(
      '[data-slot="show-all"]',
    )!;
    expect(button.textContent).toBe('Show all 6');
    act(() => button.click());
    expect(rows().length).toBe(6);
  });
});

describe('TokensChartCard', () => {
  it('stacks out above in, and leaves an unreported half out of the stack', () => {
    const el = render(
      <TokensChartCard
        days={days([
          { input: 100, output: 20 },
          { input: 100, output: null },
        ])}
      />,
    );

    const [first, second] = el.querySelectorAll('[data-slot="daily-column"]');
    const colours = (column: Element | undefined) =>
      [...column!.querySelectorAll<HTMLElement>('[data-slot="daily-bar"]')].map(
        (bar) => bar.style.getPropertyValue('--bar'),
      );
    expect(colours(first)).toEqual([
      'var(--color-chart-2)',
      'var(--color-chart-3)',
    ]);
    expect(colours(second)).toEqual(['var(--color-chart-3)']);
  });

  it('names the pair in a legend', () => {
    const el = render(<TokensChartCard days={days([{}])} />);

    expect(el.querySelector('[data-slot="tokens-legend"]')!.textContent).toBe(
      'InOut',
    );
  });
});
