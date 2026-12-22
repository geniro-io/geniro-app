// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { mountIntoDocument } from '../../__tests__/mount-into-document';
import { NOT_MEASURED } from '../stats-format';
import {
  categoryToken,
  ChartTooltip,
  SERIES,
  SINGLE_SERIES,
} from './chart-theme';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

describe('ChartTooltip', () => {
  it('says a figure was not measured rather than showing a blank', () => {
    // The chart itself can only draw a gap, and a gap is ambiguous — it reads
    // as "nothing happened" just as easily as "nobody reported this". The
    // tooltip is the one surface that can state which, so it must.
    const el = render(
      <ChartTooltip
        title="Monday, 10 August 2026"
        rows={[{ label: 'Spend', value: '', unmeasured: true }]}
      />,
    );

    // Read the VALUE cell, not the whole panel: the heading is a date, and
    // "10 August 2026" contains the digits an over-broad `not.toContain('0')`
    // would trip on — a failure about the test's own fixture, not the code.
    const value = el.querySelector('li span:last-child')?.textContent;
    expect(value).toBe(NOT_MEASURED);
    expect(value).not.toContain('0');
  });

  it('shows a measured zero as zero, not as unmeasured', () => {
    // `unmeasured` is passed explicitly rather than inferred from a falsy
    // value, so a genuine $0.00 — a subscription-priced turn — still reads as
    // the figure somebody actually reported.
    const el = render(
      <ChartTooltip
        title="Monday, 10 August 2026"
        rows={[{ label: 'Spend', value: '$0.00' }]}
      />,
    );

    expect(el.textContent).toContain('$0.00');
    expect(el.textContent).not.toContain(NOT_MEASURED);
  });
});

