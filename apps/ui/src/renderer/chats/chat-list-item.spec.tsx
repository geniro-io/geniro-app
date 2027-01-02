// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { controlOf } from '../debug/ui-freeze-recorder';
import { PracticeSampleContext } from '../practice/practice-sample-context';
import { ChatListItem } from './chat-list-item';
import { RUN_STATUS_META } from './run-status';
import type { ThreadLessonsMark } from './use-thread-lessons';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: { root: Root; container: HTMLElement }[] = [];

async function mount(ui: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('ul');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => {
    root.render(ui);
  });
  return container;
}

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function props(
  overrides: Partial<React.ComponentProps<typeof ChatListItem>> = {},
) {
  return {
    runId: 'run-1',
    label: 'Review team',
    status: 'completed' as const,
    lastMessage: 'All checks passed on the auth module.',
    lastActivityAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    createdAt: '2026-01-01T00:00:00.000Z',
    active: false,
    onActivate: vi.fn(),
    onRename: vi.fn(async () => {}),
    onDelete: vi.fn(),
    onArchive: vi.fn(),
    onUnarchive: vi.fn(),
    ...overrides,
  };
}

const PULL_REQUEST = {
  number: 70,
  title: 'builder polish',
  state: 'open' as const,
  isDraft: false,
  headRefName: 'fix/builder',
  isCrossRepository: false,
  headRepositoryOwner: 'someone',
  author: 'someone',
  url: 'https://github.com/o/r/pull/70',
  updatedAt: '2026-08-01T00:00:00Z',
  added: null,
  removed: null,
  changedFiles: null,
};

const inputOf = (container: HTMLElement): HTMLInputElement =>
  container.querySelector('input')!;

const buttonLabelled = (
  container: HTMLElement,
  label: string,
): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

/**
 * Right-click the row and read the menu rows the panel drew.
 *
 * The row draws Rename and Archive and nothing else, so every other action —
 * Pin, and the permanent Delete — is only observable through this.
 */
const openMenu = async (container: HTMLElement): Promise<string[]> => {
  await act(async () => {
    container
      .querySelector('li')!
      .dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
      );
  });
  return [...document.querySelectorAll('[role="option"]')].map(
    (row) => row.textContent?.trim() ?? '',
  );
};

