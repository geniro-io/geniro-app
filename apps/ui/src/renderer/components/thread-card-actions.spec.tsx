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

describe('ThreadCardActions', () => {
  it('draws Open chat, then Go to thread, then the ⋯ menu, and no New popup button', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onPopOut={vi.fn()}
        onGoTo={vi.fn()}
      />,
    );
    expect(
      [...el.querySelectorAll('button')].map((node) => node.dataset.slot),
    ).toEqual(['card-open-chat', 'card-go', 'card-more']);
    expect(button(el, 'open-chat')?.textContent).toBe('Open chat');
    expect(button(el, 'go')?.textContent).toBe('Go to thread');
  });

  it('tells the two buttons apart by their tooltips, and names the thread in the ⋯ trigger', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onPopOut={vi.fn()}
        onGoTo={vi.fn()}
      />,
    );
    expect(button(el, 'open-chat')?.title).toBe(
      "Open this thread's chat beside the page, without leaving it",
    );
    expect(button(el, 'go')?.title).toBe("Go to this thread's page in Chats");
    expect(moreOf(el).getAttribute('aria-label')).toBe(
      'More actions for Otter',
    );
    expect(moreOf(el).title).toBe('More actions for Otter');
  });

  it('names the thread in each button label', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onPopOut={vi.fn()}
        onGoTo={vi.fn()}
      />,
    );
    expect([
      button(el, 'open-chat')?.getAttribute('aria-label'),
      button(el, 'go')?.getAttribute('aria-label'),
    ]).toEqual(['Open the chat of Otter', 'Go to Otter']);
  });

  it('calls each button its own callback, and New popup from the ⋯ menu only', async () => {
    const calls = { onOpen: vi.fn(), onPopOut: vi.fn(), onGoTo: vi.fn() };
    const el = render(
      <ThreadCardActions slot="card" title="Otter" {...calls} />,
    );

    act(() => button(el, 'open-chat')!.click());
    expect(calls.onOpen).toHaveBeenCalledTimes(1);
    expect(calls.onPopOut).not.toHaveBeenCalled();
    expect(calls.onGoTo).not.toHaveBeenCalled();

    act(() => button(el, 'go')!.click());
    expect(calls.onGoTo).toHaveBeenCalledTimes(1);
    expect(calls.onPopOut).not.toHaveBeenCalled();

    await pressRowMenuItem(moreOf(el), 'New popup');
    expect(calls.onPopOut).toHaveBeenCalledTimes(1);
    expect(calls.onOpen).toHaveBeenCalledTimes(1);
    expect(calls.onGoTo).toHaveBeenCalledTimes(1);
  });

  it('offers New popup alone in the ⋯ menu', async () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onPopOut={vi.fn()}
        onGoTo={vi.fn()}
      />,
    );
    expect(await rowMenuLabels(moreOf(el))).toEqual(['New popup']);
  });

  it('draws no Open chat button where its callback is null', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={null}
        onPopOut={vi.fn()}
        onGoTo={vi.fn()}
      />,
    );
    expect(button(el, 'open-chat')).toBeNull();
    expect(button(el, 'go')).not.toBeNull();
    expect(moreOf(el)).not.toBeNull();
  });

  it('draws no Go to thread button where its callback is null', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onPopOut={vi.fn()}
        onGoTo={null}
      />,
    );
    expect(button(el, 'go')).toBeNull();
    expect(button(el, 'open-chat')).not.toBeNull();
  });

  it('draws no ⋯ where the view cannot pop a thread out', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onPopOut={null}
        onGoTo={vi.fn()}
      />,
    );
    expect(button(el, 'more')).toBeNull();
    expect(
      [...el.querySelectorAll('button')].map((node) => node.dataset.slot),
    ).toEqual(['card-open-chat', 'card-go']);
  });

  it('draws the lead first, then the two ways in, the secondary presses and the ⋯ menu last on a wide screen', () => {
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
        onPopOut={vi.fn()}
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
      'card-more',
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
        onPopOut={null}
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
    expect(await rowMenuLabels(moreOf(el))).toEqual(['Dismiss', 'Archive']);

    await pressRowMenuItem(moreOf(el), 'Archive');
    expect(onArchive).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('on a phone with nothing secondary, draws no ⋯ where nothing pops out', () => {
    stubPhoneViewport();
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onPopOut={null}
        onGoTo={vi.fn()}
      />,
    );
    expect(slotsOf(el)).toEqual(['card-open-chat', 'card-go']);
  });

  it('draws nothing when every callback is null', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={null}
        onPopOut={null}
        onGoTo={null}
      />,
    );
    expect(el.childElementCount).toBe(0);
    expect(el.textContent).toBe('');
  });
});
