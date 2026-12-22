// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SettingsGroup, SettingsGroups } from './settings-group';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('SettingsGroup', () => {
  it('draws help as a "?" after the title that a press opens', () => {
    act(() => {
      root.render(
        <SettingsGroup
          title="Runs on"
          help="Tried in order when one can’t run.">
          <p>rows</p>
        </SettingsGroup>,
      );
    });

    const help = container.querySelector<HTMLButtonElement>(
      'button[aria-label="About Runs on"]',
    )!;
    expect(help.closest('header')?.querySelector('h2')?.textContent).toBe(
      'Runs on',
    );
    expect(container.querySelector('h2')?.getAttribute('title')).toBeNull();
    act(() => help.click());
    expect(document.body.textContent).toContain(
      'Tried in order when one can’t run.',
    );
    expect(
      document.body
        .querySelector('[data-slot="popover-panel"]')
        ?.getAttribute('tabindex'),
    ).toBe('-1');
  });

  it('keeps a wrapped line of the title row 11px below the line above it on a phone, clear of the "?" reach box', () => {
    act(() => {
      root.render(
        <SettingsGroup
          title="Servers"
          help="What the list holds."
          actions={<button type="button">Add server</button>}>
          <p>rows</p>
        </SettingsGroup>,
      );
    });

    const header = container.querySelector('header')!;
    expect(header.className).toContain('max-sm:gap-y-[11px]');
    expect(header.className).toContain('gap-[8px]');
  });
});
