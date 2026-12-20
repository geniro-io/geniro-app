// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { MemberDisclosureRow, MemberRow } from './member-row';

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

describe('MemberRow', () => {
  it('keeps room for the name and lets the marks give way first', () => {
    const host = mount(
      <MemberRow
        label="Open Mira"
        onOpen={() => {}}
        avatar={null}
        name="Mira"
        marks={<span data-slot="mark">first message</span>}
      />,
    );
    const name = [...host.querySelectorAll('span')].find(
      (span) => span.textContent === 'Mira',
    );
    const marks = host.querySelector('[data-slot="mark"]')?.parentElement;
    expect(name?.classList.contains('min-w-[64px]')).toBe(true);
    expect(marks?.classList.contains('overflow-hidden')).toBe(true);
    expect(marks?.classList.contains('min-w-0')).toBe(true);
  });

  it("lets a mark's 40px phone press stand above and below the name line, still cutting the marks sideways", () => {
    const host = mount(
      <MemberRow
        label="Open Mira"
        onOpen={() => {}}
        avatar={null}
        name="Mira"
        marks={<span data-slot="mark">Sign in</span>}
      />,
    );
    const marks = host.querySelector('[data-slot="mark"]')!.parentElement!;
    expect([...marks.classList]).toEqual(
      expect.arrayContaining([
        'max-sm:overflow-x-clip',
        'max-sm:overflow-y-visible',
      ]),
    );
  });

  it('opens the member from its press', () => {
    const onOpen = vi.fn();
    const host = mount(
      <MemberRow label="Open Tess" onOpen={onOpen} avatar={null} name="Tess" />,
    );
    act(() =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label="Open Tess"]')!
        .click(),
    );
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('draws the role, the meta and the size, and leaves out an empty role', () => {
    const host = mount(
      <MemberRow
        label="Open Mira"
        onOpen={() => {}}
        avatar={null}
        name="Mira"
        role="Manager"
        meta="claude · fable"
        size="~3.3k"
      />,
    );
    expect(host.textContent).toBe('MiraManagerclaude · fable~3.3k');

    act(() => root!.unmount());
    container!.remove();
    const bare = mount(
      <MemberRow
        label="Open Rae"
        onOpen={() => {}}
        avatar={null}
        name="Rae"
        role=""
      />,
    );
    expect(bare.textContent).toBe('Rae');
  });

  it('keeps the chips tone on the open member', () => {
    const host = mount(
      <MemberRow
        label="Open Tess"
        onOpen={() => {}}
        avatar={null}
        name="Tess"
        selected
      />,
    );
    const row = host.querySelector('[data-slot="member-row"]')!;
    expect(row.getAttribute('data-selected')).toBe('true');
    expect(row.className).toContain('bg-accent');
  });
});

describe('MemberRow markup', () => {
  it('keeps the default row markup the Teams list draws', () => {
    const host = mount(
      <MemberRow
        label="Open Mira"
        onOpen={() => {}}
        avatar={<i data-slot="face" />}
        name="Mira"
        role="Manager"
        marks={<span data-slot="mark">first message</span>}
      />,
    );
    const row = host.querySelector<HTMLElement>('[data-slot="member-row"]')!;
    expect(row.className).toContain('rounded-none px-[12px] py-[9px]');
    expect(
      host.querySelector('[data-slot="face"]')?.parentElement?.className,
    ).toBe('flex shrink-0 items-center');
    const name = [...host.querySelectorAll('span')].find(
      (span) => span.textContent === 'Mira',
    )!;
    expect(name.className).toBe(
      'min-w-[64px] truncate text-[13px] leading-[18px] font-medium max-sm:text-[15px]',
    );
    expect(name.parentElement?.className).toBe(
      'flex min-w-0 items-center gap-[6px]',
    );
    const role = [...host.querySelectorAll('span')].find(
      (span) => span.textContent === 'Manager',
    )!;
    expect(role.className).toBe(
      'truncate text-[12.5px] leading-[17px] text-muted-foreground max-sm:text-[13.5px]',
    );
  });
});

describe('MemberDisclosureRow', () => {
  it('draws no press when there is nothing to open', () => {
    const host = mount(
      <MemberDisclosureRow avatar={null} name="Mira" role="Manager" />,
    );
    expect(
      host.querySelector('[data-slot="member-disclosure-row"]'),
    ).not.toBeNull();
    expect(host.querySelector('button')).toBeNull();
  });

  it('opens its panel from its press, which reports the toggle', () => {
    const onToggle = vi.fn();
    const host = mount(
      <MemberDisclosureRow
        avatar={null}
        name="Mira"
        open={false}
        onToggle={onToggle}>
        <span>Character: careful</span>
      </MemberDisclosureRow>,
    );
    const press = host.querySelector<HTMLButtonElement>(
      'button[aria-expanded]',
    )!;
    expect(press.getAttribute('aria-expanded')).toBe('false');
    expect(
      host.querySelector('[data-slot="member-disclosure-panel"]'),
    ).toBeNull();
    act(() => press.click());
    expect(onToggle).toHaveBeenCalledTimes(1);

    act(() => {
      root!.render(
        <ul>
          <MemberDisclosureRow
            avatar={null}
            name="Mira"
            open
            onToggle={onToggle}>
            <span>Character: careful</span>
          </MemberDisclosureRow>
        </ul>,
      );
    });
    expect(
      host
        .querySelector('button[aria-expanded]')
        ?.getAttribute('aria-expanded'),
    ).toBe('true');
    expect(
      host.querySelector('[data-slot="member-disclosure-panel"]')?.textContent,
    ).toBe('Character: careful');
  });

  it('wraps a long run line in its part of the row, so the name keeps its place', () => {
    const host = mount(
      <MemberDisclosureRow
        avatar={null}
        name="Mira"
        run={['claude', 'Profile ~/a/very/long/folder (unnamed)']}
      />,
    );
    const run = [...host.querySelectorAll('span')].find((span) =>
      span.textContent?.startsWith('claude'),
    )!;
    expect(run.classList.contains('max-w-[60%]')).toBe(true);
    expect(run.classList.contains('[overflow-wrap:anywhere]')).toBe(true);
  });

  it('keeps each dot with the item beside it, in a box that clips the dot of an item standing first or last on a line', () => {
    const host = mount(
      <MemberDisclosureRow
        avatar={null}
        name="Mira"
        run={['claude', 'sonnet', 'Profile Work account']}
        approval={<span>Asks first</span>}
      />,
    );
    const box = host.querySelector<HTMLElement>('[data-slot="member-run"]')!;
    expect(box.classList.contains('overflow-hidden')).toBe(true);
    const list = box.firstElementChild as HTMLElement;
    expect(list.className).toContain('-mr-[10px]');
    expect(list.className).toContain('@max-[480px]:-ml-[10px]');
    const items = [...box.querySelectorAll('[data-slot="member-run-item"]')];
    expect(items.map((item) => item.firstChild?.textContent)).toEqual([
      'claude',
      'sonnet',
      'Profile Work account',
      'Asks first',
    ]);
    for (const item of items) {
      const dots = item.querySelectorAll('[aria-hidden="true"]');
      expect(dots).toHaveLength(1);
      expect(dots[0]?.textContent).toBe('·');
      expect(item.className).toContain('pr-[10px]');
      expect(item.className).toContain('@max-[480px]:pl-[10px]');
    }
    expect(items[3]!.className).toContain('block');
    expect(items[3]!.className).toContain('@max-[480px]:inline-block');
    expect(items[0]!.className).not.toContain('@max-[480px]:inline-block');
  });

  it('draws no run column for a row with neither parts nor approval', () => {
    const host = mount(<MemberDisclosureRow avatar={null} name="Mira" />);
    expect(host.querySelector('[data-slot="member-run"]')).toBeNull();
  });

  it('draws a gone row dimmed, with its name struck', () => {
    const host = mount(
      <MemberDisclosureRow avatar={null} name="Legacy bot" gone />,
    );
    const row = host.querySelector<HTMLElement>(
      '[data-slot="member-disclosure-row"]',
    )!;
    expect(row.getAttribute('data-gone')).toBe('true');
    expect(row.className).toContain('opacity-60');
    expect(host.querySelector('span.line-through')?.textContent).toBe(
      'Legacy bot',
    );
  });

  it('leaves a live row without a gone mark', () => {
    const host = mount(<MemberDisclosureRow avatar={null} name="Mira" />);
    const row = host.querySelector<HTMLElement>(
      '[data-slot="member-disclosure-row"]',
    )!;
    expect(row.hasAttribute('data-gone')).toBe(false);
  });
});
