// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { pressRowMenuItem, rowMenuLabels } from '../__tests__/row-menu';
import {
  dismissCardAction,
  ThreadCardActions,
  type ThreadCardSecondaryAction,
  ThreadPopOutButton,
} from './thread-card-actions';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const button = (el: HTMLElement, name: string): HTMLButtonElement | null =>
  el.querySelector<HTMLButtonElement>(`[data-slot="card-${name}"]`);

const moreOf = (el: HTMLElement): HTMLButtonElement => button(el, 'more')!;

const slotsOf = (el: HTMLElement): (string | undefined)[] =>
  [...el.querySelectorAll('button')].map((node) => node.dataset.slot);

function secondaryOf(
  onArchive: () => void,
  onDismiss: () => void,
): ThreadCardSecondaryAction[] {
  const archive: ThreadCardSecondaryAction = {
    value: 'archive',
    word: 'Archive',
    label: 'Archive Otter',
    title: 'Archive this finished thread',
    icon: null,
    onPress: onArchive,
  };
  return [dismissCardAction('Otter', onDismiss), archive];
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ThreadPopOutButton', () => {
  it('draws one icon button named for its thread, with its tooltip', () => {
    const el = render(
      <ThreadPopOutButton slot="card" title="Otter" onPopOut={vi.fn()} />,
    );
    const popOut = button(el, 'new-popup');
    expect(popOut?.getAttribute('aria-label')).toBe(
      'Open Otter in a new popup',
    );
    expect(popOut?.title).toBe(
      "Open this thread's chat in a window of its own",
    );
    expect(popOut?.textContent).toBe('');
  });

  it('calls its callback once when pressed', () => {
    const onPopOut = vi.fn();
    const el = render(
      <ThreadPopOutButton slot="card" title="Otter" onPopOut={onPopOut} />,
    );
    act(() => button(el, 'new-popup')!.click());
    expect(onPopOut).toHaveBeenCalledTimes(1);
  });

  it('draws nothing where the view cannot pop a thread out', () => {
    const el = render(
      <ThreadPopOutButton slot="card" title="Otter" onPopOut={null} />,
    );
    expect(el.querySelector('button')).toBeNull();
  });
});

describe('ThreadCardActions', () => {
  it('draws Open chat and Go to thread, and no ⋯ on a wide screen when nothing is secondary', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onGoTo={vi.fn()}
      />,
    );
    expect(slotsOf(el)).toEqual(['card-open-chat', 'card-go']);
    expect(button(el, 'open-chat')?.textContent).toBe('Open chat');
    expect(button(el, 'go')?.textContent).toBe('Go to thread');
  });

  it('draws the secondary presses as buttons of the row on a wide screen, with no ⋯', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onGoTo={vi.fn()}
        secondary={secondaryOf(vi.fn(), vi.fn())}
      />,
    );
    expect(slotsOf(el)).toEqual([
      'card-open-chat',
      'card-go',
      'card-dismiss',
      'card-archive',
    ]);
  });

  it('tells the two buttons apart by their tooltips', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onGoTo={vi.fn()}
      />,
    );
    expect(button(el, 'open-chat')?.title).toBe(
      "Open this thread's chat beside the page, without leaving it",
    );
    expect(button(el, 'go')?.title).toBe("Go to this thread's page in Chats");
  });

  it('names the thread in each button label', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onGoTo={vi.fn()}
      />,
    );
    expect([
      button(el, 'open-chat')?.getAttribute('aria-label'),
      button(el, 'go')?.getAttribute('aria-label'),
    ]).toEqual(['Open the chat of Otter', 'Go to Otter']);
  });

  it('calls each button its own callback', () => {
    const calls = { onOpen: vi.fn(), onGoTo: vi.fn() };
    const el = render(
      <ThreadCardActions slot="card" title="Otter" {...calls} />,
    );

    act(() => button(el, 'open-chat')!.click());
    expect(calls.onOpen).toHaveBeenCalledTimes(1);
    expect(calls.onGoTo).not.toHaveBeenCalled();

    act(() => button(el, 'go')!.click());
    expect(calls.onGoTo).toHaveBeenCalledTimes(1);
    expect(calls.onOpen).toHaveBeenCalledTimes(1);
  });

  it('draws no Open chat button where its callback is null', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={null}
        onGoTo={vi.fn()}
      />,
    );
    expect(button(el, 'open-chat')).toBeNull();
    expect(slotsOf(el)).toEqual(['card-go']);
  });

  it('draws no Go to thread button where its callback is null', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onGoTo={null}
      />,
    );
    expect(button(el, 'go')).toBeNull();
    expect(button(el, 'open-chat')).not.toBeNull();
  });

  it('draws the lead first, then the two ways in and the secondary presses on a wide screen', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        lead={
          <button type="button" data-slot="card-reply">
            Reply
          </button>
        }
        onOpen={vi.fn()}
        onGoTo={vi.fn()}
        secondary={secondaryOf(vi.fn(), vi.fn())}
      />,
    );
    expect(slotsOf(el)).toEqual([
      'card-reply',
      'card-open-chat',
      'card-go',
      'card-dismiss',
      'card-archive',
    ]);
  });

  it('on a phone, keeps the lead and the two ways in on the row and moves the secondary presses into ⋯, in order', async () => {
    stubPhoneViewport();
    const onArchive = vi.fn();
    const onDismiss = vi.fn();
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        lead={
          <button type="button" data-slot="card-reply">
            Reply
          </button>
        }
        onOpen={vi.fn()}
        onGoTo={vi.fn()}
        secondary={secondaryOf(onArchive, onDismiss)}
      />,
    );
    expect(slotsOf(el)).toEqual([
      'card-reply',
      'card-open-chat',
      'card-go',
      'card-more',
    ]);
    expect(moreOf(el).getAttribute('aria-label')).toBe(
      'More actions for Otter',
    );
    expect(await rowMenuLabels(moreOf(el))).toEqual(['Dismiss', 'Archive']);

    await pressRowMenuItem(moreOf(el), 'Archive');
    expect(onArchive).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('on a phone with nothing secondary, draws no ⋯ and no New popup', () => {
    stubPhoneViewport();
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onGoTo={vi.fn()}
      />,
    );
    expect(slotsOf(el)).toEqual(['card-open-chat', 'card-go']);
  });

  it('draws nothing when every callback is null and nothing is secondary', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={null}
        onGoTo={null}
      />,
    );
    expect(slotsOf(el)).toEqual([]);
  });
});
