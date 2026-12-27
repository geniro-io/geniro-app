// @vitest-environment jsdom
import { act, useState } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { boardCard } from '../__fixtures__/board-cards';
import {
  approvalRequest,
  questionRequest,
} from '../__fixtures__/open-requests';
import { mountRoots } from '../__tests__/mount-into-document';
import {
  ThreadReplyComposer,
  ThreadReplyContext,
  type ThreadReplySender,
} from '../chats/thread-reply';
import { ASK_AFTER_MS } from '../chats/use-suggested-reply';
import { TranscriptCardFooter } from '../components/transcript-card';
import { Dialog } from '../components/ui/dialog';
import { ZoomableImage } from '../components/ui/image-viewer';
import { ACTION_GUARD_MS, AttentionGallery } from './attention-gallery';
import { type AttentionCard, attentionCountsOf } from './use-attention-cards';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  root = null;
  container = null;
});

const openRoot = mountRoots();

const QUESTION: AttentionCard = {
  key: 'request:q:q-1',
  at: '2026-11-27T08:00:00.000Z',
  kind: 'question',
  request: questionRequest('q', 'q-1'),
};
const APPROVAL: AttentionCard = {
  key: 'request:a:a-1',
  at: '2026-11-27T09:00:00.000Z',
  kind: 'approval',
  request: approvalRequest('a', 'a-1'),
};
const FAILED: AttentionCard = {
  key: 'failed:t2',
  at: '2026-11-27T09:30:00.000Z',
  kind: 'failed',
  card: boardCard('t2', { status: 'failed' }),
};
const REVIEW: AttentionCard = {
  key: 'review:lesson:l-1',
  at: '2026-11-27T11:00:00.000Z',
  kind: 'review',
  review: 'lesson',
  id: 'l-1',
  line: 'Lesson to review',
};
const FINISHED: AttentionCard = {
  key: 'finished:t1',
  at: '2026-11-27T10:00:00.000Z',
  kind: 'finished',
  card: boardCard('t1', { column: 'done' }),
};

function paint(
  cards: readonly AttentionCard[],
  onClose = vi.fn(),
  phone = false,
  open = true,
  render: (card: AttentionCard) => React.ReactNode = (card) => (
    <div data-testid={card.key}>
      <span>{card.kind}</span>
      <button type="button">open {card.key}</button>
      <textarea aria-label={`answer ${card.key}`} />
    </div>
  ),
  extra: Partial<React.ComponentProps<typeof AttentionGallery>> = {},
): HTMLElement {
  container ??= document.createElement('div');
  if (!container.isConnected) {
    document.body.appendChild(container);
  }
  root ??= openRoot(container).root;
  act(() =>
    root!.render(
      <AttentionGallery
        open={open}
        onClose={onClose}
        cards={cards}
        counts={attentionCountsOf(cards)}
        phone={phone}
        {...extra}
        renderCard={render}
      />,
    ),
  );
  return document.body;
}

const current = (): string | null =>
  document.body
    .querySelector<HTMLElement>(
      '[data-slot="attention-card"][aria-current="true"]',
    )
    ?.getAttribute('data-card-key') ?? null;

const counter = (): string =>
  document.body.querySelector('[data-slot="attention-gallery-position"]')
    ?.textContent ?? '';

const press = (slot: string): void =>
  act(() =>
    document.body
      .querySelector<HTMLButtonElement>(`[data-slot="${slot}"]`)!
      .click(),
  );

const PICTURE_SRC =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function paintPictures(cards: readonly AttentionCard[]): void {
  ({ root, container } = openRoot());
  act(() =>
    root!.render(
      <AttentionGallery
        open
        onClose={vi.fn()}
        cards={cards}
        counts={attentionCountsOf(cards)}
        phone={false}
        renderCard={(card) => (
          <ZoomableImage
            imgSlot="markdown-image"
            src={PICTURE_SRC}
            alt={`picture ${card.key}`}
          />
        )}
      />,
    ),
  );
}

