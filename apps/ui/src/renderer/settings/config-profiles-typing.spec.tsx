// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ConfigProfile } from '../../shared/contracts';
import type * as rowActionsModule from '../components/row-actions-menu';
import { ConfigProfileList } from './config-profiles';

const renders = vi.hoisted(() => ({ menu: 0 }));

vi.mock('../components/row-actions-menu', async (importOriginal) => {
  const actual = await importOriginal<typeof rowActionsModule>();
  return {
    ...actual,
    RowActionsMenu: (props: Parameters<typeof actual.RowActionsMenu>[0]) => {
      renders.menu += 1;
      return actual.RowActionsMenu(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE: ConfigProfile = {
  id: 'p1',
  name: 'Work',
  dir: '/Users/x/.claude-work',
  color: 'blue',
  agent: 'claude',
};

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function typeText(field: HTMLInputElement, text: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!;
  act(() => {
    setter.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('config profiles — typing redraws the name, not the list', () => {
  it('leaves the row menus alone while the name is typed, and saves it on leaving the field', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const changes: ConfigProfile[][] = [];
    act(() => {
      root!.render(
        <ConfigProfileList
          agent="claude"
          profiles={[PROFILE]}
          onChange={(next) => changes.push(next)}
          onPickDirectory={async () => null}
        />,
      );
    });
    const field = document.body.querySelector<HTMLInputElement>(
      'input[aria-label^="Name for"]',
    )!;
    const before = renders.menu;

    for (const text of ['Wo', 'Wor', 'Work2']) {
      typeText(field, text);
    }

    expect(field.value).toBe('Work2');
    expect(renders.menu).toBe(before);
    act(() => {
      field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(changes.at(-1)?.[0]?.name).toBe('Work2');
  });
});
