// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { DiffFigures } from './diff-figures';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.JSX.Element): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root?.render(element);
  });
  return container;
}

/** The two figure spans in document order: added, then removed. */
function figures(host: HTMLElement): HTMLElement[] {
  return Array.from(host.querySelectorAll<HTMLElement>('span > span'));
}

const openRoot = mountRoots();

describe('DiffFigures', () => {
  it('draws a measured zero bare and muted, never as "+0" or "−0"', () => {
    // A zero asserts a measurement of nothing, which is a real answer, so it is drawn. It carries no
    // direction, so it has no sign, and no tone, since a pure addition is most of any diff.
    const [added, removed] = figures(
      render(<DiffFigures added={0} removed={0} />),
    );

    expect(added?.textContent).toBe('0');
    expect(removed?.textContent).toBe('0');
    expect(added?.className).toContain('text-muted-foreground');
    expect(removed?.className).toContain('text-muted-foreground');
  });

  it('signs a count that moved, in the tone of its direction', () => {
    const [added, removed] = figures(
      render(<DiffFigures added={12} removed={3} />),
    );

    expect(added?.textContent).toBe('+12');
    expect(added?.className).toContain('text-success');
    expect(removed?.textContent).toBe('−3');
    expect(removed?.className).toContain('text-destructive');
  });

  it('draws an unmeasured side as nothing, never as a zero', () => {
    // A zero here would claim the change measured nothing, which is not what happened: nothing was
    // measured at all. The other side keeps its own figure.
    // Drawn alone, it leaves no gap where the other would stand.
    expect(
      figures(render(<DiffFigures added={null} removed={4} />)).map(
        (side) => side.textContent,
      ),
    ).toEqual(['−4']);
  });
});