const pictureOf = (cardKey: string): HTMLImageElement =>
  document.body.querySelector<HTMLImageElement>(
    `[data-card-key="${cardKey}"] img[data-slot="markdown-image"]`,
  )!;

const mouse = (
  target: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  clientX: number,
): void =>
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: 'mouse',
        pointerId: 1,
        button: 0,
        clientX,
      }),
    );
  });

function dragMouse(from: Element, by: number): void {
  mouse(from, 'pointerdown', 300);
  mouse(from, 'pointermove', 300 + by / 2);
  mouse(from, 'pointermove', 300 + by);
  mouse(from, 'pointerup', 300 + by);
  act(() => {
    (from as HTMLElement).click();
  });
}

const viewerOpen = (): boolean =>
  document.body.querySelector('[data-slot="image-viewer-image"]') !== null;

const key = (target: Element, name: string, shiftKey = false): void =>
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true }),
    );
  });

describe('AttentionGallery', () => {
  it('moves one card per press of → and ←, and the counter follows', () => {
    paint([QUESTION, APPROVAL, FINISHED]);

    expect(current()).toBe(QUESTION.key);
    expect(counter()).toBe('1 of 3');
    press('attention-gallery-next');
    expect(current()).toBe(APPROVAL.key);
    expect(counter()).toBe('2 of 3');
    press('attention-gallery-prev');
    expect(current()).toBe(QUESTION.key);
  });

  it('moves one card per arrow key, and not while typing an answer', () => {
    paint([QUESTION, APPROVAL]);
    const gallery = document.body.querySelector(
      '[data-slot="attention-gallery"]',
    )!;

    key(gallery, 'ArrowRight');
    expect(current()).toBe(APPROVAL.key);
    const field = document.body.querySelector<HTMLTextAreaElement>(
      `textarea[aria-label="answer ${APPROVAL.key}"]`,
    )!;
    key(field, 'ArrowLeft');
    expect(current()).toBe(APPROVAL.key);
  });

  it('keeps the card in view when a card arrives ahead of it', () => {
    paint([QUESTION, FINISHED]);
    press('attention-gallery-next');
    expect(current()).toBe(FINISHED.key);

    paint([QUESTION, APPROVAL, FINISHED]);

    expect(current()).toBe(FINISHED.key);
    expect(counter()).toBe('3 of 3');
  });

  it('opens on the first card, whatever arrived while it was closed', () => {
    paint([FINISHED], vi.fn(), false, false);
    paint([QUESTION, APPROVAL, FAILED, FINISHED], vi.fn(), false, false);

    paint([QUESTION, APPROVAL, FAILED, FINISHED]);

    expect(current()).toBe(QUESTION.key);
    expect(counter()).toBe('1 of 4');
  });

  it('lets only the card in view take focus', () => {
    paint([QUESTION, APPROVAL]);

    expect(
      [
        ...document.body.querySelectorAll<HTMLElement>(
          '[data-slot="attention-card-stack"]',
        ),
      ].map((stack) => stack.hasAttribute('inert')),
    ).toEqual([false, true]);
  });

  it('keeps Tab and Shift+Tab in the Inbox, going round the card in view and the pager', () => {
    paint([QUESTION, APPROVAL, FINISHED], vi.fn(), false, true, undefined, {
      startKey: APPROVAL.key,
    });
    const at = (selector: string): HTMLElement =>
      document.body.querySelector<HTMLElement>(selector)!;
    const first = at(`[data-card-key="${APPROVAL.key}"] button`);
    const last = at('[data-slot="attention-gallery-next"]');

    act(() => last.focus());
    key(last, 'Tab');
    expect(document.activeElement).toBe(first);
    key(first, 'Tab', true);
    expect(document.activeElement).toBe(last);

    const gallery = at('[data-slot="attention-gallery"]');
    act(() => gallery.focus());
    key(gallery, 'Tab', true);
    expect(document.activeElement).toBe(last);
  });

  it('opens on the card it was asked for, not the first', () => {
    paint([QUESTION, APPROVAL, FINISHED], vi.fn(), false, true, undefined, {
      startKey: APPROVAL.key,
    });

    expect(current()).toBe(APPROVAL.key);
    expect(counter()).toBe('2 of 3');
  });

  it('closes itself once the last card is dealt with, and stays open over a failed read', () => {
    const onClose = vi.fn();
    const onCleared = vi.fn();
    paint([QUESTION], onClose, false, true, undefined, { onCleared });

    paint([], onClose, false, true, undefined, {
      onCleared,
      error: 'daemon down',
    });
    expect(onClose).not.toHaveBeenCalled();

    paint([], onClose, false, true, undefined, { onCleared });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onCleared).toHaveBeenCalledTimes(1);
  });

  it('takes no press on a card’s buttons right as the card comes into view, so a second tap answers nothing unread', () => {
    vi.useFakeTimers();
    const answer = vi.fn();
    paint([QUESTION, APPROVAL], vi.fn(), false, true, (card) => (
      <div data-slot="transcript-card-footer">
        <button type="button" data-testid={card.key} onClick={answer}>
          Send answer
        </button>
      </div>
    ));
    const send = (card: AttentionCard): void =>
      act(() =>
        document.body
          .querySelector<HTMLButtonElement>(`[data-testid="${card.key}"]`)!
          .click(),
      );

    send(QUESTION);
    expect(answer).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(ACTION_GUARD_MS);
    });
    send(QUESTION);
    expect(answer).toHaveBeenCalledTimes(1);

    press('attention-gallery-next');
    send(APPROVAL);
    expect(answer).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(ACTION_GUARD_MS);
    });
    send(APPROVAL);
    expect(answer).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('never blocks a sideways finger swipe on the track or a card', () => {
    paint([QUESTION, APPROVAL]);
    const swiped = [
      document.body.querySelector('[data-slot="attention-gallery-track"]')!,
      ...document.body.querySelectorAll('[data-slot="attention-card"]'),
    ];

    for (const element of swiped) {
      expect(element.className).not.toMatch(/touch-(pan-y|none)/);
      expect((element as HTMLElement).style.touchAction).toBe('');
    }
  });

  it('moves one card per mouse drag that starts on a picture, both ways, without opening it', () => {
    paintPictures([QUESTION, APPROVAL, FINISHED]);

    dragMouse(pictureOf(QUESTION.key), -120);
    expect(current()).toBe(APPROVAL.key);
    expect(viewerOpen()).toBe(false);

    dragMouse(pictureOf(APPROVAL.key), 120);
    expect(current()).toBe(QUESTION.key);
    expect(viewerOpen()).toBe(false);
  });

  it('moves one card per mouse drag that starts on a card, but not on its button', () => {
    paint([QUESTION, APPROVAL]);
    const text = document.body.querySelector(
      `[data-testid="${QUESTION.key}"] span`,
    )!;
    const button = [...document.body.querySelectorAll('button')].find(
      (element) => element.textContent === `open ${APPROVAL.key}`,
    )!;

    dragMouse(text, -120);
    expect(current()).toBe(APPROVAL.key);
    dragMouse(button, 120);
    expect(current()).toBe(APPROVAL.key);
  });

  it('holds one history entry on a phone, so one Back closes it', async () => {
    const before = window.history.length;

    paint([QUESTION], vi.fn(), true);
    await act(async () => {
      await Promise.resolve();
    });

    expect(window.history.length - before).toBe(1);
  });

  it('names the inbox it loads, and never says all caught up, before its sources answered', () => {
    paint([], vi.fn(), false, true, undefined, { loaded: false });

    expect(
      document.body.querySelector('[data-slot="loading-state"]')?.textContent,
    ).toContain('Loading your inbox…');
    expect(document.body.textContent).not.toContain('All caught up');
  });

  it('shows a failed first read with Retry instead of all caught up', () => {
    const onRetry = vi.fn();
    paint([], vi.fn(), false, true, undefined, {
      loaded: false,
      error: 'daemon down',
      onRetry,
    });

    expect(
      document.body.querySelector('[data-slot="load-failed"]')?.textContent,
    ).toContain('daemon down');
    expect(document.body.textContent).not.toContain('All caught up');
    act(() =>
      document.body
        .querySelector<HTMLButtonElement>('[data-slot="load-failed"] button')!
        .click(),
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('never says all caught up over a failed read once loaded, and offers Retry beside the cards it has', () => {
    const onRetry = vi.fn();
    const failed = { loaded: true, error: 'database is locked', onRetry };
    paint([], vi.fn(), false, true, undefined, failed);

    expect(document.body.textContent).not.toContain('All caught up');
    expect(
      document.body.querySelector('[data-slot="load-failed"]')?.textContent,
    ).toContain('database is locked');

    paint([QUESTION], vi.fn(), false, true, undefined, failed);

    expect(document.body.textContent).toContain('database is locked');
    const retry = [
      ...document.body.querySelectorAll<HTMLButtonElement>('button'),
    ].find((button) => button.textContent === 'Retry')!;
    act(() => retry.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('numbers what needs you apart from what can wait, and names the kinds in the pager', () => {
    paint([QUESTION, APPROVAL, FAILED, FINISHED, REVIEW]);
    const pager = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-gallery-pager"]',
    )!;

    expect(counter()).toBe('1 of 4 · 1 later');
    expect(pager.title).toBe(
      '1 question · 1 approval · 1 failed · 1 finished · 1 later: 1 review',
    );
    for (let step = 0; step < 4; step += 1) {
      press('attention-gallery-next');
    }
    expect(counter()).toBe('Later 1 of 1');
  });
});

describe('AttentionGallery across a width change', () => {
  it('stays on the card in view, both ways, though the browser first moves the track', () => {
    let observed: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: () => void) {}
        observe(): void {
          observed.push(this.callback);
        }
        unobserve(): void {}
        disconnect(): void {
          observed = observed.filter((each) => each !== this.callback);
        }
      },
    );
    let width = 400;
    paint([QUESTION, APPROVAL, FAILED, FINISHED, REVIEW]);
    const track = document.querySelector<HTMLElement>(
      '[data-slot="attention-gallery-track"]',
    )!;
    Object.defineProperty(track, 'clientWidth', {
      configurable: true,
      get: () => width,
    });
    Object.defineProperty(track, 'scrollLeft', {
      configurable: true,
      writable: true,
      value: 0,
    });
    const relayout = (next: number, snapped: number): void => {
      width = next;
      act(() => {
        track.scrollLeft = snapped;
        track.dispatchEvent(new Event('scroll'));
        observed.forEach((callback) => callback());
      });
    };
    press('attention-gallery-next');
    press('attention-gallery-next');
    press('attention-gallery-next');
    expect(track.scrollLeft).toBe(1200);

    relayout(380, 750);
    expect(track.scrollLeft).toBe(1140);
    expect(current()).toBe(FINISHED.key);

    relayout(400, 1230);
    expect(track.scrollLeft).toBe(1200);
    expect(current()).toBe(FINISHED.key);
    expect(counter()).toBe('4 of 4 · 1 later');
    vi.unstubAllGlobals();
  });
});

