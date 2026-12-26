// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { click, dayCell } from '../__tests__/picker-dom';
import type { ActivityPreset, ActivityWindow } from './activity-window';
import { ChatScopeFilter } from './chat-scope-filter';
import type { ChatListScope } from './use-chat-run';

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  vi.useRealTimers();
});

const openRoot = mountRoots();

async function mount(
  scope: ChatListScope,
  onChange: (next: ChatListScope) => void,
  extra: {
    window?: ActivityWindow | null;
    preset?: ActivityPreset;
    onWindowChange?: (
      preset: ActivityPreset,
      window: ActivityWindow | null,
    ) => void;
    projectId?: string | null;
    onProjectChange?: (projectId: string | null) => void;
  } = {},
): Promise<HTMLElement> {
  ({ root, container: host } = openRoot());
  await act(async () => {
    root!.render(
      <ChatScopeFilter
        scope={scope}
        onChange={onChange}
        window={extra.window ?? null}
        preset={extra.preset ?? 'any'}
        onWindowChange={extra.onWindowChange ?? vi.fn()}
        projects={[
          { id: 'p-api', name: 'acme-api' },
          { id: 'p-web', name: 'acme-web' },
        ]}
        projectId={extra.projectId ?? null}
        onProjectChange={extra.onProjectChange ?? vi.fn()}
      />,
    );
  });
  return host;
}

const trigger = (container: HTMLElement): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>(
    'button[aria-label="Filter chats"]',
  )!;

const options = (container: HTMLElement): HTMLElement[] => [
  ...container.querySelectorAll<HTMLElement>('[role="option"]'),
];

describe('ChatScopeFilter', () => {
  it('reports the scope the pressed row names', async () => {
    const onChange = vi.fn();
    const container = await mount('active', onChange);
    await act(async () => {
      trigger(container).click();
    });

    await act(async () => {
      options(container)
        .find((el) => el.textContent === 'Show all')!
        .click();
    });

    expect(onChange).toHaveBeenCalledWith('all');
    // And it closes behind the press — a filter panel left standing covers the
    // list it just changed.
    expect(options(container)).toHaveLength(0);
  });

  it.each([
    ['acme-web', null, 'p-web'],
    ['All projects', 'p-web', null],
  ])('reports the project %s names', async (row, projectId, picked) => {
    const onProjectChange = vi.fn();
    const container = await mount('active', vi.fn(), {
      projectId,
      onProjectChange,
    });
    await act(async () => {
      trigger(container).click();
    });

    await act(async () => {
      options(container)
        .find((el) => el.textContent === row)!
        .click();
    });

    expect(onProjectChange).toHaveBeenCalledExactlyOnceWith(picked);
  });

  it('reports a window starting at local midnight for Today', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 16, 15, 30));
    try {
      const onWindowChange = vi.fn();
      const container = await mount('active', vi.fn(), { onWindowChange });
      await act(async () => {
        trigger(container).click();
      });

      await act(async () => {
        options(container)
          .find((el) => el.textContent === 'Today')!
          .click();
      });

      expect(onWindowChange).toHaveBeenCalledWith('today', {
        since: new Date(2026, 10, 16).toISOString(),
        until: null,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports no window for Any time', async () => {
    const onWindowChange = vi.fn();
    const container = await mount('active', vi.fn(), {
      onWindowChange,
      preset: 'today',
      window: { since: '2026-11-16T00:00:00.000Z', until: null },
    });
    await act(async () => {
      trigger(container).click();
    });

    await act(async () => {
      options(container)
        .find((el) => el.textContent === 'Any time')!
        .click();
    });

    expect(onWindowChange).toHaveBeenCalledWith('any', null);
  });

  it('applies a custom range picked from two day fields, each bounded by the other', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 16, 15, 30));
    const onWindowChange = vi.fn();
    const container = await mount('active', vi.fn(), { onWindowChange });
    await act(async () => {
      trigger(container).click();
    });
    await act(async () => {
      options(container)
        .find((el) => el.textContent === 'Custom range…')!
        .click();
    });

    const apply = (): HTMLButtonElement =>
      [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
        (el) => el.textContent === 'Apply',
      )!;
    const field = (label: string): HTMLElement =>
      document.body.querySelector(
        `[data-slot="date-field"][aria-label="${label}"]`,
      ) as HTMLElement;
    const pressDay = (day: Date): void => {
      const cell = dayCell(day);
      act(() => {
        cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        cell.click();
      });
    };

    expect(document.body.querySelector('input[type="date"]')).toBeNull();
    expect(apply().disabled).toBe(true);

    click(field('From'));
    pressDay(new Date(2026, 10, 10));
    expect(apply().disabled).toBe(true);
    expect(
      document.body.querySelector('[aria-label="Custom activity range"]'),
    ).not.toBeNull();

    click(field('To'));
    expect(dayCell(new Date(2026, 10, 9)).getAttribute('aria-disabled')).toBe(
      'true',
    );
    pressDay(new Date(2026, 10, 12));
    expect(apply().disabled).toBe(false);

    click(field('From'));
    expect(dayCell(new Date(2026, 10, 13)).getAttribute('aria-disabled')).toBe(
      'true',
    );
    pressDay(new Date(2026, 10, 10));

    await act(async () => {
      apply().click();
    });

    expect(onWindowChange).toHaveBeenCalledWith('custom', {
      since: new Date(2026, 10, 10).toISOString(),
      until: new Date(2026, 10, 13).toISOString(),
    });
  });
});
