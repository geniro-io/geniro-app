// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { click, dayCell } from '../__tests__/picker-dom';
import { ChatListMenu } from './chat-list-menu';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Props = React.ComponentProps<typeof ChatListMenu>;

function draw(props: Partial<Props> = {}): HTMLElement {
  return render(
    <ChatListMenu
      show="all"
      onShow={() => {}}
      waitingCount={4}
      waitingFailed={false}
      workingCount={0}
      preset="any"
      onWindowChange={() => {}}
      projects={[
        { id: 'p-api', name: 'acme-api' },
        { id: 'p-web', name: 'acme-web' },
      ]}
      projectId={null}
      onProjectChange={() => {}}
      onReset={() => {}}
      card={{ shown: true, onChange: () => {} }}
      onNewGroup={() => {}}
      onContinueSession={() => {}}
      {...props}
    />,
  );
}

const trigger = (el: HTMLElement): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>('button[aria-label^="Filter chats"]')!;

const rows = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>(
    '[data-slot="composer-panel-row"], [role="option"]',
  ),
];

const press = (text: string): void => {
  act(() =>
    rows()
      .find((row) => row.textContent?.startsWith(text))!
      .click(),
  );
};

const open = (el: HTMLElement): void => {
  act(() => trigger(el).click());
};

describe('ChatListMenu', () => {
  it('reports what the pressed row shows and closes behind it', () => {
    const onShow = vi.fn();
    open(draw({ onShow }));

    press('Archive');

    expect(onShow).toHaveBeenCalledExactlyOnceWith('archive');
    expect(rows()).toHaveLength(0);
  });

  it('counts what needs you, draws no number for none, and never a 0 for what did not load', () => {
    const hint = (text: string): string | null | undefined =>
      rows()
        .find((row) => row.textContent?.startsWith(text))
        ?.querySelector('[data-slot="composer-panel-row-hint"]')?.textContent;

    const el = draw();
    open(el);
    expect(hint('Needs you')).toBe('4');
    expect(hint('Working')).toBeUndefined();
    open(el);

    open(draw({ waitingCount: null, waitingFailed: true }));
    expect(hint('Needs you')).toBe('Did not load');
  });

  it('says in words what the list is narrowed to, and ✕ goes back to all chats', () => {
    const onReset = vi.fn();
    const el = draw({
      show: 'archive',
      preset: 'today',
      projectId: 'p-web',
      onReset,
    });

    expect(trigger(el).textContent).toBe('Archive · Today · acme-web');
    act(() =>
      el
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Show all chats"]',
        )!
        .click(),
    );
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(
      draw().querySelector('button[aria-label="Show all chats"]'),
    ).toBeNull();
  });

  it('turns the Needs you card without closing, and wears its number while it is hidden', () => {
    const onChange = vi.fn();
    const el = draw({ card: { shown: true, onChange } });
    expect(el.querySelector('[data-slot="count-badge"]')).toBeNull();
    open(el);

    press('Needs you card');

    expect(onChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(rows().length).toBeGreaterThan(0);
    expect(
      draw({ card: { shown: false, onChange } }).querySelector(
        '[data-slot="count-badge"]',
      )?.textContent,
    ).toBe('4');
  });

  it.each([
    ['acme-web', null, 'p-web'],
    ['All projects', 'p-web', null],
  ])('reports the project %s names', (row, projectId, picked) => {
    const onProjectChange = vi.fn();
    open(draw({ projectId, onProjectChange }));

    press('Project');
    press(row);

    expect(onProjectChange).toHaveBeenCalledExactlyOnceWith(picked);
  });

  it('reports a window starting at local midnight for Today, and none for Any time', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 16, 15, 30));
    const onWindowChange = vi.fn();
    const el = draw({ onWindowChange });
    open(el);
    press('Dates');
    press('Today');
    expect(onWindowChange).toHaveBeenLastCalledWith('today', {
      since: new Date(2026, 10, 16).toISOString(),
      until: null,
    });

    open(el);
    press('Dates');
    press('Any time');
    expect(onWindowChange).toHaveBeenLastCalledWith('any', null);
  });

  it('applies a custom range picked from two day fields, each bounded by the other', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 16, 15, 30));
    const onWindowChange = vi.fn();
    open(draw({ onWindowChange }));
    press('Dates');
    press('Custom range');

    const apply = (): HTMLButtonElement =>
      [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
        (el) => el.textContent === 'Apply',
      )!;
    const field = (label: string): HTMLElement =>
      document.body.querySelector<HTMLElement>(
        `[data-slot="date-field"][aria-label="${label}"]`,
      )!;
    const pressDay = (day: Date): void => {
      const cell = dayCell(day);
      act(() => {
        cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        cell.click();
      });
    };
    expect(apply().disabled).toBe(true);

    click(field('From'));
    pressDay(new Date(2026, 10, 10));
    expect(apply().disabled).toBe(true);

    click(field('To'));
    expect(dayCell(new Date(2026, 10, 9)).getAttribute('aria-disabled')).toBe(
      'true',
    );
    pressDay(new Date(2026, 10, 12));
    act(() => apply().click());

    expect(onWindowChange).toHaveBeenCalledExactlyOnceWith('custom', {
      since: new Date(2026, 10, 10).toISOString(),
      until: new Date(2026, 10, 13).toISOString(),
    });
  });

  it('opens as a sheet on a phone and goes a level in for the dates', () => {
    stubPhoneViewport();
    const onWindowChange = vi.fn();
    open(draw({ onWindowChange }));
    expect(
      document.body.querySelector('[data-slot="bottom-sheet"]'),
    ).not.toBeNull();

    press('Dates');
    press('This week');

    expect(onWindowChange.mock.lastCall?.[0]).toBe('this-week');
  });
});
