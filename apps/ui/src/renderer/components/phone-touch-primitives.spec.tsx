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

  it('lets a caller place the button itself over the reach box', () => {
    const el = render(
      <Button data-testid="corner" className="absolute right-0">
        Expand
      </Button>,
    );
    const own = names(el.querySelector('[data-testid="corner"]'));
    expect(own).toContain('absolute');
    expect(own).not.toContain('relative');
    expect(own).toContain('max-sm:after:h-touch');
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

  it('gives an interactive chip the press box and leaves a static one alone', () => {
    const el = render(
      <>
        <Chip data-testid="picker" interactive>
          Opus
        </Chip>
        <Chip data-testid="fact">main</Chip>
      </>,
    );
    expect(names(el.querySelector('[data-testid="picker"]'))).toEqual(
      expect.arrayContaining(REACH),
    );
    expect(names(el.querySelector('[data-testid="fact"]'))).not.toContain(
      'max-sm:after:h-touch',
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

  it("gives Show more its fold chevron and a 40px press, the text's line unchanged", () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    const el = render(<ClampedText text="long" lines={2} slot="body" />);
    const toggle = el.querySelector('button')!;
    expect(toggle.textContent).toBe('Show more');
    expect(
      toggle
        .querySelector('[data-slot="fold-chevron"]')!
        .getAttribute('data-state'),
    ).toBe('closed');
    expect(names(toggle)).toEqual(expect.arrayContaining(REACH));
  });

  it('draws Show more as it was from sm up: the chevron and its gap only on a phone', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    const el = render(<ClampedText text="long" lines={2} slot="body" />);
    const toggle = el.querySelector('button')!;
    expect(
      toggle
        .querySelector('[data-slot="fold-chevron"]')!
        .getAttribute('class')!
        .split(/\s+/),
    ).toContain('sm:hidden');
    const own = names(toggle);
    expect(own).not.toContain('inline-flex');
    expect(own).not.toContain('gap-[3px]');
    expect(own).toEqual(
      expect.arrayContaining(['max-sm:inline-flex', 'max-sm:gap-[3px]']),
    );
  });

  it('gives a text action the press box', () => {
    expect(TEXT_ACTION_CLASS.split(' ')).toEqual(expect.arrayContaining(REACH));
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
