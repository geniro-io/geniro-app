// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { KpiStrip, KpiTile } from './kpi-tile';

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

describe('KpiTile hero', () => {
  it('is a button that reports its pick as pressed and as a tone, never a ring', () => {
    const onSelect = vi.fn();
    const el = render(
      <KpiTile
        layout="hero"
        caption="Spent"
        value="$1.00"
        sub="$1.00 a day"
        trend={[1, 2, 3]}
        selected
        onSelect={onSelect}
      />,
    );
    const tile = el.querySelector<HTMLButtonElement>(
      'button[data-slot="kpi-tile"]',
    )!;
    expect(tile.getAttribute('aria-pressed')).toBe('true');
    expect(tile.className).toContain('bg-accent');
    expect(tile.className).not.toContain('ring');
    act(() => {
      tile.click();
    });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('draws the sub-figure and a sparkline under the figure', () => {
    const el = render(
      <KpiTile
        layout="hero"
        caption="Threads"
        value="108"
        sub="3.6 a day"
        trend={[1, 2, 3]}
        onSelect={() => {}}
      />,
    );
    expect(el.querySelector('[data-slot="kpi-sub"]')?.textContent).toBe(
      '3.6 a day',
    );
    expect(el.querySelector('[data-slot="kpi-sparkline"]')).not.toBeNull();
  });

  it('draws the sparkline in the caption row, where it gives way and the caption keeps its words', () => {
    const el = render(
      <KpiTile
        layout="hero"
        caption="Pull requests"
        value="12"
        trend={[1, 2, 3]}
        onSelect={() => {}}
      />,
    );
    const row = el.querySelector('[data-slot="kpi-caption-row"]');
    expect(row?.querySelector('[data-slot="kpi-sparkline"]')).not.toBeNull();
    const caption = row?.querySelector('span.truncate');
    expect(caption?.textContent).toBe('Pull requests');
    expect(caption?.classList).toContain('shrink-0');
    const sparkline = row?.querySelector('[data-slot="kpi-sparkline"]');
    expect(sparkline?.classList).toContain('shrink');
    expect(sparkline?.classList).toContain('min-w-0');
    expect(sparkline?.getAttribute('preserveAspectRatio')).toBe('none');
  });

  it('draws its footer in place of the sub-figure', () => {
    const el = render(
      <KpiTile
        layout="hero"
        caption="Outcomes"
        value="31 done"
        sub="accepted"
        footer={<span data-slot="probe-footer">bar</span>}
      />,
    );
    expect(el.querySelector('[data-slot="kpi-sub"]')).toBeNull();
    expect(
      el.querySelector('[data-slot="kpi-footer"] [data-slot="probe-footer"]'),
    ).not.toBeNull();
  });

  it('reads a figure nothing measured as a dash with its reason, not a zero', () => {
    const el = render(
      <KpiTile
        layout="hero"
        caption="Spent"
        value={null}
        sub="$0 a day"
        reason="cursor reported no cost"
        trend={[1, 2]}
      />,
    );
    expect(el.textContent).toContain('—');
    expect(el.querySelector('[data-slot="kpi-reason"]')?.textContent).toBe(
      'cursor reported no cost',
    );
    expect(el.querySelector('[data-slot="kpi-sub"]')).toBeNull();
    expect(el.querySelector('[data-slot="kpi-sparkline"]')).toBeNull();
  });

  it('keeps one fixed height across measured, unmeasured and loading', () => {
    const heights = (props: Partial<React.ComponentProps<typeof KpiTile>>) => {
      const el = render(
        <KpiTile layout="hero" caption="Spent" value="1" {...props} />,
      );
      const className = el.querySelector('[data-slot="kpi-tile"]')!.className;
      act(() => {
        root?.unmount();
      });
      el.remove();
      return className.match(/h-\[\d+px\]/)?.[0];
    };
    const measured = heights({ sub: 'x' });
    expect(measured).toBe('h-[92px]');
    expect(heights({ value: null, reason: 'why' })).toBe(measured);
    expect(heights({ loading: true })).toBe(measured);
  });

  it('draws the loading box as skeletons with no text', () => {
    const el = render(
      <KpiTile layout="hero" caption="Spent" value="" loading />,
    );
    expect(el.querySelectorAll('[data-slot="skeleton"]').length).toBe(3);
    expect(el.textContent).toBe('');
  });
});

describe('KpiStrip', () => {
  it('draws a hairline between tiles only when divided', () => {
    const el = render(
      <KpiStrip divided>
        <KpiTile layout="hero" caption="Runs" value="1" />
        <KpiTile layout="hero" caption="Cost" value="2" />
      </KpiStrip>,
    );
    const strip = el.querySelector('[data-slot="kpi-strip"]')!;
    expect(strip.getAttribute('data-divided')).toBe('true');
    expect(strip.className).toContain('gap-px');
    act(() => {
      root?.unmount();
    });
    el.remove();
    const plain = render(
      <KpiStrip>
        <KpiTile caption="Runs" value="1" />
      </KpiStrip>,
    );
    const plainStrip = plain.querySelector('[data-slot="kpi-strip"]')!;
    expect(plainStrip.getAttribute('data-divided')).toBe('false');
    expect(plainStrip.className).not.toContain('gap-px');
  });
});

describe('KpiTile strip', () => {
  it('keeps the team layout: caption, figure and note', () => {
    const el = render(
      <KpiTile
        caption="Cost"
        value="$4"
        note="incl. estimate"
        trend={[1, 2]}
      />,
    );
    expect(el.textContent).toContain('Cost');
    expect(el.textContent).toContain('incl. estimate');
    expect(el.querySelector('button')).toBeNull();
  });
});
