// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { mountIntoDocument } from '../../__tests__/mount-into-document';
import { ProgressRing } from './progress-ring';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

/** The arc's drawn length — the first number of its stroke-dasharray. */
function arcLength(el: HTMLElement): number {
  const arc = el.querySelectorAll('circle')[1]!;
  return Number(arc.getAttribute('stroke-dasharray')!.split(' ')[0]);
}

describe('ProgressRing', () => {
  it('draws the arc proportional to the fraction', () => {
    const half = render(<ProgressRing fraction={0.5} label="half" />);
    const full = render(<ProgressRing fraction={1} label="full" />);
    expect(arcLength(half)).toBeCloseTo(arcLength(full) / 2);
  });

});
