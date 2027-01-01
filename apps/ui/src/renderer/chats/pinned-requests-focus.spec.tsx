// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchHardwareKeyboard } from '../components/hardware-keyboard';
import { ApprovalCard } from './approval-card';
import { type DockCard, PinnedRequests } from './pinned-requests';
import { useOneShotVerdict } from './use-one-shot-verdict';
import { PRESS_ON_ITS_WAY_MS } from './use-unasked-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const card = (id: string): DockCard => ({
  id,
  kind: 'request',
  payload: { questions: [{ question: `Question ${id}` }] },
});

function Submit({ id }: { id: string }): React.JSX.Element {
  const { respond } = useOneShotVerdict(null, false, async () => undefined);
  return (
    <button type="button" onClick={() => respond(true)}>
      Submit {id}
    </button>
  );
}

function draw(cards: DockCard[]): void {
  act(() => {
    root.render(
      <div>
        {cards.length > 0 ? (
          <PinnedRequests
            requests={cards}
            renderCard={(request) => <Submit id={request.id} />}
            askerOf={() => null}
          />
        ) : null}
        <textarea data-slot="composer-field" />
      </div>,
    );
  });
}

const submitOf = (id: string): HTMLButtonElement =>
  [...container.querySelectorAll('button')].find(
    (button) => button.textContent === `Submit ${id}`,
  )!;

