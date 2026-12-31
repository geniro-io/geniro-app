// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import type { Root } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { typedWordsIn, wordsHolderOf } from '../components/overlay-closers';
import { dropQueuedEdits, editorOf } from './queued-edits';
import {
  QueuedStrip,
  type QueuedStripMessage,
  QueueSummary,
} from './queued-strip';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(element);
  });
  return container;
}

function rerender(element: React.ReactElement): void {
  act(() => {
    root!.render(element);
  });
}

const openRoot = mountRoots();

beforeEach(() => {
  localStorage.clear();
  dropQueuedEdits();
});

const message = (
  id: string,
  text: string,
  images: readonly unknown[] = [],
): QueuedStripMessage => ({ id, text, images });

const click = (el: Element | null): void => {
  act(() => {
    el!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
};

const byLabel = (label: string): HTMLButtonElement | null =>
  container?.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`,
  ) ?? null;

const pressKey = (el: Element, key: string): void => {
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
};

/**
 * Carry `from` over `to` — a `dragstart` on one row followed by a `dragover`
 * on the other.
 *
 * jsdom implements neither `DragEvent` nor `DataTransfer`, so the events are
 * plain bubbling `Event`s with a `dataTransfer` stub attached. That is enough
 * for what is being asserted — React reads the handler off the event's type and
 * the component only calls `setData`/`dropEffect` on it — and the alternative
 * would be asserting nothing about the gesture at all.
 */
const dragOver = (from: Element, to: Element): Event => {
  const dataTransfer = { setData: () => {}, effectAllowed: '', dropEffect: '' };
  const fire = (el: Element, type: string): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
    act(() => {
      el.dispatchEvent(event);
    });
    return event;
  };
  fire(from, 'dragstart');
  // The `dragover` is handed back so a test can read `defaultPrevented` off it,
  // which is the ONE observable that decides whether the browser plays its
  // snap-back animation when the button comes up.
  return fire(to, 'dragover');
};

const editor = (position: number): HTMLTextAreaElement | null =>
  container?.querySelector<HTMLTextAreaElement>(
    `textarea[aria-label="Edit queued message ${position}"]`,
  ) ?? null;

/** Type into the open editor and commit with the ⌘/Ctrl+Enter the field takes. */
function typeAndCommit(field: HTMLTextAreaElement, text: string): void {
  act(() => {
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!;
    setValue.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        metaKey: true,
        bubbles: true,
      }),
    );
  });
}

const noop = (): void => {};

/**
 * Props every test needs and none of them is about. `turnInFlight: true` is
 * the state this strip was written under — a queue exists because a turn is
 * running — so it is what keeps the Send-now assertions below meaning what
 * they meant before the pause was added.
 */
const base = { owner: 'run-1', paused: false, turnInFlight: true };

/** The queue as the composer draws it: its summary on the shelf, its rows in the composer's frame. */
function Both({
  onTogglePause = noop,
  ...strip
}: ComponentProps<typeof QueuedStrip> & {
  onTogglePause?: () => void;
}): React.JSX.Element {
  return (
    <>
      <QueueSummary
        count={strip.messages.length}
        paused={strip.paused}
        advancing={strip.advancing}
        awaitsAnswer={strip.awaitsAnswer}
        onTogglePause={onTogglePause}
      />
      <QueuedStrip {...strip} />
    </>
  );
}

/** Type into the open editor WITHOUT committing, so a control can do it. */
function type(field: HTMLTextAreaElement, text: string): void {
  act(() => {
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!;
    setValue.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** One of the editor's own controls, by its visible label. */
const control = (text: string): HTMLButtonElement | null =>
  [...(container?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
    (button) => button.textContent?.trim() === text,
  ) ?? null;

describe('QueuedStrip', () => {
  it('an empty edit CANCELS instead of blanking the message', () => {
    // Removal is its own control. Committing an empty string here would wipe
    // the text of an entry that may carry images, and the strip has no way to
    // show — or restore — an attachment whose message body has gone.
    const onEdit = vi.fn();
    render(
      <QueuedStrip
        {...base}
        messages={[message('a', 'keep me', [{}])]}
        steerUnavailableReason={null}
        onEdit={onEdit}
        onRemove={noop}
        onReorder={() => {}}
        onSteer={noop}
      />,
    );

    click(byLabel('Edit queued message 1'));
    typeAndCommit(editor(1)!, '   ');

    expect(onEdit).not.toHaveBeenCalled();
    expect(container!.textContent).toContain('keep me');
  });

  it('says the words typed over a queued message stay once its window closes', () => {
    render(
      <QueuedStrip
        {...base}
        messages={[message('a', 'run the tests')]}
        steerUnavailableReason={null}
        onEdit={noop}
        onRemove={noop}
        onReorder={noop}
        onSteer={noop}
      />,
    );
    click(byLabel('Edit queued message 1'));
    type(editor(1)!, 'run the tests again');

    expect(typedWordsIn([wordsHolderOf(editor(1)!, document.body)])).toBe(
      'kept',
    );
  });

  it('keeps the editor open when a DIFFERENT row leaves the queue', () => {
    // The other half, and the reason this keys on the id rather than on
    // `messages.length`: a length check cannot tell "your row went out" from
    // "somebody else's did", so it threw away a draft the user was still
    // typing every time the queue moved at all.
    const first = message('a', 'being edited');
    const second = message('b', 'unrelated');
    const props = {
      steerUnavailableReason: null,
      onEdit: noop,
      onRemove: noop,
      onReorder: noop,
      onSteer: noop,
    };
    render(<QueuedStrip {...base} messages={[first, second]} {...props} />);

    click(byLabel('Edit queued message 1'));
    expect(editor(1)).not.toBeNull();

    rerender(<QueuedStrip {...base} messages={[first]} {...props} />);
    expect(editor(1)).not.toBeNull();
  });

  it('scrolls its rows beside a wide transcript once several of them are being edited', () => {
    render(
      <QueuedStrip
        {...base}
        messages={[message('a', 'one'), message('b', 'two')]}
        steerUnavailableReason={null}
        onEdit={noop}
        onRemove={noop}
        onReorder={noop}
        onSteer={noop}
      />,
    );
    const scrolls = (): boolean =>
      container!
        .querySelector('[data-slot="queued-rows"]')!
        .classList.contains('sm:overflow-y-auto');
    click(byLabel('Edit queued message 1'));
    act(() => editorOf('run-1', 'a')!.set('one, reworded'));
    expect(scrolls()).toBe(false);

    click(byLabel('Edit queued message 2'));
    expect(scrolls()).toBe(true);
  });

  it('reorders by DRAGGING one row over another, reporting both by id', () => {
    // REPORTED as "я хочу иметь возможность drag-and-drop передвигать queue
    // сообщений, чтобы контролировать, какое сообщение следующим отправится
    // первым". The queue drains from the head, so the arrangement was the whole
    // decision and it was frozen at the order things were typed in.
    const onReorder = vi.fn();
    render(
      <QueuedStrip
        {...base}
        messages={[
          message('id-a', 'first'),
          message('id-b', 'second'),
          message('id-c', 'third'),
        ]}
        steerUnavailableReason={null}
        onEdit={noop}
        onRemove={noop}
        onReorder={onReorder}
        onSteer={noop}
      />,
    );
    const rows = [
      ...container!.querySelectorAll('[data-slot="queued-message"]'),
    ];
    expect(rows).toHaveLength(3);

    dragOver(rows[2]!, rows[0]!);

    // Ids on BOTH sides, like every other control here: the queue drains on its
    // own, so a position captured when the row rendered can address a different
    // message by the time the pointer reaches it.
    expect(onReorder).toHaveBeenCalledWith('id-c', 'id-a');
  });

  it('still ACCEPTS the drop over the row being dragged', () => {
    // REPORTED as "wrong animation when i moving message in message queue —
    // it's like jumping back to its position before moving". A drag whose last
    // `dragover` was not prevented is an unsuccessful drop, and the browser
    // answers one by flying the drag image back to where it was picked up.
    //
    // This row is where the gesture almost always ENDS: the list rearranges
    // live under the pointer, so the carried row follows the cursor and is the
    // element under it when the button comes up. Refusing the drop here — which
    // the same-row early return above used to do — made the snap-back fire on
    // essentially every reorder, with the queue itself already correct.
    //
    // `defaultPrevented` is the real observable and the only one: jsdom runs no
    // drag machinery, so the animation cannot be seen here, but it is precisely
    // this flag the browser branches on.
    render(
      <QueuedStrip
        {...base}
        messages={[message('id-a', 'first'), message('id-b', 'second')]}
        steerUnavailableReason={null}
        onEdit={noop}
        onRemove={noop}
        onReorder={noop}
        onSteer={noop}
      />,
    );
    const rows = [
      ...container!.querySelectorAll('[data-slot="queued-message"]'),
    ];
    expect(dragOver(rows[0]!, rows[0]!).defaultPrevented).toBe(true);
    // And over a DIFFERENT row too, which is the half that always worked.
    expect(dragOver(rows[0]!, rows[1]!).defaultPrevented).toBe(true);
  });

  it('refuses a drag that did not start in the strip', () => {
    // The sidebar's chat rows are draggable too. Accepting one here would take
    // the drop and land it nowhere — so the strip is a drop target only for the
    // gesture it started itself.
    render(
      <QueuedStrip
        {...base}
        messages={[message('id-a', 'first'), message('id-b', 'second')]}
        steerUnavailableReason={null}
        onEdit={noop}
        onRemove={noop}
        onReorder={noop}
        onSteer={noop}
      />,
    );
    const rows = [
      ...container!.querySelectorAll('[data-slot="queued-message"]'),
    ];
    const event = new Event('dragover', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', {
      value: { setData: () => {}, effectAllowed: '', dropEffect: '' },
    });
    act(() => {
      rows[0]!.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
  });

  it('moves a row with ↑ / ↓ on its grip, and stops at the ends', () => {
    // Dragging is the only other way to reorder, so without this the feature is
    // out of reach of the keyboard entirely.
    const onReorder = vi.fn();
    render(
      <QueuedStrip
        {...base}
        messages={[
          message('id-a', 'first'),
          message('id-b', 'second'),
          message('id-c', 'third'),
        ]}
        steerUnavailableReason={null}
        onEdit={noop}
        onRemove={noop}
        onReorder={onReorder}
        onSteer={noop}
      />,
    );

    pressKey(byLabel('Reorder queued message 2')!, 'ArrowUp');
    expect(onReorder).toHaveBeenLastCalledWith('id-b', 'id-a');
    pressKey(byLabel('Reorder queued message 2')!, 'ArrowDown');
    expect(onReorder).toHaveBeenLastCalledWith('id-b', 'id-c');

    // The ends have nowhere to go, and reporting a move to a neighbour that is
    // not there would send the row to the far end of the queue instead.
    onReorder.mockClear();
    pressKey(byLabel('Reorder queued message 1')!, 'ArrowUp');
    pressKey(byLabel('Reorder queued message 3')!, 'ArrowDown');
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('reports the message ID back, never its position', () => {
    // The queue shifts underneath these controls while a send is in flight, so
    // a position captured at render time addresses somebody else's message by
    // the time it is clicked.
    const onRemove = vi.fn();
    const onSteer = vi.fn();
    const onEdit = vi.fn();
    render(
      <QueuedStrip
        {...base}
        messages={[message('id-a', 'first'), message('id-b', 'second')]}
        steerUnavailableReason={null}
        onEdit={onEdit}
        onRemove={onRemove}
        onReorder={() => {}}
        onSteer={onSteer}
      />,
    );

    click(byLabel('Remove queued message 2'));
    expect(onRemove).toHaveBeenCalledWith('id-b');

    click(byLabel('Send queued message 2 now'));
    expect(onSteer).toHaveBeenCalledWith('id-b');

    click(byLabel('Edit queued message 2'));
    typeAndCommit(editor(2)!, 'rewritten');
    expect(onEdit).toHaveBeenCalledWith('id-b', 'rewritten');
  });

  it('a bare Enter inserts a newline instead of committing', () => {
    // The reason the field became a Textarea at all. Note that every OTHER
    // commit in this suite dispatches Enter WITH metaKey, and a reverted guard
    // (`if (event.key === 'Enter')`) still matches those — so all of them stay
    // green while a plain Enter commits again and the newline the user was
    // typing is swallowed. Only this test discriminates.
    const onEdit = vi.fn();
    render(
      <QueuedStrip
        {...base}
        messages={[message('a', 'one line')]}
        steerUnavailableReason={null}
        onEdit={onEdit}
        onRemove={noop}
        onReorder={() => {}}
        onSteer={noop}
      />,
    );

    click(byLabel('Edit queued message 1'));
    const field = editor(1)!;
    act(() => {
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });

    expect(onEdit).not.toHaveBeenCalled();
    expect(editor(1)).not.toBeNull();
  });

  it('keeps a multi-line rewrite intact', () => {
    // The field was an `<input type=text>`, whose HTML value sanitization
    // strips newlines — and a queued message is a composer prompt.
    const onEdit = vi.fn();
    render(
      <QueuedStrip
        {...base}
        messages={[message('a', 'one line')]}
        steerUnavailableReason={null}
        onEdit={onEdit}
        onRemove={noop}
        onReorder={() => {}}
        onSteer={noop}
      />,
    );

    click(byLabel('Edit queued message 1'));
    typeAndCommit(editor(1)!, 'line one\nline two');

    expect(onEdit).toHaveBeenCalledWith('a', 'line one\nline two');
  });

  it('lets a refused row be sent again once no turn is running', () => {
    const onSteer = vi.fn();
    render(
      <QueuedStrip
        {...base}
        turnInFlight={false}
        messages={[message('a', 'urgent')]}
        steerUnavailableReason={null}
        steerOutcomes={new Map([['a', { state: 'held', reason: 'busy' }]])}
        onEdit={noop}
        onRemove={noop}
        onReorder={() => {}}
        onSteer={onSteer}
      />,
    );
    click(byLabel('Send queued message 1 now'));
    expect(onSteer).toHaveBeenCalledWith('a');
  });

  it('leaves Steer reachable when the CLI has no mid-turn channel', () => {
    // `aria-disabled`, not `disabled`: the shared Button carries
    // `disabled:pointer-events-none`, so a truly disabled control never fires
    // the hover that renders `title` — the ONLY place this sentence appears —
    // and drops out of the tab order as well.
    const onSteer = vi.fn();
    render(
      <QueuedStrip
        {...base}
        messages={[message('a', 'urgent')]}
        steerUnavailableReason="cursor-agent takes one prompt per turn"
        onEdit={noop}
        onRemove={noop}
        onReorder={() => {}}
        onSteer={onSteer}
      />,
    );

    const steer = byLabel('Send queued message 1 now')!;
    expect(steer.getAttribute('aria-disabled')).toBe('true');
    expect(steer.disabled).toBe(false);
    expect(steer.title).toContain('one prompt per turn');

    click(steer);
    expect(onSteer).not.toHaveBeenCalled();
  });

  it('says the message is on its way while its Send-now is in flight', () => {
    // The press used to change nothing at all until the POST resolved, which
    // is how the control came to be reported as doing nothing.
    const el = render(
      <QueuedStrip
        {...base}
        messages={[message('a', 'urgent')]}
        steerUnavailableReason={null}
        steerOutcomes={new Map([['a', { state: 'sending' }]])}
        onEdit={noop}
        onRemove={noop}
        onReorder={() => {}}
        onSteer={noop}
      />,
    );
    expect(el.textContent).toContain('sending…');
  });

  it("makes a refused row's Send now inert, keeping its Edit and Remove", () => {
    const reason =
      "the agent can't take a message in this turn right now — it goes out when the turn ends";
    const onSteer = vi.fn();
    const onRemove = vi.fn();
    render(
      <QueuedStrip
        {...base}
        messages={[message('a', '', ['img'])]}
        steerUnavailableReason={null}
        steerOutcomes={new Map([['a', { state: 'held', reason }]])}
        onEdit={noop}
        onRemove={onRemove}
        onReorder={() => {}}
        onSteer={onSteer}
      />,
    );

    const send = byLabel('Send queued message 1 now')!;
    expect(send.getAttribute('aria-disabled')).toBe('true');
    expect(send.title).toBe(reason);
    click(send);
    expect(onSteer).not.toHaveBeenCalled();

    click(byLabel('Remove queued message 1'));
    expect(onRemove).toHaveBeenCalledWith('a');
    click(byLabel('Edit queued message 1'));
    expect(editor(1)).not.toBeNull();
  });

  it('keeps Send now pressable after a refusal with no sentence, which re-opens the sub-agent confirm', () => {
    const onSteer = vi.fn();
    render(
      <QueuedStrip
        {...base}
        messages={[message('a', 'urgent')]}
        steerUnavailableReason={null}
        steerOutcomes={new Map([['a', { state: 'held' }]])}
        onEdit={noop}
        onRemove={noop}
        onReorder={() => {}}
        onSteer={onSteer}
      />,
    );
    click(byLabel('Send queued message 1 now'));
    expect(onSteer).toHaveBeenCalledWith('a');
  });

  it('refuses a second Send-now while the first is still in flight', () => {
    // Two POSTs of one queued message deliver it to the agent twice — the
    // defect the id keying fixed on the drain's path, reachable from here.
    const onSteer = vi.fn();
    render(
      <QueuedStrip
        {...base}
        messages={[message('a', 'urgent')]}
        steerUnavailableReason={null}
        steerOutcomes={new Map([['a', { state: 'sending' }]])}
        onEdit={noop}
        onRemove={noop}
        onReorder={() => {}}
        onSteer={onSteer}
      />,
    );

    const steer = byLabel('Send queued message 1 now')!;
    expect(steer.getAttribute('aria-disabled')).toBe('true');
    click(steer);
    expect(onSteer).not.toHaveBeenCalled();
  });
});

describe('QueuedStrip — the editor is a block, with its own controls', () => {
  const open = (onEdit: (id: string, text: string) => void): void => {
    render(
      <QueuedStrip
        {...base}
        messages={[message('q1', 'first')]}
        steerUnavailableReason={null}
        onEdit={onEdit}
        onRemove={noop}
        onReorder={() => {}}
        onSteer={noop}
      />,
    );
    click(byLabel('Edit queued message 1'));
  };

  it('opens a multi-line field rather than a one-line slot', () => {
    // The reported defect: what a composer prompt was edited in was a strip
    // barely taller than its own border. `rows` is the property that decides
    // that, so it is what this asserts.
    open(noop);

    expect(editor(1)!.rows).toBeGreaterThanOrEqual(3);
  });

  it('Save commits the rewrite', () => {
    const onEdit = vi.fn();
    open(onEdit);

    type(editor(1)!, 'rewritten');
    click(control('Save'));

    expect(onEdit).toHaveBeenCalledWith('q1', 'rewritten');
    expect(editor(1)).toBeNull();
  });

  it('Cancel discards it', () => {
    const onEdit = vi.fn();
    open(onEdit);

    type(editor(1)!, 'rewritten');
    click(control('Cancel'));

    expect(onEdit).not.toHaveBeenCalled();
    expect(editor(1)).toBeNull();
  });

  it('Escape discards it, and takes the key so an overlay or window behind it stays open', () => {
    const onEdit = vi.fn();
    open(onEdit);

    type(editor(1)!, 'rewritten');
    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      editor(1)!.dispatchEvent(escape);
    });

    expect(escape.defaultPrevented).toBe(true);
    expect(onEdit).not.toHaveBeenCalled();
    expect(editor(1)).toBeNull();
  });

  it('does NOT commit on blur, which is what makes Cancel possible', () => {
    // Blur-to-commit and a visible Cancel cannot coexist: clicking Cancel
    // blurs the field first, so the draft being discarded would be saved on
    // the way out. This fails the moment the blur handler comes back.
    const onEdit = vi.fn();
    open(onEdit);

    type(editor(1)!, 'rewritten');
    act(() => {
      editor(1)!.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
    });

    expect(onEdit).not.toHaveBeenCalled();
    expect(editor(1)).not.toBeNull();
  });
});

describe('QueuedStrip — what "send now" costs, per CLI', () => {
  const message = { id: 'q1', text: 'status?', images: [] };

  it('warns that the press stops the agent, where it does', () => {
    // REPORTED as the send-now control not working on cursor — the channel was
    // declared absent and turned out to exist, but it INTERRUPTS: a second
    // prompt cancels the one in flight. That is worth knowing before the press,
    // since there is nothing to undo after it.
    const container = render(
      <QueuedStrip
        {...base}
        messages={[message]}
        steerUnavailableReason={null}
        steerInterrupts
        onEdit={() => {}}
        onRemove={() => {}}
        onReorder={() => {}}
        onSteer={() => {}}
      />,
    );

    expect(
      container
        .querySelector('[aria-label="Send queued message 1 now"]')
        ?.getAttribute('title'),
    ).toContain('stops what the agent is doing');
  });

  it('still shows the daemon’s REFUSAL ahead of either sentence', () => {
    // A CLI with no channel at all is a third state, and it outranks both: the
    // control cannot be pressed, so describing what a press would do is wrong.
    const container = render(
      <QueuedStrip
        {...base}
        messages={[message]}
        steerUnavailableReason="this CLI takes one prompt per turn"
        steerInterrupts
        onEdit={() => {}}
        onRemove={() => {}}
        onReorder={() => {}}
        onSteer={() => {}}
      />,
    );

    expect(
      container
        .querySelector('[aria-label="Send queued message 1 now"]')
        ?.getAttribute('title'),
    ).toBe('this CLI takes one prompt per turn');
  });
});

describe('QueuedStrip — the queue can be PAUSED', () => {
  it('offers Send-now with NO turn running, whatever the CLI says about mid-turn', () => {
    // The refusal above is about the MID-TURN channel. With no turn in flight
    // there is no turn to interrupt — sending simply starts the next one, which
    // every CLI can do. Left blocked here, a paused queue on such an agent has
    // no way out of the pause at all.
    const onSteer = vi.fn();
    const container = render(
      <QueuedStrip
        {...base}
        turnInFlight={false}
        messages={[message('a', 'first')]}
        steerUnavailableReason="this CLI takes one prompt per turn"
        onEdit={noop}
        onRemove={noop}
        onReorder={noop}
        onSteer={onSteer}
      />,
    );

    const send = container.querySelector(
      '[aria-label="Send queued message 1 now"]',
    )!;
    expect(send.getAttribute('aria-disabled')).toBe('false');
    expect(send.getAttribute('title')).toBe(
      'Send now — it starts the next turn',
    );

    click(send);
    expect(onSteer).toHaveBeenCalledWith('a');
  });

  it('with NOTHING running, says the queue waits for the user — and makes no promise about the next', () => {
    // After a Stop the queue stands and no drain will fire: the live path and
    // the replay both refuse a cancelled turn. The strip went on saying "the
    // next goes out when this turn ends" over the head's "sends when the turn ends", about a
    // turn that had already ended and a send that was never coming.
    const onSteer = vi.fn();
    const el = render(
      <Both
        {...base}
        turnInFlight={false}
        advancing={false}
        messages={[message('a', 'first'), message('b', 'second')]}
        steerUnavailableReason={null}
        onEdit={noop}
        onRemove={noop}
        onReorder={noop}
        onSteer={onSteer}
      />,
    );

    expect(el.textContent).toContain(
      '2 messages queued — nothing is running, so the next waits for you to send it',
    );
    expect(el.textContent).not.toContain('when this turn ends');
    const rows = el.querySelectorAll('[data-slot="queued-message"]');
    expect(rows[0]!.textContent).not.toContain('sends when the turn ends');
    // The release is the head's own Send, promoted as a paused queue's is —
    // the one press that gets the queue moving again.
    const head = byLabel('Send queued message 1 now')!;
    expect(head.textContent).toBe('Send now');
    click(head);
    expect(onSteer).toHaveBeenCalledWith('a');
  });
});

describe('QueuedStrip — a message whose pictures a reload lost', () => {
  const lost = (text: string) => ({ ...message('a', text), lostImages: 1 });
  const draw = (text: string, onSteer: () => void) =>
    render(
      <QueuedStrip
        {...base}
        paused
        turnInFlight={false}
        messages={[lost(text)]}
        steerUnavailableReason={null}
        onEdit={noop}
        onRemove={noop}
        onReorder={noop}
        onSteer={onSteer}
      />,
    );

  it('says so on its row, and leaves sending the words to the user', () => {
    const onSteer = vi.fn();
    const el = draw('look at this', onSteer);

    expect(el.textContent).toContain(
      'Its picture was too large to keep when the page reloaded. Send it without, or remove it and write it again.',
    );
    click(byLabel('Send queued message 1 now'));
    expect(onSteer).toHaveBeenCalledWith('a');
  });

  it('says both that the first version was delivered and that this one lost its picture', () => {
    const el = render(
      <QueuedStrip
        {...base}
        messages={[{ ...lost('look at this'), firstSent: true }]}
        steerUnavailableReason={null}
        onEdit={noop}
        onRemove={noop}
        onReorder={noop}
        onSteer={noop}
      />,
    );

    expect(el.textContent).toContain(
      'Your first version was already delivered.',
    );
    expect(el.textContent).toContain('Its picture was too large to keep');
  });

  it('promises sending for the first whole message only, and warns in readable words', () => {
    const el = render(
      <QueuedStrip
        {...base}
        messages={[lost('look at this'), message('b', 'next')]}
        steerUnavailableReason={null}
        onEdit={noop}
        onRemove={noop}
        onReorder={noop}
        onSteer={noop}
      />,
    );

    const rows = [...el.querySelectorAll('[data-slot="queued-message"]')];
    expect(rows.map((row) => row.textContent?.includes('sends when'))).toEqual([
      false,
      true,
    ]);
    expect(
      rows[0]!.querySelector('[data-slot="queued-refusal"]')!.className,
    ).toContain('text-warning');
  });

  it('offers no Resume over a queue in which nothing goes by itself', () => {
    const el = render(
      <QueueSummary count={2} paused={false} onTogglePause={null} />,
    );

    expect(el.querySelector('[data-slot="queue-pause"]')).toBeNull();
    expect(el.textContent).toContain(
      '2 messages held until you send or remove them',
    );
  });

  it('sends nothing for a message that was only a picture', () => {
    const onSteer = vi.fn();
    const el = draw('', onSteer);

    expect(el.textContent).toContain('Remove it and attach the picture again.');
    click(byLabel('Send queued message 1 now'));
    expect(onSteer).not.toHaveBeenCalled();
  });
});

describe('QueuedStrip — held behind an open question', () => {
  it.each([true, false])(
    'names the question as what the queue waits for, a turn running: %s',
    (running) => {
      const el = render(
        <Both
          {...base}
          turnInFlight={running}
          advancing={running}
          awaitsAnswer
          messages={[message('a', 'first'), message('b', 'second')]}
          steerUnavailableReason={null}
          onEdit={noop}
          onRemove={noop}
          onReorder={noop}
          onSteer={noop}
        />,
      );

      expect(
        el.querySelector('[data-slot="queue-summary"]')?.textContent,
      ).toContain('2 waiting for your answer');
      expect(
        [...el.querySelectorAll('[data-slot="queued-when"]')].map(
          (note) => note.textContent,
        ),
      ).toEqual(['kept — a card is waiting for you', 'after the first']);
      expect(el.textContent).not.toContain('turn ends');
      expect(el.textContent).not.toContain('waits for you to send it');
    },
  );

  it('says a paused queue is held, question or not', () => {
    const el = render(
      <Both
        {...base}
        paused
        awaitsAnswer
        messages={[message('a', 'first')]}
        steerUnavailableReason={null}
        onEdit={noop}
        onRemove={noop}
        onReorder={noop}
        onSteer={noop}
      />,
    );

    expect(
      el.querySelector('[data-slot="queue-summary"]')?.textContent,
    ).toContain('1 held');
    expect(el.querySelector('[data-slot="queued-when"]')).toBeNull();
  });
});

describe('QueuedStrip — a row whose send is IN FLIGHT', () => {
  it('says it is sending, and withholds Edit, Remove and Send-now until it lands', () => {
    // The drain's POST already carries the row's text, so an edit or a removal
    // made while it is in the air cannot change what arrives — and the strip,
    // unable to tell, offered both with `sends when the turn ends` beside them: the edit was
    // silently dropped and the "removed" message landed anyway.
    const onEdit = vi.fn();
    const onRemove = vi.fn();
    const onSteer = vi.fn();
    const el = render(
      <QueuedStrip
        {...base}
        messages={[message('a', 'going out'), message('b', 'still waiting')]}
        postingIds={new Set(['a'])}
        steerUnavailableReason={null}
        onEdit={onEdit}
        onRemove={onRemove}
        onReorder={noop}
        onSteer={onSteer}
      />,
    );

    const rows = el.querySelectorAll('[data-slot="queued-message"]');
    expect(rows[0]!.textContent).toContain('sending…');
    expect(rows[0]!.textContent).not.toContain('sends when the turn ends');

    // `aria-disabled` rather than `disabled`, so the sentence saying why is
    // still reachable on hover — and the press does nothing.
    const edit = byLabel('Edit queued message 1')!;
    const remove = byLabel('Remove queued message 1')!;
    const steer = byLabel('Send queued message 1 now')!;
    expect(edit.getAttribute('aria-disabled')).toBe('true');
    expect(remove.getAttribute('aria-disabled')).toBe('true');
    expect(steer.getAttribute('aria-disabled')).toBe('true');
    expect(remove.title).toContain('Already on its way');
    // And they LOOK withheld: a ghost button paints only on hover, so without
    // this the hover fill promised a press that does nothing — and a phone has
    // no tooltip to say otherwise.
    for (const withheld of [edit, remove]) {
      // Its hover fill rides `is-hover`, which global.css never matches on
      // an aria-disabled button.
      expect(withheld.className).toContain('is-hover:bg-card');
      expect(
        withheld.className.split(/\s+/).some((c) => c.startsWith('hover:')),
      ).toBe(false);
      expect(withheld.className).toContain('aria-disabled:opacity-45');
    }
    click(edit);
    click(remove);
    click(steer);
    expect(editor(1)).toBeNull();
    expect(onRemove).not.toHaveBeenCalled();
    expect(onSteer).not.toHaveBeenCalled();

    // Only THAT row: the one behind it is still the user's to change.
    expect(
      byLabel('Remove queued message 2')!.getAttribute('aria-disabled'),
    ).toBe('false');
    click(byLabel('Remove queued message 2'));
    expect(onRemove).toHaveBeenCalledWith('b');
  });
});
