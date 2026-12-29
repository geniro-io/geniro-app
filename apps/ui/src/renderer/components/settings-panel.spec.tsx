// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SettingsList,
  SettingsPanel,
  SettingsPanelRow,
} from './settings-panel';
import { Switch } from './ui/switch';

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

describe('SettingsPanelRow', () => {
  it('makes the label press the control it names', () => {
    const onCheckedChange = vi.fn();
    act(() => {
      root.render(
        <SettingsPanel>
          <SettingsPanelRow
            label="Show system notifications"
            htmlFor="spec-notifications"
            description="Banners when an agent asks something.">
            <Switch
              id="spec-notifications"
              checked={false}
              onCheckedChange={onCheckedChange}
            />
          </SettingsPanelRow>
        </SettingsPanel>,
      );
    });

    // The whole reason the row takes `htmlFor` at all: the control moved to the
    // far side of the row, so the words are the large target and the switch is
    // the small one. A row that renders the label without the association reads
    // identically and cannot be clicked.
    act(() => {
      container
        .querySelector<HTMLLabelElement>('label')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('keeps an inline row on one line, its control at the right, at every width', () => {
    act(() => {
      root.render(
        <SettingsPanel>
          <SettingsPanelRow label="Keep the Mac awake while agents work">
            <button type="button">Toggle</button>
          </SettingsPanelRow>
        </SettingsPanel>,
      );
    });

    // jsdom computes no layout and resolves no container query, so the CLASS is
    // the mechanism: an inline row is a row at every width (no `flex-col`, no
    // container query that would stack it on a phone), and its control keeps the
    // right-hand end of that row.
    const row = container.querySelector<HTMLElement>(
      '[data-slot="settings-panel-row"]',
    );
    expect(row?.className).toContain('items-center');
    expect(row?.className).not.toContain('flex-col');
    expect(row?.className).not.toContain('@[26rem]');
    const control = row?.lastElementChild as HTMLElement | null;
    expect(control?.className).toContain('justify-end');
    expect(control?.className).not.toContain('@[26rem]');
  });

  it('puts a segmented choice under its label on a phone only', () => {
    act(() => {
      root.render(
        <SettingsPanel>
          <SettingsPanelRow layout="choice" label="Theme">
            <span>System Light Dark</span>
          </SettingsPanelRow>
        </SettingsPanel>,
      );
    });

    // The stacking is a phone-only utility (`max-sm:`): the row keeps its inline
    // `items-center` on a desktop and gains `flex-col` only below `sm`, so the
    // same row reverts to the beside-the-label layout if the class goes.
    const row = container.querySelector<HTMLElement>(
      '[data-slot="settings-panel-row"]',
    );
    expect(row?.classList.contains('items-center')).toBe(true);
    expect(row?.classList.contains('max-sm:flex-col')).toBe(true);
    expect(row?.classList.contains('flex-col')).toBe(false);
  });
});

describe('SettingsList', () => {
  it('is a real list, so its rows can be counted by something that cannot see them', () => {
    act(() => {
      root.render(
        <SettingsList aria-label="Saved prompts">
          <li>Review my diff</li>
          <li>Write the tests</li>
        </SettingsList>,
      );
    });

    // The whole reason this exists beside `SettingsPanel` rather than being a
    // variant of it: the two render the same surface, and a `<div>` here would
    // look identical while telling a screen reader nothing about how many
    // configurations the user has saved. `SettingsPanel` is a group of controls
    // and correctly is NOT a list.
    const list = container.querySelector('ul');
    expect(list).not.toBeNull();
    expect(list?.getAttribute('aria-label')).toBe('Saved prompts');
    expect(list?.querySelectorAll('li')).toHaveLength(2);
  });
});
