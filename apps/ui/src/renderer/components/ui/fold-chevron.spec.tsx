// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../../__tests__/mount-into-document';
import { FoldChevron } from './fold-chevron';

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

const chevron = (el: HTMLElement): SVGElement =>
  el.querySelector<SVGElement>('svg')!;

describe('FoldChevron', () => {
  it('turns when the same icon is re-rendered with the new state', () => {
    const el = render(<FoldChevron open={false} />);
    act(() => {
      root!.render(<FoldChevron open />);
    });
    expect(chevron(el).dataset.state).toBe('open');
    expect(chevron(el).getAttribute('class')).toContain('rotate-90');
  });

});
