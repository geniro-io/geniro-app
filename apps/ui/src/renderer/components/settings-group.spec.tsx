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
  it('draws a title with no tooltip and no "?" while the group has no help', () => {
    act(() => {
      root.render(
        <SettingsGroups>
          <SettingsGroup
            title="Notifications"
            description="How Geniro tells you an agent needs you.">
            <button type="button">Send a test</button>
          </SettingsGroup>
        </SettingsGroups>,
      );
    });

    const section = container.querySelector('section');
    expect(section?.getAttribute('aria-label')).toBe('Notifications');
    const heading = section?.querySelector('h2');
    expect(heading?.textContent).toBe('Notifications');
    expect(heading?.hasAttribute('title')).toBe(false);
    expect(section?.textContent).toContain(
      'How Geniro tells you an agent needs you.',
    );
    expect(
      container.querySelector('button[aria-label="About Notifications"]'),
    ).toBeNull();
  });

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

  it('draws the group actions at the right of its title row, above the rows', () => {
    act(() => {
      root.render(
        <SettingsGroup
          title="Entries"
          actions={<button type="button">New entry</button>}>
          <p data-testid="rows">rows</p>
        </SettingsGroup>,
      );
    });

    const actions = container.querySelector(
      '[data-slot="settings-group-actions"]',
    );
    expect(actions?.textContent).toBe('New entry');
    expect(actions?.closest('header')?.querySelector('h2')?.textContent).toBe(
      'Entries',
    );
    expect(actions?.className).toContain('ml-auto');
    expect(
      actions!.compareDocumentPosition(
        container.querySelector('[data-testid="rows"]')!,
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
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

  it('lets the group actions wrap inside their own box, so a row wider than the page wraps instead of overflowing', () => {
    act(() => {
      root.render(
        <SettingsGroup
          title="Servers"
          actions={
            <>
              <button type="button">Re-check</button>
              <button type="button">Add server</button>
              <button type="button">Move from your CLIs…</button>
            </>
          }>
          <p>rows</p>
        </SettingsGroup>,
      );
    });

    const actions = container.querySelector(
      '[data-slot="settings-group-actions"]',
    );
    expect(actions?.className).toContain('flex-wrap');
    expect(actions?.className).toContain('max-w-full');
    expect(actions?.className).toContain('min-w-0');
    expect(actions?.className).not.toContain('shrink-0');
  });
});