const clickMenuRow = async (label: string): Promise<void> => {
  const row = [...document.querySelectorAll('[role="option"]')].find(
    (el) => el.textContent?.trim() === label,
  );
  await act(async () => {
    row!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
};

/** Rename is behind the row's menu: open it and press its Rename row. */
const startRename = async (container: HTMLElement): Promise<void> => {
  await openMenu(container);
  await clickMenuRow('Rename');
};

/** Type into the row's rename field the way React's value tracker sees it. */
async function typeInto(input: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function press(input: HTMLInputElement, key: string): Promise<void> {
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

describe('ChatListItem', () => {
  describe('row controls and the right-click menu', () => {
    it('draws exactly TWO controls on the row — archive and the ⋯ menu', async () => {
      // The row's hover swaps its time for these two; rename and the rest are
      // in the menu behind the ⋯ and the right-click.
      const container = await mount(
        <ChatListItem {...props({ onSetPinned: vi.fn() })} />,
      );
      expect(
        [...container.querySelectorAll('button[aria-label]')]
          .map((b) => b.getAttribute('aria-label'))
          // The row-activation overlay is a button too, and is not an action.
          .filter((l) => l !== 'Review team'),
      ).toEqual(['Archive Review team', 'More actions for Review team']);
    });

    // Reported from a phone: "I can't archive thread or do anything else like
    // change color". iOS fires no `contextmenu` and has no hover, so the row's
    // actions need a visible way in there.
    it('offers the whole menu behind a `⋯` button that a touch screen always shows', async () => {
      const onArchive = vi.fn();
      const onActivate = vi.fn();
      const container = await mount(
        <ChatListItem
          {...props({ onArchive, onActivate, onSetColor: vi.fn() })}
        />,
      );
      const more = buttonLabelled(container, 'More actions for Review team');
      // Shown exactly where there is no right-click and no hover.
      const actions = container.querySelector(
        '[data-slot="chat-row-actions"]',
      )!;
      expect(actions.className).toContain('max-sm:opacity-100');
      expect(actions.className).toContain('pointer-coarse:opacity-100');
      expect(actions.className).toContain('max-sm:static');

      await act(async () => {
        more.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(
        [...document.querySelectorAll('[role="option"]')].map(
          (row) => row.textContent?.trim() ?? '',
        ),
      ).toEqual(['Rename', 'Change colour', 'Archive']);
      // Opening the menu is not opening the thread.
      expect(onActivate).not.toHaveBeenCalled();

      await clickMenuRow('Archive');
      expect(onArchive).toHaveBeenCalledWith('run-1');
    });

    it('stands the buttons over the marks and the age, in room those always keep, and beside them on a touch screen', async () => {
      const container = await mount(<ChatListItem {...props()} />);
      const actions = container.querySelector<HTMLElement>(
        '[data-slot="chat-row-actions"]',
      )!;
      const end = container.querySelector<HTMLElement>(
        '[data-slot="chat-row-end"]',
      )!;

      expect(end.contains(container.querySelector('time'))).toBe(true);
      expect(end.classList.contains('sm:pointer-fine:min-w-[40px]')).toBe(true);
      expect(end.contains(actions)).toBe(false);
      for (const name of [
        'absolute',
        'max-sm:static',
        'pointer-coarse:static',
      ]) {
        expect(actions.classList.contains(name)).toBe(true);
      }
    });

    it('takes Archive OFF a touch screen rather than leaving it transparent', async () => {
      // At opacity 0 it would still take a tap, so a tap on a row's right edge
      // archived the thread instead of opening it; the phone has Archive in
      // the ⋯ menu.
      const container = await mount(<ChatListItem {...props()} />);
      const button = buttonLabelled(container, 'Archive Review team');
      expect(button.className).toContain('max-sm:hidden');
      expect(button.className).toContain('pointer-coarse:hidden');
    });

    it('offers Analyze chat on a live row and on an archived one', async () => {
      const onAnalyze = vi.fn();
      const container = await mount(<ChatListItem {...props({ onAnalyze })} />);
      expect(await openMenu(container)).toEqual([
        'Rename',
        'Analyze chat…',
        'Archive',
      ]);
      await clickMenuRow('Analyze chat…');
      expect(onAnalyze).toHaveBeenCalledWith('run-1');

      act(() => {
        document.body.innerHTML = '';
      });
      const shelved = await mount(
        <ChatListItem
          {...props({ onAnalyze, archived: true, onUnarchive: vi.fn() })}
        />,
      );
      onAnalyze.mockClear();
      expect(await openMenu(shelved)).toContain('Analyze chat…');
      await clickMenuRow('Analyze chat…');
      expect(onAnalyze).toHaveBeenCalledWith('run-1');
    });

    describe('Save lessons now reads the thread’s lessons state when the menu opens', () => {
      const reflectRow = (): HTMLButtonElement | undefined =>
        [
          ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
        ].find((el) => el.textContent?.trim().includes('lessons'));
      const settle = async (): Promise<void> => {
        await act(async () => {});
      };

      it('holds the item, labelled, while the thread has nothing new', async () => {
        const readLessonsMark = vi.fn(() =>
          Promise.resolve('nothing_new' as const),
        );
        const container = await mount(
          <ChatListItem
            {...props({
              onAnalyze: vi.fn(),
              onReflect: vi.fn(),
              readLessonsMark,
            })}
          />,
        );
        await openMenu(container);
        await settle();

        expect(readLessonsMark).toHaveBeenCalledWith('run-1');
        expect(reflectRow()?.textContent?.trim()).toBe(
          'Save lessons now (nothing new)',
        );
        expect(reflectRow()?.disabled).toBe(true);
      });

      it('shows it as working while a reflection on the thread is running', async () => {
        const readLessonsMark = vi.fn(() =>
          Promise.resolve('reflecting' as const),
        );
        const container = await mount(
          <ChatListItem {...props({ onReflect: vi.fn(), readLessonsMark })} />,
        );
        await openMenu(container);
        await settle();

        expect(reflectRow()?.textContent?.trim()).toBe('Saving lessons…');
        expect(reflectRow()?.disabled).toBe(true);
      });

      it('offers it, and starts the reflection, when the thread has something new', async () => {
        const onReflect = vi.fn();
        const readLessonsMark = vi.fn(() => Promise.resolve('ready' as const));
        const container = await mount(
          <ChatListItem {...props({ onReflect, readLessonsMark })} />,
        );
        await openMenu(container);
        await settle();

        expect(reflectRow()?.textContent?.trim()).toBe('Save lessons now');
        expect(reflectRow()?.disabled).toBe(false);
        await clickMenuRow('Save lessons now');
        expect(onReflect).toHaveBeenCalledWith('run-1');
      });

      it('is held while the read is pending, and not offered on a guess', async () => {
        let answer!: (mark: ThreadLessonsMark) => void;
        const readLessonsMark = vi.fn(
          () =>
            new Promise<ThreadLessonsMark>((resolve) => {
              answer = resolve;
            }),
        );
        const container = await mount(
          <ChatListItem {...props({ onReflect: vi.fn(), readLessonsMark })} />,
        );
        await openMenu(container);

        expect(reflectRow()?.textContent?.trim()).toBe('Save lessons now');
        expect(reflectRow()?.disabled).toBe(true);

        await act(async () => answer('ready'));
        expect(reflectRow()?.disabled).toBe(false);
      });

      it('keeps it offered when the state cannot be read, as the panel does', async () => {
        const readLessonsMark = vi.fn(() =>
          Promise.reject(new Error('daemon down')),
        );
        const container = await mount(
          <ChatListItem {...props({ onReflect: vi.fn(), readLessonsMark })} />,
        );
        await openMenu(container);
        await settle();

        expect(reflectRow()?.textContent?.trim()).toBe('Save lessons now');
        expect(reflectRow()?.disabled).toBe(false);
      });
    });

    it('asks for the state the row should END in, never a toggle', async () => {
      const onSetPinned = vi.fn();
      const container = await mount(
        <ChatListItem {...props({ pinned: false, onSetPinned })} />,
      );
      await openMenu(container);
      await clickMenuRow('Pin to top of group');
      expect(onSetPinned).toHaveBeenCalledWith('run-1', true);

      const pinnedRow = await mount(
        <ChatListItem {...props({ pinned: true, onSetPinned })} />,
      );
      await openMenu(pinnedRow);
      await clickMenuRow('Unpin');
      // The absolute state, so two windows pressing at once cannot each flip
      // the other's answer back.
      expect(onSetPinned).toHaveBeenLastCalledWith('run-1', false);
    });

    it('leaves a right-click to the PLATFORM while the name is being edited', async () => {
      // Every row action acts on a row the field currently owns, and cut/copy/
      // paste is what a right-click in a text field should raise.
      const container = await mount(
        <ChatListItem {...props({ onSetPinned: vi.fn() })} />,
      );
      await startRename(container);
      const event = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
      });
      await act(async () => {
        container.querySelector('li')!.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(false);
      expect(document.querySelector('[role="option"]')).toBeNull();
    });

    it('an ARCHIVED row offers unarchive on the row and DELETE only in the menu', async () => {
      // The one-way door was a hover button, which put the gesture that
      // destroys a run's history one click from the pointer's resting place.
      const container = await mount(
        <ChatListItem
          {...props({ archived: true, pinned: false, onSetPinned: vi.fn() })}
        />,
      );
      expect(
        container.querySelector('button[aria-label^="Delete "]'),
      ).toBeNull();
      expect(await openMenu(container)).toEqual([
        'Rename',
        'Unarchive',
        'Delete permanently',
      ]);
    });

    it('offers Move up and Move down only to a pinned row with a neighbour, and reports the way', async () => {
      const onMove = vi.fn();
      const alone = await mount(
        <ChatListItem {...props({ onMove, onSetPinned: vi.fn() })} canMoveUp />,
      );
      expect(await openMenu(alone)).not.toContain('Move up');
      act(() => {
        document.body.innerHTML = '';
      });

      const pinned = await mount(
        <ChatListItem
          {...props({ onMove, onSetPinned: vi.fn(), pinned: true })}
          canMoveDown
        />,
      );
      expect(await openMenu(pinned)).toEqual([
        'Rename',
        'Unpin',
        'Move up',
        'Move down',
        'Archive',
      ]);
      const up = [
        ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
      ].find((row) => row.textContent === 'Move up');
      expect(up?.disabled).toBe(true);
      await clickMenuRow('Move down');
      expect(onMove).toHaveBeenCalledExactlyOnceWith('run-1', 1);
    });
  });

  describe('move to group', () => {
    const GROUPS = [
      { id: 'g-billing', name: 'Billing', color: 'green' as const },
      { id: 'g-infra', name: 'Infra', color: 'blue' as const },
    ];
    const rowLabelled = (label: string): HTMLElement | undefined =>
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (row) =>
          row.querySelector('[data-slot="menu-item-label"]')?.textContent ===
          label,
      );
    const click = async (row: HTMLElement | undefined): Promise<void> => {
      await act(async () => {
        row!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    };
    const submenuLabels = (): string[] => {
      const child = [...document.querySelectorAll('[role="listbox"]')][1];
      return child
        ? [...child.querySelectorAll('[data-slot="menu-item-label"]')].map(
            (el) => el.textContent ?? '',
          )
        : [];
    };
    const keyOn = async (panel: Element, key: string): Promise<void> => {
      await act(async () => {
        panel.dispatchEvent(
          new KeyboardEvent('keydown', {
            key,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
    };

    it('offers Move to group only on a live row that can be filed', async () => {
      const plain = await mount(
        <ChatListItem {...props({ groups: GROUPS })} />,
      );
      expect(await openMenu(plain)).not.toContain('Move to group');

      const archived = await mount(
        <ChatListItem
          {...props({ groups: GROUPS, archived: true, onSetGroup: vi.fn() })}
        />,
      );
      await openMenu(archived);
      expect(rowLabelled('Move to group')).toBeUndefined();

      const fileable = await mount(
        <ChatListItem {...props({ groups: GROUPS, onSetGroup: vi.fn() })} />,
      );
      await openMenu(fileable);
      expect(rowLabelled('Move to group')).toBeDefined();
    });

    it('lists the groups and New group…, and files the thread into the picked one', async () => {
      const onSetGroup = vi.fn();
      const container = await mount(
        <ChatListItem
          {...props({
            groups: GROUPS,
            onSetGroup,
            onMoveToNewGroup: vi.fn(),
          })}
        />,
      );
      await openMenu(container);
      await click(rowLabelled('Move to group'));

      expect(submenuLabels()).toEqual(['Billing', 'Infra', 'New group…']);
      await click(rowLabelled('Infra'));
      expect(onSetGroup).toHaveBeenCalledWith('run-1', 'g-infra');
    });

    it('marks the current group, takes the thread out with No group, and ignores re-picking it', async () => {
      const onSetGroup = vi.fn();
      const container = await mount(
        <ChatListItem
          {...props({ groups: GROUPS, groupId: 'g-billing', onSetGroup })}
        />,
      );
      await openMenu(container);
      await click(rowLabelled('Move to group'));
      expect(submenuLabels()).toEqual(['Billing', 'Infra', 'No group']);
      expect(rowLabelled('Billing')?.getAttribute('aria-selected')).toBe(
        'true',
      );
      expect(rowLabelled('Infra')?.getAttribute('aria-selected')).toBe('false');

      await click(rowLabelled('Billing'));
      expect(onSetGroup).not.toHaveBeenCalled();

      await openMenu(container);
      await click(rowLabelled('Move to group'));
      await click(rowLabelled('No group'));
      expect(onSetGroup).toHaveBeenCalledWith('run-1', null);
    });

    it('files the thread with the keyboard alone', async () => {
      const onSetGroup = vi.fn();
      const container = await mount(
        <ChatListItem {...props({ groups: GROUPS, onSetGroup })} />,
      );
      await openMenu(container);
      const [panel] = document.querySelectorAll('[data-slot="menu-panel"]');
      await keyOn(panel!, 'ArrowDown');
      await keyOn(panel!, 'Enter');
      expect(submenuLabels()).toEqual(['Billing', 'Infra']);

      const submenu = document.querySelectorAll('[data-slot="menu-panel"]')[1];
      await keyOn(submenu!, 'ArrowDown');
      await keyOn(submenu!, 'Enter');
      expect(onSetGroup).toHaveBeenCalledWith('run-1', 'g-infra');
    });
  });

  describe('row colour', () => {
    /** A menu row by its label SLOT — a coloured row's hint joins its text. */
    const rowLabelled = (label: string): HTMLElement | undefined =>
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (row) =>
          row.querySelector('[data-slot="menu-item-label"]')?.textContent ===
          label,
      );
    const click = async (row: HTMLElement | undefined): Promise<void> => {
      await act(async () => {
        row!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    };
    /** The second level — the panel `Change colour` opened. */
    const submenuLabels = (): string[] => {
      const child = [...document.querySelectorAll('[role="listbox"]')][1];
      return child
        ? [...child.querySelectorAll('[data-slot="menu-item-label"]')].map(
            (el) => el.textContent ?? '',
          )
        : [];
    };

    it('opens the palette plus No colour, and reports the picked colour', async () => {
      const onSetColor = vi.fn();
      const container = await mount(
        <ChatListItem {...props({ onSetColor })} />,
      );
      await openMenu(container);
      await click(rowLabelled('Change colour'));

      expect(submenuLabels()).toEqual([
        'Blue',
        'Purple',
        'Green',
        'Orange',
        'Pink',
        'Indigo',
        'Teal',
        'Red',
        'No colour',
      ]);
      // An uncoloured row's picker says so: No colour is the current choice.
      expect(rowLabelled('No colour')?.getAttribute('aria-selected')).toBe(
        'true',
      );
      await click(rowLabelled('Teal'));
      expect(onSetColor).toHaveBeenCalledWith('run-1', 'teal');
    });

    it('clears a colour with No colour, and ignores picking the one it has', async () => {
      const onSetColor = vi.fn();
      const container = await mount(
        <ChatListItem {...props({ color: 'red', onSetColor })} />,
      );
      await openMenu(container);
      // The menu says where the row stands before anything is picked.
      expect(
        rowLabelled('Change colour')?.querySelector(
          '[data-slot="menu-item-hint"]',
        )?.textContent,
      ).toBe('Red');
      await click(rowLabelled('Change colour'));
      expect(rowLabelled('Red')?.getAttribute('aria-selected')).toBe('true');
      expect(rowLabelled('No colour')?.getAttribute('aria-selected')).toBe(
        'false',
      );
      await click(rowLabelled('Red'));
      // Re-picking the current colour would be a write that changes nothing.
      expect(onSetColor).not.toHaveBeenCalled();

      await openMenu(container);
      await click(rowLabelled('Change colour'));
      await click(rowLabelled('No colour'));
      expect(onSetColor).toHaveBeenCalledWith('run-1', null);
    });
  });

  it('stretches the ⋯ press target to 44px by the shared box on a phone and keeps the 22px button', async () => {
    const container = await mount(<ChatListItem {...props()} />);
    const more = container.querySelector<HTMLButtonElement>(
      '[data-slot="chat-row-more"]',
    )!;
    const names = more.className.split(/\s+/);

    expect(names).toEqual(
      expect.arrayContaining([
        'max-sm:after:h-touch',
        'max-sm:after:min-w-touch',
      ]),
    );
    expect(names).toContain('size-[22px]');
  });

  it('pins the relative time to the dates it stands for, on hover', async () => {
    // REPORTED against the archive: rows read "just now" and nothing said when
    // a thread was created, last worked in, or shelved.
    const container = await mount(
      <ChatListItem {...props()} archivedAt="2026-09-22T18:00:00.000Z" />,
    );
    const time = container.querySelector('time');
    expect(time?.getAttribute('title')).toContain('Created:');
    expect(time?.getAttribute('title')).toContain('Archived:');
    expect(time?.getAttribute('title')).toContain('Last activity:');
  });

  it('names the pull request the thread’s folder is on', async () => {
    const container = await mount(
      <ChatListItem
        {...props({
          pullRequest: PULL_REQUEST,
        })}
      />,
    );

    // A LABEL now, not a line: the glyph and the number, and nothing else.
    // REPORTED as "make chip with current pr in threads list smaller - just
    // icon and pr number" — the title was the row's whole width spent
    // restating text the row already carries on two other lines.
    const badge = container.querySelector('[data-slot="current-pull-request"]');
    expect(badge?.textContent).toContain('#70');
    expect(badge?.textContent).not.toContain('builder polish');
    // It is not LOST, only moved: the state word is undrawn too, so the
    // tooltip is the one place either can be read back.
    expect(badge?.getAttribute('title')).toContain('builder polish');
  });

  it('gives the marks their width and cuts the sentence', async () => {
    const container = await mount(
      <ChatListItem
        {...props({ pullRequest: PULL_REQUEST, scheduleId: 's1' })}
      />,
    );
    const classesOf = (slot: string): string[] =>
      container.querySelector(`[data-slot="${slot}"]`)!.className.split(/\s+/);

    expect(classesOf('chat-row-sub')).toEqual(
      expect.arrayContaining(['min-w-0', 'truncate']),
    );
    expect(classesOf('current-pull-request')).toContain('shrink-0');
    expect(classesOf('scheduled-run-mark')).toContain('shrink-0');
  });

  it('says a word for what it needs once, though its sentence opens with it', async () => {
    const sub = async (word: string, text: string): Promise<string | null> => {
      const container = await mount(
        <ChatListItem
          {...props({
            need: {
              count: 1,
              kind: 'question',
              action: null,
              word,
              text,
              still: null,
            },
          })}
        />,
      );
      return container.querySelector('[data-slot="chat-row-sub"]')!.textContent;
    };

    expect(await sub('Decide', 'Decide on the last two findings')).toBe(
      'Decide on the last two findings',
    );
    expect(await sub('Answer', 'Which colour?')).toBe('Answer · Which colour?');
    expect(await sub('Check', 'Checkout is slow')).toBe(
      'Check · Checkout is slow',
    );
  });

  it('draws the pull request as TEXT, never as a nested link', async () => {
    // The row is itself activatable: an anchor inside one is invalid markup
    // AND takes the row's click, so pressing the thread would open GitHub
    // instead of the chat the user aimed at.
    const container = await mount(
      <ChatListItem
        {...props({
          pullRequest: PULL_REQUEST,
        })}
      />,
    );

    expect(container.querySelector('a')).toBeNull();
  });

  it('spins the status icon and keeps the age while running', async () => {
    const container = await mount(
      <ChatListItem {...props({ status: 'running' })} />,
    );
    expect(
      container.querySelector('[data-status="running"].spinner-frames'),
    ).not.toBeNull();
    expect(container.querySelector('.animate-spin')).toBeNull();
    expect(
      container.querySelector('[role="img"]')?.getAttribute('aria-label'),
    ).toBe('running');
    expect(container.querySelector('time')?.textContent).toBe('5m');
  });

  it('rename opens an inline field IN the row — no dialog, and no activation', async () => {
    const p = props();
    const container = await mount(<ChatListItem {...p} />);
    expect(inputOf(container)).toBeNull();
    await startRename(container);
    const input = inputOf(container);
    // The name is edited where it is read: an input in the row, prefilled and
    // selected, and nothing was sent yet.
    expect(input).not.toBeNull();
    expect(input.value).toBe('Review team');
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('Review team'.length);
    expect(p.onRename).not.toHaveBeenCalled();
    expect(p.onActivate).not.toHaveBeenCalled();
  });

  it('Enter commits the trimmed name; Escape reverts without a request', async () => {
    const p = props();
    const container = await mount(<ChatListItem {...p} />);
    await startRename(container);
    await typeInto(inputOf(container), '  Auth deep-dive  ');
    await press(inputOf(container), 'Enter');
    expect(p.onRename).toHaveBeenCalledWith('run-1', 'Auth deep-dive');
    expect(inputOf(container)).toBeNull();

    await startRename(container);
    await typeInto(inputOf(container), 'Discarded');
    await press(inputOf(container), 'Escape');
    expect(inputOf(container)).toBeNull();
    expect(p.onRename).toHaveBeenCalledOnce();

    // Reopening starts from the run's CURRENT label, never the abandoned
    // "Discarded" draft. The deleted rename dialog pinned this; the behaviour
    // survived into the row (`setDraft(label)` on open) but nothing asserted
    // it, so removing that line left every test green.
    await startRename(container);
    expect(inputOf(container).value).toBe('Review team');
  });

  it('gives the keyboard back to the row when Escape or Enter ends the rename', async () => {
    const container = await mount(<ChatListItem {...props()} />);
    const row = (): HTMLButtonElement =>
      buttonLabelled(container, 'Review team');
    await startRename(container);
    await press(inputOf(container), 'Escape');
    expect(document.activeElement).toBe(row());

    await startRename(container);
    await typeInto(inputOf(container), 'Auth deep-dive');
    await press(inputOf(container), 'Enter');
    expect(document.activeElement).toBe(row());
  });

  it('keeps a held Enter off the row focus moved to', async () => {
    const container = await mount(<ChatListItem {...props()} />);
    await startRename(container);
    await typeInto(inputOf(container), 'Auth deep-dive');
    await press(inputOf(container), 'Enter');
    const repeat = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      repeat: true,
      bubbles: true,
      cancelable: true,
    });

    document.activeElement!.dispatchEvent(repeat);

    expect(repeat.defaultPrevented).toBe(true);
  });

  it('uses up the Enter that saves a name, so it cannot press the row focus moves to', async () => {
    const container = await mount(<ChatListItem {...props()} />);
    await startRename(container);
    const enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });

    await act(async () => {
      inputOf(container).dispatchEvent(enter);
    });

    expect(enter.defaultPrevented).toBe(true);
  });

  it('moves nothing when a field left by a click follows a refused Enter', async () => {
    const onRename = vi
      .fn()
      .mockRejectedValueOnce(new Error('refused'))
      .mockResolvedValue(undefined);
    const container = await mount(<ChatListItem {...props({ onRename })} />);
    await startRename(container);
    await typeInto(inputOf(container), 'Other name');
    await press(inputOf(container), 'Enter');

    await act(async () => inputOf(container).blur());

    expect(inputOf(container)).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('clicking away commits — the edit is not lost for leaving the field', async () => {
    const p = props();
    const container = await mount(<ChatListItem {...p} />);
    await startRename(container);
    await typeInto(inputOf(container), 'Clicked away');
    await act(async () => {
      // React's onBlur delegates from the native focusout event.
      inputOf(container).dispatchEvent(
        new FocusEvent('focusout', { bubbles: true }),
      );
    });
    expect(p.onRename).toHaveBeenCalledWith('run-1', 'Clicked away');
    expect(inputOf(container)).toBeNull();
  });

  it('a failed rename keeps the field open, carrying the reason', async () => {
    const p = props({
      onRename: vi.fn().mockRejectedValue(new Error('daemon PATCH failed')),
    });
    const container = await mount(<ChatListItem {...p} />);
    await startRename(container);
    await typeInto(inputOf(container), 'Auth deep-dive');
    await press(inputOf(container), 'Enter');
    // Closing would discard the typed name and hide the failure.
    expect(inputOf(container)).not.toBeNull();
    expect(inputOf(container).value).toBe('Auth deep-dive');
    expect(container.textContent).toContain('daemon PATCH failed');
  });

  it('a TEAM row on the desk offers rename and archive, and never delete', async () => {
    // RENAME is offered here now: the title is the run's own (the daemon names
    // a team run from its conversation, and the team's name is the
    // label chip), so renaming edits nothing in the library. The DELETE moved
    // behind the archive with the chats': it destroys one run's history, and
    // leaving it a hover-click away on the one row kind that had no shelf is
    // the arrangement archiving exists to end.
    const p = props();
    const container = await mount(<ChatListItem {...p} />);

    expect(await openMenu(container)).toContain('Rename');
    expect(buttonLabelled(container, 'Delete Review team')).toBeNull();
    expect(buttonLabelled(container, 'Archive Review team')).not.toBeNull();
    // The row still activates.
    expect(buttonLabelled(container, 'Review team')).not.toBeNull();
  });

  it('an ARCHIVED team row can still be destroyed — the door moved, it did not close', async () => {
    // Gating delete behind a kind is what once left these rows undeletable;
    // gating it behind the archive must not do the same thing again.
    const p = props({ archived: true });
    const container = await mount(<ChatListItem {...p} />);

    await openMenu(container);
    await clickMenuRow('Delete permanently');

    expect(p.onDelete).toHaveBeenCalledWith('run-1');
  });

  it('offers Archive on the desk and Unarchive + Delete in the archive', async () => {
    const desk = props();
    const deskRow = await mount(<ChatListItem {...desk} />);
    expect(buttonLabelled(deskRow, 'Archive Review team')).not.toBeNull();
    expect(buttonLabelled(deskRow, 'Unarchive Review team')).toBeNull();
    // The one-way door is NOT beside the reversible step — that is the whole
    // point of the split, so both halves are asserted, and both now in the
    // menu, where a row-button check would pass on either side and pin
    // nothing.
    expect(await openMenu(deskRow)).not.toContain('Delete permanently');

    const shelf = props({ archived: true });
    const shelfRow = await mount(<ChatListItem {...shelf} />);
    expect(buttonLabelled(shelfRow, 'Unarchive Review team')).not.toBeNull();
    expect(buttonLabelled(shelfRow, 'Archive Review team')).toBeNull();
    expect(await openMenu(shelfRow)).toContain('Delete permanently');
  });

  it('archive and unarchive ask the parent WITHOUT activating the row', async () => {
    const desk = props();
    const deskRow = await mount(<ChatListItem {...desk} />);
    await act(async () => {
      buttonLabelled(deskRow, 'Archive Review team').dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
    });
    expect(desk.onArchive).toHaveBeenCalledWith('run-1');
    expect(desk.onActivate).not.toHaveBeenCalled();

    const shelf = props({ archived: true });
    const shelfRow = await mount(<ChatListItem {...shelf} />);
    await act(async () => {
      buttonLabelled(shelfRow, 'Unarchive Review team').dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
    });
    expect(shelf.onUnarchive).toHaveBeenCalledWith('run-1');
    expect(shelf.onActivate).not.toHaveBeenCalled();
  });

  it('clicking the row activates it via a REAL button that keeps li semantics', async () => {
    const p = props();
    const container = await mount(<ChatListItem {...p} />);
    // The li keeps its listitem role (no role="button") — ARIA forbids the
    // nested rename control inside a button role.
    expect(container.querySelector('li')?.getAttribute('role')).toBeNull();
    const activate = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Review team"]',
    );
    expect(activate).not.toBeNull();
    await act(async () => {
      activate!.click();
    });
    expect(p.onActivate).toHaveBeenCalledOnce();
    expect(p.onActivate).toHaveBeenCalledWith('run-1');
  });
});

describe('ChatListItem — the running row never goes phrase-less', () => {
  it('says Working when the daemon has named nothing, and what it does once it has', async () => {
    const quiet = await mount(
      <ChatListItem {...props({ status: 'running', activity: null })} />,
    );
    const busy = await mount(
      <ChatListItem
        {...props({ status: 'running', activity: 'running Bash' })}
      />,
    );
    const sub = (el: HTMLElement): string | null =>
      el.querySelector('[data-slot="chat-row-sub"]')!.textContent;

    expect(sub(quiet)).toBe('Working');
    expect(sub(busy)).toBe('Working · running Bash');
  });

  it('marks an unseen row with the 6px attention dot before its age, and no wash', async () => {
    // REPORTED twice: the dot alone was missed at 6px and again at 10px. A
    // mark the size of a glyph competes with every other glyph on the rail,
    // so the row itself carries the signal now — which is what "дополнительная
    // линия или выделение" asked for.
    const container = await mount(
      <ChatListItem {...props({ unseen: true })} />,
    );
    const row = container.querySelector('li')!;

    expect(row.className).not.toContain('before:bg-attention');
    expect(row.className).not.toContain('bg-attention/10');
    const dot = row.querySelector('[data-slot="unseen-dot"]')!;
    expect(dot.getAttribute('aria-label')).toBe('not seen yet');
    expect(dot.className).toContain('size-[6px]');
    expect(dot.className).toContain('bg-attention');
    expect(dot.nextElementSibling?.tagName).toBe('TIME');
  });
});

describe('ChatListItem — the state glyph stays in the slot; an unread row wears the dot at the end of its title', () => {
  it.each(['running', 'held', 'monitoring'] as const)(
    'draws the %s glyph beside the unread dot, and only the dot goes once read',
    async (status) => {
      const label = RUN_STATUS_META[status].label;
      const container = await mount(
        <ChatListItem {...props({ status, unseen: true })} />,
      );
      const slot = container.querySelector('[data-slot="chat-row-glyph"]')!;

      expect(slot.querySelector(`[aria-label="${label}"]`)).not.toBeNull();
      expect(
        container.querySelector('[data-slot="unseen-dot"]'),
      ).not.toBeNull();

      const root = mounted[mounted.length - 1]!.root;
      await act(async () => {
        root.render(<ChatListItem {...props({ status, unseen: false })} />);
      });
      const readSlot = container.querySelector('[data-slot="chat-row-glyph"]')!;

      expect(readSlot.querySelector(`[aria-label="${label}"]`)).not.toBeNull();
      expect(container.querySelector('[data-slot="unseen-dot"]')).toBeNull();
    },
  );

  it('draws the question glyph, with no dot, for an unread row waiting on the user', async () => {
    const container = await mount(
      <ChatListItem {...props({ status: 'needs-input', unseen: true })} />,
    );
    const slot = container.querySelector('[data-slot="chat-row-glyph"]')!;

    expect(
      slot.querySelector(
        `[aria-label="${RUN_STATUS_META['needs-input'].label}"]`,
      ),
    ).not.toBeNull();
    expect(container.querySelector('[data-slot="unseen-dot"]')).toBeNull();
  });
});

describe('ChatListItem — a finish that waits on the user’s decision', () => {
  const need = {
    count: 1,
    kind: 'decision' as const,
    action: null,
    word: 'Merge',
    text: 'Merge #214 once the checks pass.',
    still: null,
  };
  const badgeOf = (el: HTMLElement): HTMLElement | null =>
    el.querySelector('[data-slot="chat-row-flag"]');
  const lineOf = (el: HTMLElement): string | null =>
    el.querySelector('[data-slot="chat-row-sub"]')!.textContent;

  it('keeps the live glyph of a thread on a monitor and names the decision before its line, the word said once after the wait too', async () => {
    const container = await mount(
      <ChatListItem
        {...props({
          status: 'monitoring',
          deciding: true,
          monitors: 1,
          need: {
            ...need,
            still: {
              status: 'monitoring',
              words: 'Waiting on a monitor',
              short: 'On a monitor',
            },
          },
        })}
      />,
    );
    const slot = container.querySelector('[data-slot="chat-row-glyph"]')!;
    const badge = badgeOf(container)!;

    expect(slot.getAttribute('data-status')).toBe('monitoring');
    expect(badge.textContent).toBe('needs your decision: Merge');
    expect(lineOf(container)).toBe(
      'waiting on a monitor · #214 once the checks pass.',
    );
    expect(container.querySelectorAll('[data-status="deciding"]')).toHaveLength(
      1,
    );
  });

  it('draws a finished thread with its own glyph and the flag in the badge alone', async () => {
    const container = await mount(
      <ChatListItem {...props({ deciding: true, need })} />,
    );
    const slot = container.querySelector('[data-slot="chat-row-glyph"]')!;

    expect(slot.getAttribute('data-status')).toBe('completed');
    expect(slot.querySelector('[data-status="deciding"]')).toBeNull();
    expect(badgeOf(container)!.textContent).toContain('Merge');
    expect(lineOf(container)).toBe('#214 once the checks pass.');
  });

  it.each([
    ['Check .gitignore before merging.', '.gitignore before merging.'],
    ['Check: the basket page', 'the basket page'],
    ['Check-in notes are due', 'Check-in notes are due'],
  ])(
    'takes no more than the separator with the word the badge says, from %j',
    async (text, line) => {
      const container = await mount(
        <ChatListItem
          {...props({
            deciding: true,
            need: { ...need, word: 'Check', text },
          })}
        />,
      );

      expect(lineOf(container)).toBe(line);
    },
  );

  it('says both that an answer did not go out and that a decision waits', async () => {
    const container = await mount(
      <ChatListItem
        {...props({
          deciding: true,
          need: {
            ...need,
            kind: 'unsent',
            word: 'Send again',
            text: 'Which colour?',
          },
        })}
      />,
    );

    expect(badgeOf(container)!.textContent).toBe('needs your decision: Decide');
    expect(lineOf(container)).toBe('Send again · Which colour?');
  });

  it('says what a chat waiting for its terminal waits for, as its header does', async () => {
    const container = await mount(
      <ChatListItem
        {...props({
          status: 'needs-input',
          awaiting: 'terminal',
          need: { ...need, kind: 'terminal', word: 'Close terminal' },
        })}
      />,
    );

    expect(lineOf(container)).toBe('Waiting for you to close its terminal');
  });

  it('puts no badge on a thread that asks a question', async () => {
    const container = await mount(
      <ChatListItem
        {...props({
          status: 'needs-input',
          need: { ...need, kind: 'question', word: 'Answer' },
        })}
      />,
    );

    expect(badgeOf(container)).toBeNull();
  });
});

describe('ChatListItem — a HELD row reads as live, not as history', () => {
  it('says what it waits on beside its age, never that it is idle', async () => {
    const container = await mount(
      <ChatListItem
        {...props({
          status: 'held',
          activity: 'waiting on 6 sub-agents',
        })}
      />,
    );

    expect(container.textContent).toContain('Waiting on 6 sub-agents');
    expect(container.textContent).not.toContain('idle');
    expect(container.querySelector('time')?.textContent).toBe('5m');
  });
});

describe('a title being worked out', () => {
  // The READER hop of `RunWire.notes`; the producer's is `persist-item.spec.ts`.
  describe('thread notes marker', () => {
    const marker = (container: HTMLElement): HTMLButtonElement | null =>
      container.querySelector<HTMLButtonElement>(
        '[data-slot="thread-notes-marker"] button',
      );

    it('marks a thread that has notes, naming them on the trigger', async () => {
      const container = await mount(
        <ChatListItem {...props({ notes: 'Ship after\nthe API review' })} />,
      );
      expect(marker(container)?.getAttribute('aria-label')).toBe(
        'Notes: Ship after the API review',
      );
    });

    it('shows the notes in the panel the marker opens', async () => {
      const container = await mount(
        <ChatListItem
          {...props({ notes: 'remember the flaky upload test' })}
        />,
      );
      await act(async () => {
        marker(container)!.focus();
      });
      const panel = document.querySelector('[aria-label="Chat notes"]');
      expect(panel?.textContent).toContain('remember the flaky upload test');
    });
  });
});

describe('ChatListItem — its marks', () => {
  describe('practice sample', () => {
    it('tags a sample thread and marks its row for the practice to find', async () => {
      const container = await mount(
        <PracticeSampleContext.Provider
          value={{
            runIds: new Set(['run-1']),
            projectId: null,
            teamSlug: null,
          }}>
          <ChatListItem {...props()} />
        </PracticeSampleContext.Provider>,
      );
      const row = container.querySelector('li')!;

      expect(row.getAttribute('data-practice-run')).toBe('run-1');
      expect(row.textContent).toContain('Sample');
    });
  });

  describe('source mark', () => {
    it('names the messenger the thread was started from, and stands on no other row', async () => {
      const marked = await mount(
        <ChatListItem {...props()} startedFrom="slack" />,
      );
      expect(
        marked.querySelector('[role="img"][aria-label="Started from Slack"]'),
      ).not.toBeNull();
      const plain = await mount(<ChatListItem {...props()} />);
      expect(plain.querySelector('[data-slot="source-mark"]')).toBeNull();
    });
  });

  describe('scheduled run mark', () => {
    it('opens the schedule that started the run, without opening the row', async () => {
      const onOpenSchedule = vi.fn();
      const onActivate = vi.fn();
      const container = await mount(
        <ChatListItem
          {...props({ onActivate })}
          scheduleId="s1"
          onOpenSchedule={onOpenSchedule}
        />,
      );
      const mark = buttonLabelled(container, 'Scheduled run');
      expect(mark.title).toBe('Scheduled run');
      await act(async () => {
        mark.click();
      });
      expect(onOpenSchedule).toHaveBeenCalledWith('s1');
      expect(onActivate).not.toHaveBeenCalled();
    });
  });
});

describe('ChatListItem — the freeze log names a press on the row', () => {
  it('as the chat row, never as the section around it', async () => {
    const container = await mount(<ChatListItem {...props({})} />);
    const row = buttonLabelled(container, 'Review team');
    expect(controlOf(row)).toBe('chat-row');
  });
});

describe('ChatListItem — a thread the manager awaits a reply from', () => {
  it('reads Awaiting reply on its glyph and second line, as its header and card say, not its finished state', async () => {
    const container = await mount(
      <ChatListItem {...props({ status: 'completed', awaitingReply: true })} />,
    );
    const glyph = container.querySelector<HTMLElement>(
      '[data-slot="chat-row-glyph"]',
    )!;
    expect(glyph.dataset.status).toBe('awaiting-reply');
    expect(
      glyph.querySelector('[role="img"]')!.getAttribute('aria-label'),
    ).toBe('Awaiting reply');
    expect(container.textContent).toContain('Awaiting reply');
    expect(container.textContent).not.toContain(
      'All checks passed on the auth module.',
    );
  });

  it('keeps a working thread’s own state though the manager awaits its reply', async () => {
    const container = await mount(
      <ChatListItem {...props({ status: 'running', awaitingReply: true })} />,
    );
    expect(
      container.querySelector<HTMLElement>('[data-slot="chat-row-glyph"]')!
        .dataset.status,
    ).toBe('running');
  });
});

describe('ChatListItem — a finger held on a phone’s row', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens the row’s menu as a sheet and opens no chat on the release; a drag does neither', async () => {
    stubPhoneViewport();
    vi.useFakeTimers();
    const onActivate = vi.fn();
    const container = await mount(
      <ChatListItem {...props({ onActivate, onSetPinned: vi.fn() })} />,
    );
    const row = buttonLabelled(container, 'Review team');
    const pointer = (type: string, clientX = 0): void => {
      const event = new MouseEvent(type, { bubbles: true, clientX });
      Object.assign(event, { pointerType: 'touch', pointerId: 1 });
      row.dispatchEvent(event);
    };
    const sheetRows = (): (string | null)[] =>
      [...document.querySelectorAll('[data-slot="composer-panel-row"]')].map(
        (el) => el.textContent,
      );

    act(() => {
      pointer('pointerdown');
      pointer('pointermove', 30);
      vi.advanceTimersByTime(1_000);
    });
    expect(sheetRows()).toEqual([]);

    act(() => {
      pointer('pointerdown');
      vi.advanceTimersByTime(500);
    });
    expect(sheetRows()).toEqual(['Rename', 'Pin to top of group', 'Archive']);
    act(() => {
      pointer('pointerup');
      row.click();
      vi.advanceTimersByTime(100);
    });
    expect(onActivate).not.toHaveBeenCalled();
  });
});

describe('a row whose thread is still working on a decision', () => {
  const need = {
    count: 1,
    kind: 'decision' as const,
    action: null,
    word: 'Decide',
    text: 'Try the build.',
  };
  const line = (el: HTMLElement): string | null | undefined =>
    el.querySelector('[data-slot="chat-row-sub"]')?.textContent;

  it('says so before what is to be decided, and only then', async () => {
    const working = await mount(
      <ChatListItem
        {...props({
          status: 'running',
          need: {
            ...need,
            still: {
              status: 'running',
              words: 'Still working',
              short: 'Still working',
            },
          },
        })}
      />,
    );
    const finished = await mount(
      <ChatListItem {...props({ need: { ...need, still: null } })} />,
    );

    expect(line(working)).toBe('Decide · still working · Try the build.');
    expect(line(finished)).toBe('Decide · Try the build.');
  });
});