describe('AttentionGallery as one large card', () => {
  it('scrolls a long card inside its slide and keeps its actions on the slide', () => {
    paint([QUESTION, APPROVAL]);
    const body = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-card-body"]',
    );
    const classes = body!.className.split(/\s+/);
    expect(classes).toContain('overflow-y-auto');
    expect(classes).toContain('[&>*]:shrink-0');
    expect(classes).toContain('[&_[data-slot=transcript-card-footer]]:sticky');
    expect(classes).toContain(
      '[&_[data-slot=transcript-card-footer]]:bottom-0',
    );
  });

  it('keeps the line being typed above a slide’s pinned buttons', async () => {
    const slideTop = 100;
    const room = 300;
    const footer = 40;
    let fieldHeight = 30;
    let scrollTop = 0;
    let observed: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe(): void {
          observed.push(this.callback);
        }
        unobserve(): void {}
        disconnect(): void {
          observed = observed.filter((each) => each !== this.callback);
        }
      },
    );
    vi.stubGlobal('requestAnimationFrame', (frame: () => void) => {
      frame();
      return 0;
    });
    const rect = (top: number, height: number): DOMRect =>
      ({ top, height, bottom: top + height }) as DOMRect;
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
      function (this: Element) {
        return this.getAttribute('data-slot') === 'attention-card-body'
          ? room
          : 0;
      },
    );
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element): DOMRect {
        const slot = this.getAttribute('data-slot');
        if (slot === 'attention-card-body') {
          return rect(slideTop, room);
        }
        if (slot === 'transcript-card-footer') {
          return rect(slideTop + room - footer, footer);
        }
        if (this instanceof HTMLTextAreaElement) {
          return rect(slideTop + 200 - scrollTop, fieldHeight);
        }
        return rect(0, 0);
      },
    );
    paint([QUESTION], vi.fn(), false, true, () => (
      <div>
        <textarea />
        <TranscriptCardFooter />
      </div>
    ));
    const body = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-card-body"]',
    )!;
    Object.defineProperty(body, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    // The gallery takes the focus itself as it opens.
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 10);
      });
    });
    act(() => body.querySelector('textarea')!.focus());
    expect(scrollTop).toBe(0);

    fieldHeight = 120;
    act(() =>
      observed.forEach((callback) => callback([], {} as ResizeObserver)),
    );

    // The field's foot lands above the buttons, with the 8px the dock keeps.
    expect(slideTop + 200 - scrollTop + fieldHeight).toBe(
      slideTop + room - footer - 8,
    );
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});

