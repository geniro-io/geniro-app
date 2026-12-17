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

  it('puts the meter between the description and the footer, and draws no meter row without one', () => {
    const host = mount(
      <LibraryCard
        label="Open Atlas"
        onOpen={() => {}}
        top={null}
        description="Payments."
        meter={<span>12 tasks</span>}
        footer="Dev Team"
      />,
    );
    const meter = host.querySelector('[data-slot="library-card-meter"]');
    expect(meter?.textContent).toBe('12 tasks');
    expect(meter?.previousElementSibling?.textContent).toBe('Payments.');
    expect(meter?.nextElementSibling?.textContent).toBe('Dev Team');
    act(() => root?.unmount());

    const bare = mount(
      <LibraryCard
        label="Open Dev Team"
        onOpen={() => {}}
        top={null}
        description={null}
      />,
    );
    expect(bare.querySelector('[data-slot="library-card-meter"]')).toBeNull();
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

  it('keeps the aside whole and cuts the footer by default', () => {
    const host = mount(
      <LibraryCard
        label="Open Atlas"
        onOpen={() => {}}
        top={null}
        description={null}
        footer="Runs on a very long team name"
        footerAside={<span>2 running</span>}
      />,
    );
    const aside = host.querySelector('[data-slot="library-card-footer-aside"]');

    expect(aside?.className).toContain('shrink-0');
    expect(aside?.previousElementSibling?.className).toContain('min-w-0');
  });

  it('says No description in the hint colour when there is none', () => {
    const host = mount(
      <LibraryCard
        label="Open Atlas"
        onOpen={() => {}}
        top={null}
        description={null}
      />,
    );
    const line = Array.from(host.querySelectorAll('p')).find(
      (p) => p.textContent === 'No description',
    );
    expect(line?.className).toContain('text-hint');
    expect(line?.className).toContain('min-h-[36px]');
  });

  it('puts the menu in the aside slot, shown only while hovered or focused', () => {
    const host = mount(
      <LibraryCard
        label="Open Docs pair"
        onOpen={() => {}}
        top={null}
        aside={<span data-testid="pill" />}
        menu={<button type="button">More</button>}
        description="x"
      />,
    );
    const menu = host.querySelector('[data-slot="library-card-menu"]')!;
    const pill = host.querySelector('[data-testid="pill"]')!.parentElement!;
    expect(menu.className).toContain('opacity-0');
    expect(menu.className).toContain('group-hover/card:opacity-100');
    expect(pill.className).toContain('group-hover/card:opacity-0');
    expect(menu.className).toContain('row-start-1');
    expect(pill.className).toContain('row-start-1');
  });
});
