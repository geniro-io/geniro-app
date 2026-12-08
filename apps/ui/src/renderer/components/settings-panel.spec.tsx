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
  it('lets a long control give way to the label, never the label run under it', () => {
    act(() => {
      root.render(
        <SettingsPanel>
          <SettingsPanelRow label="Project" hint="Where the project lives.">
            <span>A project with a very long name</span>
          </SettingsPanelRow>
        </SettingsPanel>,
      );
    });

    const row = document.body.querySelector(
      '[data-slot="settings-panel-row"]',
    )!;
    expect(row.firstElementChild!.className).toContain('min-w-min');
    expect(row.lastElementChild!.className).not.toContain('shrink-0');
  });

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

  it('keeps a hint off the row behind a "?" that opens on keyboard focus', () => {
    act(() => {
      root.render(
        <SettingsPanel>
          <SettingsPanelRow
            label="Keep the Mac awake while agents work"
            hint="The display still turns off.">
            <button type="button">Toggle</button>
          </SettingsPanelRow>
        </SettingsPanel>,
      );
    });

    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="About Keep the Mac awake while agents work"]',
    );
    expect(trigger).not.toBeNull();
    expect(trigger?.querySelector('svg')).not.toBeNull();
    expect(container.textContent).not.toContain('The display still turns off.');

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
      trigger!.focus();
    });

    expect(
      container.querySelector('[data-slot="popover-panel"]')?.textContent,
    ).toBe('The display still turns off.');
  });

  it('renders no heading for a row that is not a setting', () => {
    act(() => {
      root.render(
        <SettingsPanel>
          <SettingsPanelRow>
            <button type="button">Send a test</button>
          </SettingsPanelRow>
        </SettingsPanel>,
      );
    });

    // A panel carries rows that ACT rather than set — the notification test,
    // the update buttons. Without this arm each would need a label invented to
    // give it one, which is how a screen grows words nobody needed.
    expect(container.querySelector('label')).toBeNull();
    expect(container.querySelector('button')?.textContent).toBe('Send a test');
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

  it('draws no "?" on an action row, whose button carries the hint', () => {
    act(() => {
      root.render(
        <SettingsPanel>
          <SettingsPanelRow
            label="Forget all"
            hint="Hide every entry from every agent."
            action>
            <button type="button" title="Hide every entry from every agent.">
              Forget all
            </button>
          </SettingsPanelRow>
        </SettingsPanel>,
      );
    });

    expect(container.querySelector('label')?.textContent).toBe('Forget all');
    expect(
      container.querySelector('button[aria-label="About Forget all"]'),
    ).toBeNull();
    expect(
      container.querySelector(
        'button[title="Hide every entry from every agent."]',
      ),
    ).not.toBeNull();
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

  it('stacks a block row, its label above the control', () => {
    act(() => {
      root.render(
        <SettingsPanel>
          <SettingsPanelRow layout="block" label="Theme">
            <span>swatches</span>
          </SettingsPanelRow>
        </SettingsPanel>,
      );
    });

    const row = container.querySelector<HTMLElement>(
      '[data-slot="settings-panel-row"]',
    );
    // A block row that kept the inline `items-center` would right-align a run of
    // swatches or a segmented control into a cell that cannot hold it.
    expect(row?.className).toContain('flex-col');
    expect(row?.className).not.toContain('items-center');
  });
});

describe('SettingsList', () => {
  it('is a real list, so its rows can be counted by something that cannot see them', () => {
    act(() => {
      root.render(
        <SettingsList aria-label="Fast actions">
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
    expect(list?.getAttribute('aria-label')).toBe('Fast actions');
    expect(list?.querySelectorAll('li')).toHaveLength(2);
  });

  it('wears the same enclosure as the panel, so two settings surfaces cannot drift', () => {
    act(() => {
      root.render(
        <>
          <SettingsPanel>
            <SettingsPanelRow label="A">
              <span>x</span>
            </SettingsPanelRow>
          </SettingsPanel>
          <SettingsList>
            <li>row</li>
          </SettingsList>
        </>,
      );
    });

    const panel = container.querySelector<HTMLElement>(
      '[data-slot="settings-panel"]',
    );
    const list = container.querySelector<HTMLElement>(
      '[data-slot="settings-list"]',
    );
    // Asserted as the classes they SHARE rather than as a literal string, so
    // the pin survives either one gaining something of its own — which the list
    // already has (`list-none`, `m-0`, `p-0`). What it catches is the enclosure
    // itself being respelled in one place and not the other: jsdom computes no
    // styles, so the emitted class is the observable, and here it is the whole
    // mechanism — one shared constant is the only thing keeping a radius or a
    // divider from diverging between the two surfaces.
    for (const shared of [
      'rounded-card',
      'bg-card',
      'divide-y',
      'divide-border',
    ]) {
      expect(panel?.className).toContain(shared);
      expect(list?.className).toContain(shared);
    }
  });
});
