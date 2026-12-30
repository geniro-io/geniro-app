// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../../__tests__/mount-into-document';
import { type DayPoint, toDayPoints } from '../chart-data';
import { valueTicks } from '../daily-metrics';
import { DailyChartCard, seriesMax, TokensChartCard } from './daily-chart';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(element);
  });
  return container;
}

const openRoot = mountRoots();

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
        onMetric={() => undefined}
        linesMeasured
      />,
    );

  it('paints no floor under an exact zero, only under a value above it', () => {
    const el = draw([{ cost: 2 }, { cost: 0 }, { cost: 0.001 }]);

    const floored = [...el.querySelectorAll('[data-slot="daily-bar"]')].map(
      (bar) => bar.classList.contains('min-h-[2px]'),
    );
    expect(floored).toEqual([true, false, true]);
  });

  it('keeps a year of days inside the plot, so All time does not read as empty', () => {
    const [first] = days([{ cost: 2 }]);
    const el = render(
      <DailyChartCard
        days={Array.from({ length: 370 }, (_, index) => ({
          ...first!,
          date: new Date(Date.UTC(2026, 0, 1 + index))
            .toISOString()
            .slice(0, 10),
        }))}
        metric="cost"
        onMetric={() => undefined}
        linesMeasured
      />,
    );

    const columns = el.querySelector('[data-slot="daily-column"]')!;
    expect(columns.parentElement!.classList.contains('gap-0')).toBe(true);
  });

  it('leaves a day nobody measured without a column bar, not a zero one', () => {
    const rows = days([{ cost: 2 }, { cost: 2 }, { cost: 2 }]);
    rows[1] = { ...rows[1]!, costUsd: null };
    const el = render(
      <DailyChartCard
        days={rows}
        metric="cost"
        onMetric={() => undefined}
        linesMeasured={false}
      />,
    );

    const bars = [...el.querySelectorAll('[data-slot="daily-column"]')].map(
      (column) => column.querySelectorAll('[data-slot="daily-bar"]').length,
    );
    expect(bars).toEqual([1, 0, 1]);
    expect(
      el.querySelectorAll('[data-slot="daily-column"]')[1]!.textContent,
    ).toContain('—');
  });

  it('shows a day’s figures to a tap, which focuses its column, since a phone has no hover', () => {
    const el = render(
      <DailyChartCard
        days={days([{ cost: 2 }, { cost: 3 }])}
        metric="cost"
        onMetric={() => undefined}
        linesMeasured={false}
      />,
    );

    const column = el.querySelector<HTMLElement>('[data-slot="daily-column"]')!;
    act(() => column.focus());
    expect(document.activeElement).toBe(column);
    expect(
      column.querySelector('[data-slot="daily-tip"]')!.classList,
    ).toContain('group-focus/col:block');
  });

  it('is one Tab stop, at the newest day, and goes from day to day with the arrows, Home and End', () => {
    const el = render(
      <DailyChartCard
        days={days([{ cost: 2 }, { cost: 3 }, { cost: 4 }])}
        metric="cost"
        onMetric={() => undefined}
        linesMeasured={false}
      />,
    );
    const columns = [
      ...el.querySelectorAll<HTMLElement>('[data-slot="daily-column"]'),
    ];
    const stops = (): number[] => columns.map((column) => column.tabIndex);
    const key = (name: string, init: KeyboardEventInit = {}): number => {
      act(() => {
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', { key: name, bubbles: true, ...init }),
        );
      });
      return columns.indexOf(document.activeElement as HTMLElement);
    };
    expect(stops()).toEqual([-1, -1, 0]);

    act(() => columns[2]!.focus());
    expect(key('ArrowRight')).toBe(2);
    expect(key('ArrowLeft')).toBe(1);
    expect(stops()).toEqual([-1, 0, -1]);
    expect(key('ArrowLeft', { metaKey: true })).toBe(1);
    expect(key('Home')).toBe(0);
    expect(key('End')).toBe(2);
    expect(columns[2]!.getAttribute('aria-label')).toContain(
      columns[2]!.querySelector('[data-slot="daily-tip"] b')!.textContent!,
    );
    expect(columns[2]!.getAttribute('aria-label')).toContain('$4.00');
  });

  it('offers Per day and Total on Spent, and names the unit of a chart that has neither', () => {
    const spent = draw([{ cost: 1 }]);
    expect(
      [...spent.querySelectorAll('[aria-label="Chart mode"] button')].map(
        (button) => button.textContent,
      ),
    ).toEqual(['Per day', 'Total']);
    expect(spent.querySelector('[data-slot="figure-block-hint"]')).toBeNull();
    act(() => root?.unmount());
    container?.remove();

    const chats = draw([{ cost: 1 }], 'threads');
    expect(chats.querySelector('h3')!.textContent).toBe('Chats');
    expect(chats.querySelector('[aria-label="Chart mode"]')).toBeNull();
    expect(
      chats.querySelector('[data-slot="figure-block-hint"]')!.textContent,
    ).toBe('started per day');
  });

  it('switches the pull requests’ chart to the lines, only while some were measured', () => {
    const picked: string[] = [];
    const el = render(
      <DailyChartCard
        days={days([{ added: 5, removed: 1 }])}
        metric="pullRequests"
        onMetric={(metric) => picked.push(metric)}
        linesMeasured
      />,
    );
    const lines = [
      ...el.querySelectorAll<HTMLButtonElement>('[aria-label="Figure"] button'),
    ].find((button) => button.textContent === 'Lines')!;
    act(() => {
      lines.click();
    });
    expect(picked).toEqual(['lines']);
    act(() => root?.unmount());
    container?.remove();

    const unmeasured = render(
      <DailyChartCard
        days={days([{ cost: 1 }])}
        metric="pullRequests"
        onMetric={() => undefined}
        linesMeasured={false}
      />,
    );
    expect(unmeasured.querySelector('[aria-label="Figure"]')).toBeNull();
    expect(unmeasured.querySelector('h3')!.textContent).toBe('Pull requests');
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

  it('says nothing was measured rather than drawing empty axes', () => {
    const rows = days([{ cost: 1 }]).map((day) => ({ ...day, costUsd: null }));
    const el = render(
      <DailyChartCard
        days={rows}
        metric="cost"
        onMetric={() => undefined}
        linesMeasured={false}
      />,
    );

    expect(
      el.querySelector('[data-slot="daily-chart-empty"]')!.textContent,
    ).toBe('Nothing measured in this period.');
    expect(el.querySelector('[data-slot="daily-column"]')).toBeNull();
  });

  it('draws the Total of one day as a point at that day, with no slope to it', () => {
    const pressTotal = (el: HTMLElement): void =>
      act(() => {
        [...el.querySelectorAll('button')]
          .find((button) => button.textContent === 'Total')!
          .click();
      });
    const one = draw([{ cost: 11.08 }]);
    pressTotal(one);

    expect(one.querySelector('[data-slot="running-total"] svg')).toBeNull();
    expect(
      one
        .querySelector('[data-slot="running-total-end"]')!
        .classList.contains('left-[8px]'),
    ).toBe(true);
    expect(
      one.querySelector('[data-slot="running-total-label"]')!.textContent,
    ).toBe('$11.08');
    act(() => root?.unmount());
    container?.remove();

    const two = draw([{ cost: 1 }, { cost: 2 }]);
    pressTotal(two);
    expect(
      two.querySelector('[data-slot="running-total"] svg polyline'),
    ).not.toBeNull();
  });

  it('keeps saying nothing was measured on Total, never drawing a $0 line', () => {
    const rows = days([{ cost: 1 }, { cost: 2 }]).map((day) => ({
      ...day,
      costUsd: null,
      cumulativeUsd: 0,
    }));
    const el = render(
      <DailyChartCard
        days={rows}
        metric="cost"
        onMetric={() => undefined}
        linesMeasured={false}
      />,
    );
    const total = [...el.querySelectorAll('button')].find(
      (button) => button.textContent === 'Total',
    )!;
    act(() => {
      total.click();
    });

    expect(
      el.querySelector('[data-slot="daily-chart-empty"]')!.textContent,
    ).toBe('Nothing measured in this period.');
    expect(el.textContent).not.toContain('$0');

    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[aria-label="Show as a table"]',
      )!.click();
    });
    expect(el.querySelector('[data-slot="daily-chart-empty"]')).not.toBeNull();
    expect(el.textContent).not.toContain('$0');
  });

  it('shows each day’s total so far in the table of Total, and the day’s own spend in Per day', () => {
    const el = draw([
      { cost: 0.42 },
      { cost: 0.18 },
      { cost: null },
      { cost: 12.14 },
    ]);
    const pressText = (text: string): void =>
      act(() => {
        [...el.querySelectorAll('button')]
          .find((button) => button.textContent === text)!
          .click();
      });
    const table = (): HTMLElement => el.querySelector('[role="table"]')!;
    const spentByDay = (): (string | null)[][] =>
      [...table().querySelectorAll('[role="row"]')]
        .map((row) =>
          [...row.querySelectorAll('[role="cell"]')]
            .slice(0, 2)
            .map((cell) => cell.textContent),
        )
        .filter((cells) => cells.length > 0);

    pressText('Total');
    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[aria-label="Show as a table"]',
      )!.click();
    });

    expect(table().getAttribute('aria-label')).toBe('Spent running total');
    expect(table().textContent).toContain('Total so far');
    expect(spentByDay()).toEqual([
      ['Aug 13', '$12.74'],
      ['Aug 12', '$0.60'],
      ['Aug 11', '$0.60'],
      ['Aug 10', '$0.42'],
    ]);

    pressText('Per day');
    expect(table().getAttribute('aria-label')).toBe('Spent per day');
    expect(spentByDay()).toEqual([
      ['Aug 13', '$12.14'],
      ['Aug 12', '—'],
      ['Aug 11', '$0.18'],
      ['Aug 10', '$0.42'],
    ]);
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
});