describe('PinnedRequests keeps the keyboard’s place', () => {
  it('moves focus to the card shown next when the answered one leaves', async () => {
    draw([card('a'), card('b')]);
    act(() => {
      container
        .querySelector<HTMLElement>('button[aria-label="Previous request"]')!
        .click();
    });
    submitOf('a').focus();
    await act(async () => submitOf('a').click());

    draw([card('b')]);

    expect(document.activeElement).toBe(submitOf('b'));
  });

  it('answers nothing on the card shown next when the one before closed by itself', () => {
    vi.useFakeTimers();
    try {
      const pressed = vi.fn();
      container.addEventListener('click', pressed);
      draw([card('b'), card('a')]);
      submitOf('a').focus();

      draw([card('b')]);

      expect(document.activeElement).toBe(
        container.querySelector('[data-dock-card="b"]'),
      );
      act(() => submitOf('b').click());
      expect(pressed).not.toHaveBeenCalled();
      act(() => void vi.advanceTimersByTime(PRESS_ON_ITS_WAY_MS));
      act(() => submitOf('b').click());
      expect(pressed).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('moves focus to the composer when the last card leaves with the dock', async () => {
    draw([card('a')]);
    submitOf('a').focus();

    draw([]);
    await act(async () => {
      await Promise.resolve();
    });

    expect(document.activeElement).toBe(
      container.querySelector('[data-slot="composer-field"]'),
    );
  });

  it('raises no keyboard on a touch screen when the last card leaves', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    try {
      draw([card('a')]);
      submitOf('a').focus();

      draw([]);
      await act(async () => {
        await Promise.resolve();
      });

      expect(document.activeElement).not.toBe(
        container.querySelector('[data-slot="composer-field"]'),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('moves focus to the composer on a touch screen whose hardware keyboard answered', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    const stop = watchHardwareKeyboard();
    try {
      draw([card('a')]);
      submitOf('a').focus();
      submitOf('a').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );

      draw([]);
      await act(async () => {
        await Promise.resolve();
      });

      expect(document.activeElement).toBe(
        container.querySelector('[data-slot="composer-field"]'),
      );
    } finally {
      stop();
      vi.unstubAllGlobals();
    }
  });
});

describe('a docked card that came by itself', () => {
  const respond = vi.fn<(...answered: unknown[]) => Promise<void>>();
  const asks = (id: string, ...questions: string[]): DockCard => ({
    id,
    kind: 'request',
    payload: {
      questions: questions.map((question) => ({
        question,
        header: question,
        options: [{ label: `${question} yes` }, { label: `${question} no` }],
      })),
    },
  });
  const first = asks('first', 'Fix', 'Scope');
  const next = asks('next', 'Team');
  const show = (...cards: DockCard[]): void =>
    act(() => {
      root.render(
        <div>
          {cards.length === 0 ? null : (
            <PinnedRequests
              requests={cards}
              renderCard={({ id, kind, payload }) =>
                kind === 'request' ? (
                  <ApprovalCard
                    toolName="AskUserQuestion"
                    input={{}}
                    requestId={id}
                    questions={(payload as { questions: unknown }).questions}
                    verdict={null}
                    onRespond={respond}
                  />
                ) : (
                  <p>Nothing to answer</p>
                )
              }
              askerOf={() => null}
            />
          )}
        </div>,
      );
    });
  const press = (label: string): void => {
    const found = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-dock-card]:not([hidden]) button',
      ),
    ].find(({ textContent }) => textContent?.startsWith(label) === true);
    if (found === undefined) {
      throw new Error(`no button ${label}`);
    }
    found.focus();
    act(() => found.click());
  };
  const wait = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));

  beforeEach(() => {
    vi.useFakeTimers();
    respond.mockReset();
    respond.mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  it('takes no answer meant for a card another device closed right after a pick on it', () => {
    show(next, first);
    press('Fix yes');
    expect(respond).not.toHaveBeenCalled();

    show(next);
    expect(document.activeElement).toBe(
      container.querySelector('[data-dock-card="next"]'),
    );
    press('Team yes');
    expect(respond).not.toHaveBeenCalled();
    wait(PRESS_ON_ITS_WAY_MS);
    press('Team yes');
    expect(respond).toHaveBeenCalledTimes(1);
  });

  const pressedKey = (on: Element, init: KeyboardEventInit): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    act(() => void on.dispatchEvent(event));
    return event;
  };

  it('takes no second tap when two devices answered the card before and this answer was refused', async () => {
    let refuse = (): void => undefined;
    respond.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          refuse = () => reject(new Error('QUESTION_CLOSED'));
        }),
    );
    show(next, asks('first', 'Fix'));
    press('Fix yes');
    show(next);
    wait(PRESS_ON_ITS_WAY_MS / 2);
    press('Team yes');
    await act(async () => refuse());
    press('Team yes');
    expect(respond).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['another card waited', false],
    ['the next one came after it', true],
  ])(
    'takes no second press right after the user’s own answer when %s, and the next one from its control',
    async (_, alone) => {
      const only = asks('first', 'Fix');
      show(...(alone ? [only] : [next, only]));
      press('Fix yes');
      await act(async () => undefined);
      if (alone) {
        show();
      }
      show(next);
      if (!alone) {
        expect(document.activeElement?.tagName).toBe('BUTTON');
      }
      press('Team yes');
      expect(respond).toHaveBeenCalledTimes(1);
      wait(PRESS_ON_ITS_WAY_MS);
      press('Team yes');
      expect(respond).toHaveBeenCalledTimes(2);
    },
  );

  it('is never answered by an Enter still held from the card before', () => {
    show(next, asks('first', 'Fix'));
    press('Fix yes');
    show(next);
    wait(PRESS_ON_ITS_WAY_MS * 4);
    const held = { key: 'Enter', repeat: true };
    const control = document.activeElement!;
    expect(control.tagName).toBe('BUTTON');
    expect(pressedKey(control, held).defaultPrevented).toBe(true);
    expect(pressedKey(control, { key: 'Enter' }).defaultPrevented).toBe(false);

    const field = container.querySelector<HTMLTextAreaElement>(
      '[data-dock-card="next"] textarea',
    )!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(field, 'Billing');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    pressedKey(field, held);
    expect(respond).toHaveBeenCalledTimes(1);
    pressedKey(field, { key: 'Enter' });
    expect(respond).toHaveBeenCalledTimes(2);
  });

  it('gives the focus to the card, never a control, when an answer that failed is not what put the one before away', async () => {
    respond.mockRejectedValueOnce(new Error('offline'));
    show(next, asks('first', 'Fix'));
    press('Fix yes');
    await act(async () => undefined);
    show(next);
    expect(document.activeElement).toBe(
      container.querySelector('[data-dock-card="next"]'),
    );
  });

  it('takes no answer meant for a card that went with the whole dock a moment ago', () => {
    show(first);
    show();
    wait(PRESS_ON_ITS_WAY_MS / 2);
    show(next);
    press('Team yes');
    expect(respond).not.toHaveBeenCalled();
    wait(PRESS_ON_ITS_WAY_MS);
    press('Team yes');
    expect(respond).toHaveBeenCalledTimes(1);
  });

  it('takes no press meant for a card that asked nothing when a question comes over it', () => {
    const report: DockCard = { id: 'report', kind: 'recommendations' };
    show(report);
    show(report, next);
    press('Team yes');
    expect(respond).not.toHaveBeenCalled();
  });
});

describe('PinnedRequests brings a card asked for elsewhere on screen', () => {
  it('shows that card, focuses it and reports it shown', () => {
    const onRevealed = vi.fn();
    const render = (reveal: string | null): void => {
      act(() => {
        root.render(
          <PinnedRequests
            requests={[card('a'), card('b')]}
            renderCard={(request) => (
              <button type="button">Submit {request.id}</button>
            )}
            askerOf={() => null}
            reveal={reveal}
            onRevealed={onRevealed}
          />,
        );
      });
    };
    const shown = (): string | undefined =>
      container.querySelector<HTMLElement>('[data-dock-card]:not([hidden])')
        ?.dataset.dockCard;
    render(null);
    expect(shown()).toBe('b');

    render('a');

    expect(shown()).toBe('a');
    expect(document.activeElement).toBe(
      container.querySelector('[data-dock-card="a"]'),
    );
    expect(onRevealed).toHaveBeenCalled();
  });
});
