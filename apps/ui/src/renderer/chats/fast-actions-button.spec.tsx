// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FastAction } from '../../shared/contracts';
import { FastActionsButton } from './fast-actions-button';

let container: HTMLElement;
let root: Root;

const action = (over: Partial<FastAction> = {}): FastAction => ({
  id: 'fa-1',
  name: 'Review the branch',
  description: 'Review what changed on this branch and report findings.',
  ...over,
});

function mount(ui: React.ReactElement): void {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(ui));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const trigger = (): HTMLButtonElement | null =>
  container.querySelector<HTMLButtonElement>(
    '[data-slot="fast-actions-button"]',
  );

const rowNamed = (name: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
    el.textContent?.includes(name),
  );

describe('FastActionsButton', () => {
  it('draws nothing where there are no actions and no editor to add one', () => {
    mount(<FastActionsButton actions={[]} onPress={() => {}} />);
    expect(trigger()).toBeNull();
  });

  it('writes the chosen action into the message box and sends nothing', () => {
    const onPress = vi.fn();
    mount(
      <FastActionsButton
        actions={[action(), action({ id: 'fa-2', name: 'Write tests' })]}
        onPress={onPress}
      />,
    );
    act(() => trigger()?.click());
    const row = rowNamed('Write tests');
    expect(row).toBeDefined();
    act(() => row?.click());
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'fa-2' }),
    );
  });

  it('closes its menu on a second press, and opens it again on the third', () => {
    mount(<FastActionsButton actions={[action()]} onPress={() => {}} />);
    act(() => trigger()?.click());
    expect(trigger()?.getAttribute('aria-expanded')).toBe('true');
    expect(rowNamed('Review the branch')).toBeDefined();
    act(() => trigger()?.click());
    expect(trigger()?.getAttribute('aria-expanded')).toBe('false');
    expect(rowNamed('Review the branch')).toBeUndefined();
    act(() => trigger()?.click());
    expect(trigger()?.getAttribute('aria-expanded')).toBe('true');
    expect(rowNamed('Review the branch')).toBeDefined();
  });

  it('opens the fast-actions editor from its own menu entry', () => {
    const onManage = vi.fn();
    mount(
      <FastActionsButton
        actions={[action()]}
        onPress={() => {}}
        onManage={onManage}
      />,
    );
    act(() => trigger()?.click());
    const manage = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((el) => el.textContent?.includes('Manage fast actions'));
    act(() => manage?.click());
    expect(onManage).toHaveBeenCalledTimes(1);
  });
});
