// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Field } from './field';
import { HelpHint } from './help-hint';
import { SettingsGroup } from './settings-group';
import { SettingsPanel, SettingsPanelRow } from './settings-panel';
import { PHONE_TOUCH_REACH_TIGHT_CLASS } from './ui/touch-reach';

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

const reach = PHONE_TOUCH_REACH_TIGHT_CLASS.split(' ');

function trigger(label: string): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>(
    `button[aria-label="About ${label}"]`,
  );
  if (button === null) {
    throw new Error(`no "?" for ${label}`);
  }
  return button;
}

describe('HelpHint on a phone', () => {
  it('stretches the press target by the shared tight 40px box and leaves the glyph and the line around it alone', () => {
    act(() =>
      root.render(
        <div className="flex items-center gap-2">
          <span>Agents kept running</span>
          <HelpHint subject="Agents kept running">
            How many stay loaded.
          </HelpHint>
        </div>,
      ),
    );
    const button = trigger('Agents kept running');
    expect(button.className.split(' ')).toEqual(expect.arrayContaining(reach));
    expect(button.className).not.toMatch(
      /(^| )(p[xytblr]?|m[xytblr]?|size|h|w|min-h|min-w)-/,
    );
    const glyph = button.querySelector('svg');
    expect(glyph?.getAttribute('class')).toContain('size-[14px]');
  });

  it('draws the same press target for every place the "?" stands: a group, a setting row and a field', () => {
    act(() =>
      root.render(
        <div>
          <SettingsGroup title="Runs on" help="Tried in order.">
            <SettingsPanel>
              <SettingsPanelRow
                label="Idle minutes"
                hint="How long a CLI is kept.">
                <span>60</span>
              </SettingsPanelRow>
            </SettingsPanel>
          </SettingsGroup>
          <Field label="Folder" help="Where the agent works.">
            <input />
          </Field>
        </div>,
      ),
    );
    for (const subject of ['Runs on', 'Idle minutes', 'Folder']) {
      expect(trigger(subject).className.split(' '), subject).toEqual(
        expect.arrayContaining(reach),
      );
    }
  });

  it('still opens on a press and closes on a second one', () => {
    act(() =>
      root.render(<HelpHint subject="Folder">Where the agent works.</HelpHint>),
    );
    const button = trigger('Folder');
    act(() => button.click());
    expect(
      document.body.querySelector('[data-slot="popover-panel"]')?.textContent,
    ).toContain('Where the agent works.');
    act(() => button.click());
    expect(
      document.body.querySelector('[data-slot="popover-panel"]'),
    ).toBeNull();
  });
});