describe('Escape over a suggested reply in a card’s Reply', () => {
  const READY = {
    status: 'ready',
    id: 'sr_1',
    text: 'Merge it',
    reason: null,
    afterSeq: 3,
  };

  function suggesting(
    answer: () => Promise<typeof READY> = () => Promise.resolve(READY),
  ): {
    sender: ThreadReplySender;
    outcomes: () => string[];
    asked: ReturnType<typeof vi.fn>;
    heard: { changed: () => void };
  } {
    const heard = { changed: (): void => undefined };
    const quiet = (): (() => void) => () => undefined;
    const suggestReply = vi.fn(answer);
    const reportSuggestedReply = vi.fn(
      (_report: { reportSuggestedReplyDto: { outcome: string } }) =>
        Promise.resolve({ counted: true }),
    );
    return {
      sender: {
        send: () => Promise.resolve(),
        upload: () => Promise.resolve(''),
        suggestions: {
          api: { suggestReply, reportSuggestedReply } as unknown as NonNullable<
            ThreadReplySender['suggestions']
          >['api'],
          client: {
            onReconnect: quiet,
            onDisconnect: quiet,
            onSuggestedRepliesChanged: (listener) => {
              heard.changed = listener;
              return () => undefined;
            },
            onSuggestedReplyClosed: quiet,
          },
        },
      },
      outcomes: () =>
        reportSuggestedReply.mock.calls.map(
          ([{ reportSuggestedReplyDto }]) => reportSuggestedReplyDto.outcome,
        ),
      asked: suggestReply,
      heard,
    };
  }

  function ReplyCard({
    sender,
  }: {
    sender: ThreadReplySender;
  }): React.JSX.Element {
    const [report, setReport] = useState(false);
    return (
      <ThreadReplyContext.Provider value={sender}>
        <ThreadReplyComposer
          runId="run-reply"
          title="Otter"
          slot="inbox-card"
          onSent={() => undefined}
          suggests
        />
        <button type="button" data-testid="other" onClick={() => undefined}>
          Archive
        </button>
        <button
          type="button"
          data-testid="show-report"
          onClick={() => setReport(true)}>
          Show full report
        </button>
        <Dialog open={report} onClose={() => setReport(false)} label="Report">
          <span data-testid="report">The whole report</span>
        </Dialog>
      </ThreadReplyContext.Provider>
    );
  }

  afterEach(() => {
    localStorage.clear();
  });

  const found = (selector: string): HTMLElement | null =>
    document.body.querySelector<HTMLElement>(selector);

  const wait = (): Promise<void> =>
    act(
      () =>
        new Promise<void>((resolve) => {
          setTimeout(resolve, ASK_AFTER_MS + 100);
        }),
    );

  const escape = async (
    from: Element,
    type: 'keydown' | 'keyup' = 'keydown',
    repeat = false,
  ): Promise<void> => {
    await act(async () => {
      from.dispatchEvent(
        new KeyboardEvent(type, {
          key: 'Escape',
          code: 'Escape',
          repeat,
          bubbles: true,
          cancelable: true,
        }),
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
    });
  };

  async function paintReply(
    sender: ThreadReplySender,
    onClose = vi.fn(),
  ): Promise<void> {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    paint([FINISHED, APPROVAL], onClose, false, true, (card) =>
      card.key === FINISHED.key ? <ReplyCard sender={sender} /> : <span />,
    );
    await vi.waitFor(async () => {
      await act(async () => {
        found('textarea')!.focus();
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
      expect(document.activeElement).toBe(found('textarea'));
    });
  }

  it.each([
    ['another button of the card', () => found('[data-testid="other"]')!],
    [
      'a button outside the Inbox',
      () => document.body.appendChild(document.createElement('button')),
    ],
  ])(
    'takes the reply off on the first press from %s, and closes the Inbox on the next',
    async (_, pick) => {
      const onClose = vi.fn();
      const { sender, outcomes } = suggesting();
      await paintReply(sender, onClose);
      await wait();
      expect(found('[data-slot="suggested-reply"]')).not.toBeNull();
      const from = pick();
      act(() => from.focus());

      await escape(from);
      expect(found('[data-slot="suggested-reply"]')).toBeNull();
      expect(outcomes()).toContain('dismissed');
      await escape(from, 'keydown', true);
      expect(onClose).not.toHaveBeenCalled();

      await escape(from, 'keyup');
      await escape(from);
      expect(onClose).toHaveBeenCalledTimes(1);
      if (!found('[role="dialog"]')?.contains(from)) {
        from.remove();
      }
    },
  );

  it('lets a window opened over the card before the reply arrived take Escape first', async () => {
    const onClose = vi.fn();
    let arrive: (value: typeof READY) => void = () => undefined;
    const { sender, outcomes, asked } = suggesting(
      () =>
        new Promise((resolve) => {
          arrive = resolve;
        }),
    );
    await paintReply(sender, onClose);
    await wait();
    expect(asked).toHaveBeenCalledTimes(1);
    act(() => found('[data-testid="show-report"]')!.click());
    await act(async () => arrive(READY));
    expect(found('[data-slot="suggested-reply"]')).not.toBeNull();

    await escape(found('[data-testid="report"]')!);
    expect(found('[data-testid="report"]')).toBeNull();
    expect(found('[data-slot="suggested-reply"]')).not.toBeNull();
    expect(outcomes()).not.toContain('dismissed');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks nothing for a card no longer in view when who writes the replies changes, and stops offering what it showed', async () => {
    const { sender, asked, heard } = suggesting();
    await paintReply(sender);
    await wait();
    expect(asked).toHaveBeenCalledTimes(1);
    press('attention-gallery-next');
    expect(found('[data-slot="suggested-reply"]')).not.toBeNull();

    act(() => heard.changed());
    await wait();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(found('[data-slot="suggested-reply"]')).toBeNull();
  });

  it('closes the Inbox on Escape when the reply shown is on a card no longer in view', async () => {
    const onClose = vi.fn();
    const { sender, outcomes } = suggesting();
    await paintReply(sender, onClose);
    await wait();
    expect(found('[data-slot="suggested-reply"]')).not.toBeNull();
    press('attention-gallery-next');

    await escape(found('[data-slot="attention-gallery-next"]')!);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(outcomes()).not.toContain('dismissed');
  });
});
