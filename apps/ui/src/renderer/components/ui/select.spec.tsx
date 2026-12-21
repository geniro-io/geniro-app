// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../../__tests__/mount-into-document';
import { Select, type SelectGroup } from './select';

const narrow = vi.hoisted(() => ({ phone: false }));
vi.mock('../use-narrow-viewport', () => ({
  useNarrowViewport: () => narrow.phone,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const trigger = (el: HTMLElement): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>('[data-menu-trigger]')!;

const open = (el: HTMLElement): void => {
  act(() => {
    trigger(el).click();
  });
};

const options = (el: HTMLElement): HTMLElement[] => [
  ...el.querySelectorAll<HTMLElement>('[role="option"]'),
];

const AGENTS = [
  {
    label: 'Agents',
    items: [
      { value: 'claude', label: 'claude' },
      { value: 'cursor-agent', label: 'cursor-agent' },
    ],
  },
  {
    label: 'Teams',
    items: [{ value: 'team:review', label: 'Review team' }],
  },
];

describe('Select', () => {
  it('shows the selected option label on the trigger', () => {
    const el = render(
      <Select
        variant="ghost"
        groups={AGENTS}
        value="team:review"
        onValueChange={() => {}}
      />,
    );

    expect(trigger(el).textContent).toContain('Review team');
  });

  it('falls back to the placeholder when the value matches no option', () => {
    // A legacy run stored an approval mode the current menu no longer offers;
    // the trigger must not go blank and must not invent a label.
    const el = render(
      <Select
        groups={AGENTS}
        value={null}
        placeholder="cli default"
        onValueChange={() => {}}
      />,
    );

    expect(trigger(el).textContent).toContain('cli default');
  });

  it('lets the trigger show a shorter label than the menu row', () => {
    // The folder picker lists full paths (two checkouts of one repo share a
    // leaf name) but the chip has room for the leaf only.
    const el = render(
      <Select
        variant="ghost"
        groups={[{ items: [{ value: '/a/b/proj', label: '/a/b/proj' }] }]}
        value="/a/b/proj"
        triggerLabel="proj"
        onValueChange={() => {}}
      />,
    );

    expect(trigger(el).textContent).toContain('proj');
    expect(trigger(el).textContent).not.toContain('/a/b');
  });

  it('keeps the menu closed until the trigger is pressed', () => {
    const el = render(
      <Select groups={AGENTS} value="claude" onValueChange={() => {}} />,
    );

    expect(options(el)).toHaveLength(0);
    expect(trigger(el).getAttribute('aria-expanded')).toBe('false');

    open(el);

    expect(options(el).map((o) => o.textContent)).toEqual([
      'claude',
      'cursor-agent',
      'Review team',
    ]);
    expect(trigger(el).getAttribute('aria-expanded')).toBe('true');
  });

  it('reports the picked value and closes', () => {
    const onValueChange = vi.fn();
    const el = render(
      <Select groups={AGENTS} value="claude" onValueChange={onValueChange} />,
    );
    open(el);

    act(() => {
      options(el)[2]!.click();
    });

    expect(onValueChange).toHaveBeenCalledWith('team:review');
    expect(options(el)).toHaveLength(0);
  });

  it('marks only the current value as selected', () => {
    const el = render(
      <Select groups={AGENTS} value="cursor-agent" onValueChange={() => {}} />,
    );
    open(el);

    expect(options(el).map((o) => o.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
      'false',
    ]);
  });

  it('never marks an action row as the current value', () => {
    // "Choose folder…" is a command, not a choice — a checkmark on it would
    // claim the user had picked the browse row as their folder.
    const el = render(
      <Select
        groups={[
          {
            items: [{ value: 'browse', label: 'Choose folder…', action: true }],
          },
        ]}
        value="browse"
        onValueChange={() => {}}
      />,
    );
    open(el);

    expect(options(el)[0]!.getAttribute('aria-selected')).toBe('false');
  });

  it('does not open while disabled', () => {
    // `disabled` is a real state on this primitive (a chip whose choice is
    // genuinely unavailable); a menu that still opened would offer a choice
    // that cannot be committed.
    const el = render(
      <Select
        groups={AGENTS}
        value="claude"
        disabled
        onValueChange={() => {}}
      />,
    );

    open(el);

    expect(options(el)).toHaveLength(0);
  });
});

describe('Select’s field look', () => {
  it('answers a hover like the secondary button, keeping its open ring under the pointer', () => {
    const el = render(
      <Select groups={AGENTS} value="claude" onValueChange={() => {}} />,
    );

    expect(trigger(el).className.split(/\s+/)).toEqual(
      expect.arrayContaining([
        'is-hover:bg-card',
        'is-hover:shadow-[inset_0_0_0_1px_var(--border)]',
        'aria-expanded:is-hover:shadow-[inset_0_0_0_1.5px_var(--hint)]',
      ]),
    );
  });
});

describe('Select on a narrow viewport', () => {
  afterEach(() => {
    narrow.phone = false;
  });

  it('draws each row’s hint in the sheet as the menu does, a greyed row’s included', () => {
    narrow.phone = true;
    const groups: SelectGroup[] = [
      {
        items: [
          { value: 'main', label: 'main', hint: 'in geniro-app' },
          { value: 'dev', label: 'dev' },
          {
            value: 'browse',
            label: 'Choose a folder…',
            hint: 'On your Mac',
            disabled: true,
            action: true,
          },
        ],
      },
    ];
    const el = render(
      <Select
        groups={groups}
        value="main"
        onValueChange={() => {}}
        aria-label="Folder"
      />,
    );

    open(el);

    const rows = [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[data-slot="bottom-sheet"] [role="option"]',
      ),
    ];
    expect(
      rows.map(
        (row) =>
          row.querySelector('[data-slot="bottom-sheet-option-hint"]')
            ?.textContent ?? null,
      ),
    ).toEqual(['in geniro-app', null, 'On your Mac']);
    expect(rows[2]!.disabled).toBe(true);
  });

  it('opens the bottom sheet options instead of the menu', () => {
    narrow.phone = true;
    const onValueChange = vi.fn();
    const el = render(
      <Select
        groups={AGENTS}
        value="claude"
        onValueChange={onValueChange}
        aria-label="Agent"
      />,
    );

    open(el);

    expect(document.querySelector('[data-slot="menu-panel"]')).toBeNull();
    const sheetOptions = [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[data-slot="bottom-sheet"] [role="option"]',
      ),
    ];
    expect(sheetOptions.map((option) => option.textContent)).toEqual([
      'claude',
      'cursor-agent',
      'Review team',
    ]);

    act(() => {
      sheetOptions[1]!.click();
    });
    expect(onValueChange).toHaveBeenCalledWith('cursor-agent');
  });
});
