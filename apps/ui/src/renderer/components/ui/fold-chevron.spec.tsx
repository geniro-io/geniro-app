// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { FoldChevron } from './fold-chevron';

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

const chevron = (el: HTMLElement): SVGElement =>
  el.querySelector<SVGElement>('svg')!;

describe('FoldChevron', () => {
  it('points right while its block is folded: state closed, no turn', () => {
    const svg = chevron(render(<FoldChevron open={false} />));
    expect(svg.dataset.state).toBe('closed');
    expect(svg.getAttribute('class')).toContain('lucide-chevron-right');
    expect(svg.getAttribute('class')).not.toContain('rotate-90');
  });

  it('points down while its block is open: state open, turned 90 degrees', () => {
    const svg = chevron(render(<FoldChevron open />));
    expect(svg.dataset.state).toBe('open');
    expect(svg.getAttribute('class')).toContain('lucide-chevron-right');
    expect(svg.getAttribute('class')).toContain('rotate-90');
  });

  it('turns when the same icon is re-rendered with the new state', () => {
    const el = render(<FoldChevron open={false} />);
    act(() => {
      root!.render(<FoldChevron open />);
    });
    expect(chevron(el).dataset.state).toBe('open');
    expect(chevron(el).getAttribute('class')).toContain('rotate-90');
  });

  it('carries its motion on the fast step, dropped under reduced motion', () => {
    const className = chevron(
      render(<FoldChevron open={false} />),
    ).getAttribute('class')!;
    expect(className).toContain('transition-transform');
    expect(className).toContain('duration-fast');
    expect(className).toContain('motion-reduce:transition-none');
  });

  it('takes the data-slot a caller names, and keeps the default one otherwise', () => {
    expect(
      chevron(render(<FoldChevron open={false} slot="thread-fold" />)).dataset
        .slot,
    ).toBe('thread-fold');
    expect(chevron(render(<FoldChevron open={false} />)).dataset.slot).toBe(
      'fold-chevron',
    );
  });

  it('keeps the caller’s size and colour beside the fold classes', () => {
    const className = chevron(
      render(<FoldChevron open={false} className="size-3 text-hint" />),
    ).getAttribute('class')!;
    expect(className).toContain('size-3');
    expect(className).toContain('text-hint');
  });
});
