// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChartCard } from './chart-block';
import type { ChartSpec } from './chart-payload';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const chart = (overrides: Partial<ChartSpec> = {}): ChartSpec => ({
  title: 'Test suite duration',
  kind: 'line',
  labels: ['a1b2', 'c3d4'],
  series: [{ name: 'unit', values: [12.1, 13.4] }],
  xLabel: null,
  yLabel: null,
  ...overrides,
});

function draw(spec: ChartSpec): HTMLElement {
  act(() => root.render(<ChartCard chart={spec} />));
  return container.querySelector<HTMLElement>('[data-slot="chart-card"]')!;
}

describe('ChartCard', () => {
  it('leads with the agent’s own title', () => {
    expect(draw(chart()).textContent).toContain('Test suite duration');
  });

  it('supplies a heading when the agent named none, rather than a blank row', () => {
    expect(draw(chart({ title: null })).textContent).toContain('Chart');
  });

  it('says how many series only when there is more than one', () => {
    expect(draw(chart()).textContent).not.toContain('series');
    const many = draw(
      chart({
        series: [
          { name: 'unit', values: [1, 2] },
          { name: 'integration', values: [3, 4] },
        ],
      }),
    );
    expect(many.textContent).toContain('2 series');
  });

  it('names the kind on the element, which is otherwise invisible from outside', () => {
    expect(draw(chart({ kind: 'bar' })).dataset.kind).toBe('bar');
    expect(draw(chart({ kind: 'area' })).dataset.kind).toBe('area');
  });

  it('opens showing the plot, and the header collapses it', () => {
    // A chart is the answer to something the user asked for, so it arrives
    // drawn rather than as a line to press.
    const card = draw(chart({ yLabel: 'seconds' }));
    expect(card.dataset.open).toBe('true');
    expect(card.textContent).toContain('seconds');

    const header = card.querySelector('button')!;
    act(() => header.click());

    expect(card.dataset.open).toBe('false');
    // Collapsed means collapsed: the captions go with the plot, or the card
    // keeps claiming a unit for numbers nobody can see.
    expect(card.textContent).not.toContain('seconds');
    expect(card.textContent).toContain('Test suite duration');
  });

  it('captions both axes when the agent named them, and neither when it did not', () => {
    const both = draw(chart({ xLabel: 'commit', yLabel: 'seconds' }));
    expect(both.textContent).toContain('commit');
    expect(both.textContent).toContain('seconds');
    const neither = draw(chart());
    expect(neither.textContent).not.toContain('commit');
    expect(neither.textContent).not.toContain('seconds');
  });

  it('draws a legend only where colour is carrying information', () => {
    // One series needs no key to tell it from the others.
    expect(draw(chart()).querySelectorAll('li')).toHaveLength(0);
    const many = draw(
      chart({
        series: [
          { name: 'unit', values: [1, 2] },
          { name: 'integration', values: [3, 4] },
        ],
      }),
    );
    expect(
      [...many.querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['unit', 'integration']);
  });

  it('keys a multi-line legend by PATTERN, not by five shades of one hue', () => {
    // The palette is a warm ramp — chosen for ranked rows that carry their own
    // label — so on a line chart colour alone cannot tie a curve to its name.
    // The swatch has to show the pattern the curve is actually drawn with, or
    // it is a key the reader cannot match to anything.
    const card = draw(
      chart({
        series: [
          { name: 'unit', values: [1, 2] },
          { name: 'integration', values: [3, 4] },
          { name: 'e2e', values: [5, 6] },
        ],
      }),
    );
    const swatches = [...card.querySelectorAll('li')].map((li) =>
      li.querySelector('line')?.getAttribute('stroke-dasharray'),
    );
    // The first stays solid, so the common single-series chart is untouched…
    expect(swatches[0] ?? null).toBeNull();
    // …and the rest are distinct patterns rather than repeats.
    expect(swatches[1]).toBeTruthy();
    expect(swatches[2]).toBeTruthy();
    expect(swatches[1]).not.toBe(swatches[2]);
  });

  it('leaves a BAR legend as dots — bars do not overlap, so a dash buys nothing', () => {
    const card = draw(
      chart({
        kind: 'bar',
        series: [
          { name: 'unit', values: [1, 2] },
          { name: 'integration', values: [3, 4] },
        ],
      }),
    );
    expect(card.querySelectorAll('li line')).toHaveLength(0);
    expect(card.querySelectorAll('li')).toHaveLength(2);
  });
});

describe('ChartCard plot', () => {
  it('starts the first X label at its tick, so it is not cut at the plot edge; the others centre on theirs', () => {
    const restore = measureElementsAs(480);
    try {
      const card = draw(chart({ labels: ['run 802', 'run 803', 'run 804'] }));
      const labels = [
        ...card.querySelectorAll('.recharts-cartesian-axis-tick-label text'),
      ];
      expect(labels.map((label) => label.textContent)).toEqual([
        'run 802',
        'run 803',
        'run 804',
      ]);
      expect(labels.map((label) => label.getAttribute('text-anchor'))).toEqual([
        'start',
        'middle',
        'middle',
      ]);
    } finally {
      restore();
    }
  });

  it('draws the plot exactly as wide as its own box, never wider', () => {
    const restore = measureElementsAs(480);
    try {
      const card = draw(chart());
      const surface = card.querySelector('svg.recharts-surface');
      expect(surface?.getAttribute('width')).toBe('480');
    } finally {
      restore();
    }
  });

  it('shows no y-axis numbers, and one dashed mid gridline for a chart from zero', () => {
    const restore = measureElementsAs(480);
    try {
      const card = draw(
        chart({
          kind: 'bar',
          labels: ['Mon', 'Tue', 'Wed'],
          series: [{ name: 'charges', values: [3, 1, 4] }],
        }),
      );
      expect(
        card.querySelectorAll('.recharts-yAxis .recharts-cartesian-axis-tick')
          .length,
      ).toBe(0);
      const gridlines = card.querySelectorAll(
        '.recharts-cartesian-grid-horizontal line',
      );
      expect(gridlines.length).toBe(1);
      expect(gridlines[0]?.getAttribute('stroke-dasharray')).toBe('3 4');
    } finally {
      restore();
    }
  });

  it('draws the last bar of a single series in the emphasis colour, the others in the series colour', () => {
    const restore = measureElementsAs(480);
    // Recharts grows its bars on animation frames; a reader who asks for less
    // motion gets them drawn in the first commit, with no clock to wait on.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      const card = draw(
        chart({
          kind: 'bar',
          labels: ['Mon', 'Tue', 'Wed'],
          series: [{ name: 'charges', values: [3, 1, 4] }],
        }),
      );
      const bars = [...card.querySelectorAll('.recharts-bar-rectangle path')];
      expect(bars).toHaveLength(3);
      expect(bars[2]?.getAttribute('fill')).toBe('var(--foreground)');
      expect(bars[0]?.getAttribute('fill')).not.toBe('var(--foreground)');
    } finally {
      vi.unstubAllGlobals();
      restore();
    }
  });
});

