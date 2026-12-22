// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { LibraryCard } from './library-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function mount(element: ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(<ul>{element}</ul>);
  });
  return container;
}

describe('LibraryCard', () => {
  it('opens the item from its press, named by its label', () => {
    const onOpen = vi.fn();
    const host = mount(
      <LibraryCard
        label="Open Dev Team"
        onOpen={onOpen}
        top={null}
        title="Dev Team"
        description="Plans and builds."
      />,
    );
    const press = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Open Dev Team"]',
    )!;
    act(() => press.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('cuts the aside, not the footer, when the aside is the side that gives way', () => {
    const host = mount(
      <LibraryCard
        label="Open Atlas"
        onOpen={() => {}}
        top={null}
        description={null}
        footer="3 members"
        footerAside={<span>a very long project name</span>}
        footerGivesWay="aside"
      />,
    );
    const aside = host.querySelector('[data-slot="library-card-footer-aside"]');

    expect(aside?.className).toContain('min-w-0');
    expect(aside?.className).not.toContain('shrink-0');
    expect(aside?.previousElementSibling?.className).toContain('shrink-0');
  });

});
