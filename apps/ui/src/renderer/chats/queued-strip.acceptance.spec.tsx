// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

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
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <QueuedStrip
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

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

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

  it('keeps the image count whole on a row only waiting its turn', () => {
    expect(imageWordOf({}).className.split(' ')).not.toContain('max-sm:hidden');
  });

  it('still lets the standing "sends when the turn ends" give way first', () => {
    const el = render();

    expect(note(el).textContent).toBe('sends when the turn ends');
    expect(giveWay(el)).toEqual(['shrink-[1000]']);
  });
});

describe('the Edit and Remove of a row being sent', () => {
  it.each(['Edit queued message 1', 'Remove queued message 1'])(
    '%s reads as off, in the hint tone',
    (label) => {
      const el = render({ postingIds: new Set(['a']) });

      expect(button(el, label).getAttribute('aria-disabled')).toBe('true');
      expect(button(el, label).className).toContain(
        'aria-disabled:text-hint',
      );
    },
  );

  it.each(['Edit queued message 1', 'Remove queued message 1'])(
    '%s of a waiting row is not off',
    (label) => {
      const el = render();

      expect(button(el, label).getAttribute('aria-disabled')).toBe('false');
    },
  );
});
