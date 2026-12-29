// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { aSavedAgent } from '../__fixtures__/saved-agents';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { AddAgentButton } from './add-agent-button';

const render = mountIntoDocument();

afterEach(() => {
  vi.unstubAllGlobals();
});

const NAMES = ['ada', 'bo', 'cy', 'di', 'eve', 'flo', 'gus', 'hal', 'ivy'];

describe('AddAgentButton — on a phone', () => {
  const open = (count: number, onAdd = vi.fn()): void => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const el = render(
      <AddAgentButton
        choices={NAMES.slice(0, count).map((id) => aSavedAgent(id))}
        onAdd={onAdd}
      />,
    );
    act(() => el.querySelector('button')!.click());
  };
  const search = (): HTMLInputElement | null =>
    document.querySelector('input[aria-label="Find an agent"]');
  const names = (): HTMLButtonElement[] => [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[data-slot="composer-panel-row"]',
    ),
  ];

  it('finds an agent of a long list by name and adds it', () => {
    const onAdd = vi.fn();
    open(9, onAdd);
    expect(names()).toHaveLength(9);

    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(search(), 'ev');
      search()!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(names().map((each) => each.textContent)).toEqual([
      expect.stringContaining('Eve'),
    ]);
    act(() => names()[0]!.click());
    expect(onAdd).toHaveBeenCalledWith('eve');
  });

  it('has no search over a list read at a glance', () => {
    open(3);
    expect(names()).toHaveLength(3);
    expect(search()).toBeNull();
  });
});
