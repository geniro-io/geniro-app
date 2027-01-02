// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../../__tests__/mount-into-document';
import { Select } from './select';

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

describe('Select on a narrow viewport', () => {
  afterEach(() => {
    narrow.phone = false;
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

  it('says under an option what the menu says there, a withheld one included', () => {
    narrow.phone = true;
    const el = render(
      <Select
        groups={[
          {
            items: [
              { value: 'mac', label: 'This Mac' },
              { value: 'dev', label: 'dev', subLabel: 'No answer' },
              {
                value: 'old',
                label: 'old',
                subLabel: 'Needs an update',
                disabled: true,
              },
            ],
          },
        ]}
        value="mac"
        onValueChange={vi.fn()}
        aria-label="Runs on"
      />,
    );

    open(el);

    expect(
      [
        ...document.querySelectorAll(
          '[data-slot="bottom-sheet"] [role="option"]',
        ),
      ].map(
        (option) =>
          option.querySelector('[data-slot="bottom-sheet-option-sublabel"]')
            ?.textContent,
      ),
    ).toEqual([undefined, 'No answer', 'Needs an update']);
  });

  it('states a long row value on a line of its own, and beside the label on a wide window', () => {
    const draw = (): HTMLElement =>
      render(
        <Select
          variant="row"
          rowLabel="Agent"
          rowValueUnder
          groups={AGENTS}
          value="claude"
          onValueChange={vi.fn()}
          aria-label="Agent"
        />,
      );
    const beside = (el: HTMLElement): string | undefined =>
      el.querySelector('[data-slot="value-row-value"]')?.textContent;

    expect(beside(draw())).toBe('claude');

    narrow.phone = true;
    const el = draw();
    expect(beside(el)).toBeUndefined();
    expect(el.textContent).toContain('claude');
  });
});
