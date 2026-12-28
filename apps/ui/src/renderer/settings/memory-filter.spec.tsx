// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { MemoryFilter, type MemoryFilterAxis } from './memory-filter';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

function axes(
  picked: { status?: string; type?: string; scope?: string } = {},
): [MemoryFilterAxis, ...MemoryFilterAxis[]] {
  return [
    {
      id: 'status',
      label: 'Show',
      value: picked.status ?? 'index',
      any: null,
      options: [
        { value: 'index', label: 'In every chat', hint: '9' },
        { value: 'forgotten', label: 'Forgotten', hint: '3' },
      ],
    },
    {
      id: 'type',
      label: 'Type',
      value: picked.type ?? 'any',
      any: 'any',
      options: [
        { value: 'any', label: 'Any type' },
        { value: 'feedback', label: 'Feedback' },
      ],
    },
    {
      id: 'scope',
      label: 'Who can read it',
      value: picked.scope ?? 'all',
      any: 'all',
      options: [
        { value: 'all', label: 'Anyone' },
        { value: 'billing', label: 'Billing' },
      ],
    },
  ];
}

function show(
  picked: Parameters<typeof axes>[0] = {},
  onPick = vi.fn(),
): HTMLButtonElement {
  const el = render(<MemoryFilter axes={axes(picked)} onPick={onPick} />);
  return el.querySelector<HTMLButtonElement>(
    'button[aria-label^="Filter notes"]',
  )!;
}

function press(target: HTMLElement): void {
  act(() => {
    target.click();
  });
}

function option(label: string): HTMLElement {
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (candidate) =>
      (
        candidate.querySelector('[data-slot="menu-item-label"]') ??
        candidate.firstElementChild
      )?.textContent === label,
  )!;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MemoryFilter', () => {
  it('says which notes are shown and counts no filter that filters nothing', () => {
    const button = show();

    expect(button.textContent).toBe('In every chat');
    expect(button.getAttribute('aria-label')).toBe(
      'Filter notes: In every chat',
    );
  });

  it('counts the filters on beyond the first, and names them all', () => {
    const button = show({
      status: 'forgotten',
      type: 'feedback',
      scope: 'billing',
    });

    expect(button.textContent).toBe('Forgotten+2');
    expect(button.getAttribute('aria-label')).toBe(
      'Filter notes: Forgotten, Feedback, Billing',
    );
  });

  it('on a Mac is a menu whose other axes open their values beside them', () => {
    const onPick = vi.fn();
    const button = show({}, onPick);

    press(button);
    expect(document.querySelector('[data-slot="bottom-sheet"]')).toBeNull();
    expect(
      option('Type').querySelector('[data-slot="menu-item-hint"]')?.textContent,
    ).toBe('Any type');
    expect(option('Feedback')).toBeUndefined();

    press(option('Type'));
    press(option('Feedback'));

    expect(onPick).toHaveBeenCalledExactlyOnceWith('type', 'feedback');
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('on a phone lists every axis in one sheet, and a pick keeps it open', () => {
    stubPhoneViewport();
    const onPick = vi.fn();
    const button = show({}, onPick);

    press(button);
    const sheet = document.querySelector('[data-slot="bottom-sheet"]')!;
    expect(
      [...sheet.querySelectorAll('[role="group"]')].map((group) =>
        group.getAttribute('aria-label'),
      ),
    ).toEqual(['Show', 'Type', 'Who can read it']);

    press(option('Forgotten'));
    press(option('Billing'));

    expect(onPick.mock.calls).toEqual([
      ['status', 'forgotten'],
      ['scope', 'billing'],
    ]);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(sheet.getAttribute('data-state')).toBe('open');
  });
});
