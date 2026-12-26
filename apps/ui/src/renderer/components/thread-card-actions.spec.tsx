// @vitest-environment jsdom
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
  it('draws Go to thread, and no ⋯ on a wide screen when nothing is secondary', () => {
    const el = render(
      <ThreadCardActions slot="card" title="Otter" onGoTo={vi.fn()} />,
    );
    expect(slotsOf(el)).toEqual(['card-go']);
    expect(button(el, 'go')?.textContent).toBe('Go to thread');
  });

  it('draws the secondary presses as buttons of the row on a wide screen, with no ⋯', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onGoTo={vi.fn()}
        secondary={secondaryOf(vi.fn(), vi.fn())}
      />,
    );
    expect(slotsOf(el)).toEqual(['card-go', 'card-dismiss', 'card-archive']);
  });

  it('on a phone, keeps the lead and the way in on the row and moves the secondary presses into ⋯, in order', async () => {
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
        onGoTo={vi.fn()}
        secondary={secondaryOf(onArchive, onDismiss)}
      />,
    );
    expect(slotsOf(el)).toEqual(['card-reply', 'card-go', 'card-more']);
    expect(moreOf(el).getAttribute('aria-label')).toBe(
      'More actions for Otter',
    );
    expect(await rowMenuLabels(moreOf(el))).toEqual(['Dismiss', 'Archive']);

    await pressRowMenuItem(moreOf(el), 'Archive');
    expect(onArchive).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('on a phone with nothing secondary, draws no ⋯', () => {
    stubPhoneViewport();
    const el = render(
      <ThreadCardActions slot="card" title="Otter" onGoTo={vi.fn()} />,
    );
    expect(slotsOf(el)).toEqual(['card-go']);
  });
});
