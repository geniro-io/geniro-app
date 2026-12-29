// @vitest-environment jsdom
import { act, createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { ActionMenu } from './action-menu';
import type { MenuGroup } from './ui/menu';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const GROUPS: MenuGroup[] = [
  {
    items: [
      { value: 'import', label: 'Import notes…' },
      { value: 'export', label: 'Export notes…', disabled: true },
      { value: 'follow', label: 'Follow this', checked: true },
      { value: 'mute', label: 'Mute this', checked: false },
      { value: 'forget', label: 'Forget all notes…', tone: 'destructive' },
    ],
  },
];

function open(
  onSelect = vi.fn<(value: string) => void>(),
  onClose = vi.fn(),
): void {
  render(
    <ActionMenu
      open
      title="More about notes"
      groups={GROUPS}
      triggerRef={createRef<HTMLButtonElement>()}
      onSelect={onSelect}
      onClose={onClose}
    />,
  );
}

function rows(): HTMLButtonElement[] {
  return [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[data-slot="bottom-sheet"] [role="menu"] button',
    ),
  ];
}

function row(label: string): HTMLButtonElement {
  return rows().find((item) => item.textContent === label)!;
}

function press(target: HTMLElement): void {
  act(() => {
    target.click();
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ActionMenu on a phone', () => {
  it('draws every item as a row of a bottom sheet named by its title, and each runs', () => {
    stubPhoneViewport();
    const onSelect = vi.fn<(value: string) => void>();
    open(onSelect);

    const sheet = document.querySelector('[data-slot="bottom-sheet"]')!;
    expect(
      sheet.querySelector('[role="menu"]')?.getAttribute('aria-label'),
    ).toBe('More about notes');
    expect(rows()).toHaveLength(GROUPS[0]!.items.length);
    for (const label of [
      'Import notes…',
      'Follow this',
      'Mute this',
      'Forget all notes…',
    ]) {
      press(row(label));
    }
    expect(onSelect.mock.calls.map((call) => call[0])).toEqual([
      'import',
      'follow',
      'mute',
      'forget',
    ]);
  });

  it('runs nothing from a disabled item', () => {
    stubPhoneViewport();
    const onSelect = vi.fn<(value: string) => void>();
    open(onSelect);

    expect(row('Export notes…').disabled).toBe(true);
    press(row('Export notes…'));

    expect(onSelect).not.toHaveBeenCalled();
  });

  it('tells a checked choice from an unchecked one', () => {
    stubPhoneViewport();
    open();

    for (const [label, checked] of [
      ['Follow this', 'true'],
      ['Mute this', 'false'],
    ] as const) {
      expect(row(label).getAttribute('role'), label).toBe('menuitemcheckbox');
      expect(row(label).getAttribute('aria-checked'), label).toBe(checked);
    }
    expect(row('Import notes…').getAttribute('role')).toBe('menuitem');
  });

  it('moves through its items with the arrows, round the ends and past a disabled one', () => {
    stubPhoneViewport();
    open();
    const arrow = (key: string): string | null => {
      act(() => {
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', {
            key,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      return document.activeElement!.textContent;
    };

    expect(arrow('ArrowDown')).toBe('Import notes…');
    expect(arrow('ArrowDown')).toBe('Follow this');
    expect(arrow('ArrowUp')).toBe('Import notes…');
    expect(arrow('ArrowUp')).toBe('Forget all notes…');
    expect(arrow('ArrowDown')).toBe('Import notes…');
  });

  it('starts at the last item when the first arrow goes up', () => {
    stubPhoneViewport();
    open();
    act(() => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
      );
    });

    expect(document.activeElement).toBe(row('Forget all notes…'));
  });

  it('tones a destructive item apart from the others', () => {
    stubPhoneViewport();
    open();

    expect(row('Forget all notes…').className).toContain('text-destructive');
    expect(row('Import notes…').className).not.toContain('text-destructive');
  });
});

describe('ActionMenu with a search on a phone', () => {
  it('leaves the rows that match what is typed, and the ones that are no match candidates', () => {
    stubPhoneViewport();
    render(
      <ActionMenu
        open
        title="Add agent"
        searchPlaceholder="Find an agent"
        groups={[
          {
            items: [
              { value: 'ada', label: 'Ada' },
              { value: 'grace', label: 'Grace' },
            ],
          },
          { items: [{ value: 'new', label: 'New agent', action: true }] },
        ]}
        triggerRef={createRef<HTMLButtonElement>()}
        onSelect={() => undefined}
        onClose={() => undefined}
      />,
    );
    const field = document.querySelector<HTMLInputElement>(
      '[data-slot="bottom-sheet"] input[aria-label="Find an agent"]',
    )!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(field, 'gra');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(rows().map((item) => item.textContent)).toEqual([
      'Grace',
      'New agent',
    ]);
  });
});

describe('ActionMenu on a wide screen', () => {
  it('is a menu at its trigger, not a sheet', () => {
    const onSelect = vi.fn<(value: string) => void>();
    open(onSelect);

    expect(document.querySelector('[data-slot="bottom-sheet"]')).toBeNull();
    const option = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((item) => item.textContent === 'Import notes…')!;
    press(option);

    expect(onSelect).toHaveBeenCalledExactlyOnceWith('import');
  });
});
