// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MemberRow } from './member-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function mount(element: ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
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
