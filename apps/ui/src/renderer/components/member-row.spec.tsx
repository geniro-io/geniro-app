// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { MemberDisclosureRow } from './member-row';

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

  it('draws no run column for a row with neither parts nor approval', () => {
    const host = mount(<MemberDisclosureRow avatar={null} name="Mira" />);
    expect(host.querySelector('[data-slot="member-run"]')).toBeNull();
  });
});
