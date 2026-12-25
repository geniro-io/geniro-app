// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { RunningTasks } from './running-tasks';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function readout(running: number | null): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(<RunningTasks running={running} />);
  });
  return container;
}

/**
 * What the board has working, on the board's own header.
 *
 * ASKED FOR there: "это «running» нужно, видимо, в хедер поместить рядом со
 * «автопилотом» и там какой-нибудь лодер показывать, если он работает."
 * It used to be counted on the intake column's autopilot band — the one column
 * a running card has by definition left — so the board read `2 running` under
 * a `To do` header reading `0`.
 */
describe('RunningTasks', () => {
  it('counts what is working, with a spinner for the eye', () => {
    const el = readout(2);

    expect(el.textContent).toContain('2 running');
    expect(el.querySelector('[data-slot="spinner"]')).not.toBeNull();
  });
});