/** jsdom lays nothing out, so the element's width is stood in for. Returns the undo. */
function measureElementsAs(width: number): () => void {
  const before = Object.getOwnPropertyDescriptor(
    Element.prototype,
    'clientWidth',
  );
  Object.defineProperty(Element.prototype, 'clientWidth', {
    configurable: true,
    get: () => width,
  });
  return () => {
    if (before === undefined) {
      Reflect.deleteProperty(Element.prototype, 'clientWidth');
    } else {
      Object.defineProperty(Element.prototype, 'clientWidth', before);
    }
  };
}

describe('ChartCard plot box', () => {
  const realObserver = (globalThis as { ResizeObserver?: unknown })
    .ResizeObserver;
  let report: ((width: number) => void) | null = null;

  beforeEach(() => {
    class ReportingObserver {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element): void {
        // recharts observes its own wrapper with a ResizeObserver of its own;
        // only the plot box's observer is the one this card's width comes from.
        if (target.getAttribute('style')?.includes('height: 140px')) {
          report = (width) =>
            this.callback(
              [
                {
                  contentRect: { width, height: 140 },
                } as unknown as ResizeObserverEntry,
              ],
              this,
            );
        }
      }
      unobserve(): void {}
      disconnect(): void {}
    }
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver =
      ReportingObserver;
  });

  afterEach(() => {
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realObserver;
    report = null;
  });

  const plotBox = (card: HTMLElement): HTMLElement =>
    card.querySelector<HTMLElement>('[style*="height: 140px"]')!;

  it('keeps the drawing out of the flow of its box, so the drawing cannot hold the card wide', () => {
    const card = draw(chart({ kind: 'bar' }));
    expect(plotBox(card).firstElementChild?.className).toContain('absolute');
  });

  it('draws the plot at the width the box is measured at, and follows it when the card narrows', () => {
    const card = draw(chart({ kind: 'bar' }));
    act(() => report?.(680));
    expect(
      card.querySelector('svg.recharts-surface')?.getAttribute('width'),
    ).toBe('680');
    act(() => report?.(544));
    expect(
      card.querySelector('svg.recharts-surface')?.getAttribute('width'),
    ).toBe('544');
  });
});
