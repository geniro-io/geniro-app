// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { QueuedStrip } from './queued-strip';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const noop = (): void => {};

function render(
  props: Partial<ComponentProps<typeof QueuedStrip>> = {},
): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <QueuedStrip
        owner="run-1"
        messages={[
          {
            id: 'a',
            text: 'Also add a long note to the README about the release',
            images: [],
          },
        ]}
        turnInFlight
        paused={false}
        steerUnavailableReason={null}
        steerInterrupts={false}
        steerOutcomes={new Map()}
        advancing
        onEdit={noop}
        onRemove={noop}
        onReorder={noop}
        onSteer={noop}
        {...props}
      />,
    );
  });
  return container;
}

const openRoot = mountRoots();

const note = (el: HTMLElement): HTMLElement =>
  el.querySelector<HTMLElement>('[data-slot="queued-note"]')!;

/** The classes that decide whether the note gives up its width first. */
const giveWay = (el: HTMLElement): string[] =>
  note(el)
    .className.split(' ')
    .filter((token) => token === 'shrink-0' || token.startsWith('shrink-['));

const button = (el: HTMLElement, label: string): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

describe('a queued row’s own state at phone width', () => {
  it.each([
    ['is being sent', { postingIds: new Set(['a']) }, 'sending…'],
    [
      'was not taken mid-turn',
      { steerOutcomes: new Map([['a', { state: 'held' as const }]]) },
      'still queued',
    ],
    ['failed to send', { failedId: 'a' }, 'sending failed'],
  ])(
    'keeps its words whole when it %s, the message giving way',
    (_name, props, words) => {
      const el = render(props);

      expect(note(el).textContent).toBe(words);
      expect(giveWay(el)).toEqual(['shrink-0']);
    },
  );

  it('gives a message that failed to send a line of its own on a phone', () => {
    const el = render({ failedId: 'a' });
    const row = el.querySelector<HTMLElement>('[data-slot="queued-controls"]')!;
    const message = row.querySelector<HTMLElement>('[title]:not(button)')!;

    expect(row.className.split(' ')).toContain('max-sm:flex-wrap');
    expect(message.textContent).toContain('Also add a long note');
    expect(message.className).toMatch(/max-sm:basis-/);
    expect(message.className.split(' ')).toEqual(
      expect.arrayContaining([
        'max-sm:whitespace-pre-wrap',
        'max-sm:wrap-anywhere',
      ]),
    );
  });

  const imageWordOf = (props: Partial<ComponentProps<typeof QueuedStrip>>) => {
    const el = render({
      messages: [{ id: 'a', text: 'Screens', images: [1, 2] }],
      ...props,
    });
    return [...el.querySelectorAll('span')].find(
      (span) => span.textContent === ' images',
    )!;
  };

  it.each([
    ['is being sent', { postingIds: new Set(['a']) }],
    ['failed to send', { failedId: 'a' }],
  ])(
    'keeps only the number of its images on a phone, when it %s',
    (_name, props) => {
      const word = imageWordOf(props);

      expect(word.parentElement!.textContent).toBe('+2 images');
      expect(word.className.split(' ')).toContain('max-sm:hidden');
    },
  );
});

describe('the Edit and Remove of a row being sent', () => {
  it.each(['Edit queued message 1', 'Remove queued message 1'])(
    '%s of a waiting row is not off',
    (label) => {
      const el = render();

      expect(button(el, label).getAttribute('aria-disabled')).toBe('false');
    },
  );
});
