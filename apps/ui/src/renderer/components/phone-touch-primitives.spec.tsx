// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { SectionToggle } from '../chats/section-toggle';
import { ClampedText } from './clamped-text';
import { TEXT_ACTION_CLASS } from './read-only-text';
import { ShowAllButton } from './show-all';
import { TabStrip } from './tab-strip';
import { Button } from './ui/button';
import { Chip } from './ui/chip';
import {
  PHONE_TOUCH_REACH_CLASS,
  PHONE_TOUCH_REACH_TALL_CLASS,
} from './ui/touch-reach';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();
const names = (el: Element | null): string[] =>
  (el as HTMLElement).className.split(/\s+/);
const REACH = PHONE_TOUCH_REACH_CLASS.split(' ');
const TALL = PHONE_TOUCH_REACH_TALL_CLASS.split(' ');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the phone press reach of the shared primitives', () => {
  it('gives a worded button a 40px tall press box as wide as itself on a phone, and drops it with reach off', () => {
    const el = render(
      <>
        <Button data-testid="worded">Run now</Button>
        <Button data-testid="small" size="sm">
          Pause
        </Button>
        <Button data-testid="off" reach={false}>
          Close
        </Button>
        <Button data-testid="icon" size="icon" aria-label="More" />
      </>,
    );
    const worded = names(el.querySelector('[data-testid="worded"]'));
    expect(worded).toEqual(expect.arrayContaining(TALL));
    expect(worded).not.toContain('max-sm:after:min-w-touch');
    expect(names(el.querySelector('[data-testid="small"]'))).toEqual(
      expect.arrayContaining(TALL),
    );
    expect(names(el.querySelector('[data-testid="off"]'))).not.toContain(
      'max-sm:after:h-touch',
    );
    expect(names(el.querySelector('[data-testid="icon"]'))).not.toContain(
      'max-sm:after:h-touch',
    );
  });

  it('draws a header action as a 28px control that is a 40px tile on a phone', () => {
    const el = render(
      <>
        <Button
          data-testid="tile"
          variant="ghost"
          size="bar"
          aria-label="Search"
        />
        <Button data-testid="label" variant="ghost" size="bar-label">
          Change with chat
        </Button>
      </>,
    );
    const tile = names(el.querySelector('[data-testid="tile"]'));
    expect(tile).toEqual(
      expect.arrayContaining(['size-control', 'max-sm:size-touch']),
    );
    expect(tile).not.toContain('max-sm:after:h-touch');
    expect(tile).toContain('max-sm:focus-visible:outline-offset-[-2px]');
    const label = names(el.querySelector('[data-testid="label"]'));
    expect(label).toEqual(
      expect.arrayContaining(['h-control', 'max-sm:h-touch']),
    );
  });

  it('stands a tall box under every tab and pads the tab row inside the scrolling strip so it is not cut', () => {
    const el = render(
      <TabStrip
        tabs={[
          { id: 'a', label: 'Instructions' },
          { id: 'b', label: 'Settings' },
        ]}
        value="a"
        onSelect={() => {}}
        label="Sections"
        idPrefix="t"
      />,
    );
    for (const tab of el.querySelectorAll('[role="tab"]')) {
      expect(names(tab)).toEqual(
        expect.arrayContaining(PHONE_TOUCH_REACH_TALL_CLASS.split(' ')),
      );
    }
    expect(names(el.querySelector('[data-slot="tab-strip"]'))).toContain(
      'overflow-x-auto',
    );
    expect(names(el.querySelector('[role="tablist"]'))).toContain(
      'max-sm:py-[4px]',
    );
  });

  it('draws a list fold and a section header as rows 40px tall on a phone', () => {
    const el = render(
      <>
        <ShowAllButton
          row
          slot="section-fold"
          total={20}
          limit={0}
          expanded={false}
          noun="chats"
          label="Show 20 more"
          onToggle={() => {}}
        />
        <SectionToggle
          slot="ungrouped-label"
          open
          onToggle={() => {}}
          label="Ungrouped"
          count={3}
        />
      </>,
    );
    const fold = names(el.querySelector('[data-slot="section-fold"]'));
    expect(fold).toEqual(
      expect.arrayContaining(['w-full', 'max-sm:min-h-touch']),
    );
    expect(fold).not.toContain('max-sm:after:h-touch');
    expect(
      el.querySelector('[data-slot="section-fold"] [data-slot="fold-chevron"]'),
    ).toBeTruthy();
    expect(names(el.querySelector('[data-slot="ungrouped-label"]'))).toEqual(
      expect.arrayContaining(['max-sm:min-h-touch', 'max-sm:mb-[2px]']),
    );
  });
});
