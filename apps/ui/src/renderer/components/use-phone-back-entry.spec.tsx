// @vitest-environment jsdom
import { act, StrictMode, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { afterPopstate } from '../__tests__/after-popstate';
import {
  FRAME_STEP_MS,
  HELD_SPARES,
  HISTORY_CAP,
  keepsHeldAddress,
  LANDING_MS,
  pushViewOverPage,
  usePhoneBackEntry,
  usePhoneBackHold,
} from './use-phone-back-entry';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let back: () => void = () => undefined;

function Probe({
  owner = 'chats',
  open,
  onBack,
}: {
  owner?: string;
  open: boolean;
  onBack: () => void;
}): null {
  back = usePhoneBackEntry(owner, open, onBack);
  return null;
}

/** Renders, then lets the deferred push run. */
async function draw(
  open: boolean,
  onBack: () => void,
  { strict = false, owner = 'chats' } = {},
): Promise<void> {
  const probe = <Probe owner={owner} open={open} onBack={onBack} />;
  await act(async () => {
    root.render(strict ? <StrictMode>{probe}</StrictMode> : probe);
  });
}

/** What iOS's edge swipe / Android's back does: a real traversal. */
const systemBack = (): Promise<void> =>
  afterPopstate(() => history.back(), 'the platform back');

// jsdom makes a traversal on two zero-delay timers, and timers of one delay run in the order they were set.
const landed = (): Promise<void> =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    }
  });

/** The platform back, and every step further it leads to. */
const backAndSettle = async (): Promise<void> => {
  await systemBack();
  await landed();
};

beforeEach(() => {
  // jsdom keeps one history across the file: start each case on an entry no
  // earlier case marked, or it would be adopted.
  history.replaceState(null, '');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  Reflect.deleteProperty(window, 'navigation');
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('usePhoneBackEntry', () => {
  it('pushes ONE history entry for an opening, even when StrictMode runs the effect twice', async () => {
    const push = vi.spyOn(history, 'pushState');
    await draw(true, vi.fn(), { strict: true });

    expect(push).toHaveBeenCalledTimes(1);
  });

  it('draws the page under a Back the browser animated settled at once, and plays it under any other Back', async () => {
    const begun = (endTime: number, startTime: number | null = null) => ({
      startTime,
      effect: { getComputedTiming: () => ({ endTime }) },
      finish: vi.fn(),
    });
    const row = begun(120);
    const spinner = begun(Infinity);
    const earlier = begun(120, 400);
    Object.assign(document, {
      timeline: { currentTime: 500 },
      getAnimations: () => [row, spinner, earlier],
    });
    const painted = (): Promise<void> =>
      new Promise((resolve) => {
        requestAnimationFrame(() => resolve());
      });
    try {
      await draw(true, vi.fn());

      window.dispatchEvent(new PopStateEvent('popstate'));
      await painted();
      expect(row.finish).not.toHaveBeenCalled();

      window.dispatchEvent(
        Object.assign(new PopStateEvent('popstate'), {
          hasUAVisualTransition: true,
        }),
      );
      await painted();
      expect(row.finish).toHaveBeenCalledOnce();
      expect(spinner.finish).not.toHaveBeenCalled();
      expect(earlier.finish).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(document, 'getAnimations');
      Reflect.deleteProperty(document, 'timeline');
    }
  });

  it('takes focus off a field before the platform Back closes its page, so what saves on blur saves', async () => {
    const order: string[] = [];
    function Page(): React.JSX.Element {
      const [open, setOpen] = useState(true);
      usePhoneBackEntry('board-card', open, () => {
        order.push('closed');
        setOpen(false);
      });
      return open ? (
        <input autoFocus onBlur={() => order.push('saved')} />
      ) : (
        <p>Tasks</p>
      );
    }
    await act(async () => {
      root.render(<Page />);
    });

    await systemBack();

    expect(order).toEqual(['saved', 'closed']);
  });

  it('pushes AFTER the rest of the commit’s effects, so the entry underneath carries what they wrote', async () => {
    // The shell's hash write for a view switch is a later effect in the same
    // flush as the page opening — stood in for by a later sibling's effect.
    const order: string[] = [];
    vi.spyOn(history, 'pushState').mockImplementation(() => {
      order.push('push');
    });
    await act(async () => {
      root.render(
        <>
          <Probe open onBack={vi.fn()} />
          <HashWrite onWrite={() => order.push('hash write')} />
        </>,
      );
    });

    expect(order).toEqual(['hash write', 'push']);
  });

  it('pushes nothing for a page that closed again before the deferred push ran', async () => {
    const push = vi.spyOn(history, 'pushState');
    const onBack = vi.fn();
    await act(async () => {
      flushSync(() => root.render(<Probe open onBack={onBack} />));
      flushSync(() => root.render(<Probe open={false} onBack={onBack} />));
    });

    expect(push).not.toHaveBeenCalled();
  });

  it('pushes a second entry for a page of the same kind opened over one still open, so back closes only it', async () => {
    const push = vi.spyOn(history, 'pushState');
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    function Two({ inner }: { inner: boolean }): null {
      usePhoneBackEntry('full-screen-dialog', true, closeOuter);
      usePhoneBackEntry('full-screen-dialog', inner, closeInner);
      return null;
    }
    await act(async () => {
      root.render(<Two inner={false} />);
    });
    await act(async () => {
      root.render(<Two inner />);
    });
    expect(push).toHaveBeenCalledTimes(2);

    await systemBack();

    expect(closeInner).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();
  });

  it('keeps a page’s entry when a page stacked on it pops, so the next back closes it', async () => {
    const closeTeam = vi.fn();
    const closeMember = vi.fn();
    function Stack({ member }: { member: boolean }): null {
      usePhoneBackEntry('team', true, closeTeam);
      usePhoneBackEntry('team-member', member, closeMember);
      return null;
    }
    await act(async () => {
      root.render(<Stack member={false} />);
    });
    await act(async () => {
      root.render(<Stack member />);
    });

    await systemBack();
    expect(closeMember).toHaveBeenCalledTimes(1);
    expect(closeTeam).not.toHaveBeenCalled();
    await act(async () => {
      root.render(<Stack member={false} />);
    });

    await systemBack();
    expect(closeTeam).toHaveBeenCalledTimes(1);
  });

  it('adopts both entries of a stack closed by a tab switch, so every later back closes one page', async () => {
    const push = vi.spyOn(history, 'pushState');
    const closeTeam = vi.fn();
    const closeMember = vi.fn();
    function Stack({ active }: { active: boolean }): null {
      usePhoneBackEntry('team', active, closeTeam, {
        stackedOwners: ['team-member'],
      });
      usePhoneBackEntry('team-member', active, closeMember);
      return null;
    }
    await act(async () => {
      root.render(<Stack active />);
    });
    await act(async () => {
      root.render(<Stack active={false} />);
    });
    await act(async () => {
      root.render(<Stack active />);
    });

    expect(push).toHaveBeenCalledTimes(2);
    await systemBack();
    expect(closeMember).toHaveBeenCalledTimes(1);
    expect(closeTeam).not.toHaveBeenCalled();
    await systemBack();
    expect(closeTeam).toHaveBeenCalledTimes(1);
  });

  it('takes the platform back past the entry of a stacked page that closed itself, closing the page under it', async () => {
    // The member removed from its own sheet: the sheet closes without a pop.
    const closeTeam = vi.fn();
    function Stack({ member }: { member: boolean }): null {
      usePhoneBackEntry('team', true, closeTeam, {
        stackedOwners: ['team-member'],
      });
      usePhoneBackEntry('team-member', member, vi.fn());
      return null;
    }
    await act(async () => {
      root.render(<Stack member />);
    });
    await act(async () => {
      root.render(<Stack member={false} />);
    });
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    await systemBack();
    await act(async () => {
      await vi.waitFor(() => expect(closeTeam).toHaveBeenCalledTimes(1));
    });
    expect(
      (history.state as Record<string, unknown> | null)?.geniroPhonePage,
    ).toBeUndefined();
  });

  describe('when a stacked page closed by a tab switch does not come back', () => {
    const closeTeam = vi.fn();
    function Stack({
      active,
      member,
    }: {
      active: boolean;
      member: boolean;
    }): null {
      usePhoneBackEntry('team', active, closeTeam, {
        stackedOwners: ['team-member'],
      });
      usePhoneBackEntry('team-member', active && member, vi.fn());
      return null;
    }
    const pageOfEntry = (): unknown =>
      (history.state as Record<string, unknown> | null)?.geniroPhonePage;

    beforeEach(async () => {
      closeTeam.mockReset();
      await act(async () => {
        root.render(<Stack active member />);
      });
      await act(async () => {
        root.render(<Stack active={false} member />);
      });
      await act(async () => {
        root.render(<Stack active member={false} />);
      });
    });

    it('takes the platform back past the entry left on top, closing the team', async () => {
      await systemBack();
      await act(async () => {
        await vi.waitFor(() => expect(closeTeam).toHaveBeenCalledTimes(1));
      });

      expect(pageOfEntry()).toBeUndefined();
    });
  });

  it('runs onBack once when the platform pops that entry, and not for the next pop', async () => {
    const onBack = vi.fn();
    await draw(true, onBack);

    await systemBack();
    expect(onBack).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('does not read a navigation that ADDS an entry — a link pasted into the tab — as back', async () => {
    const onBack = vi.fn();
    await draw(true, onBack);

    act(() => {
      history.pushState(null, '', '#/settings');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(onBack).not.toHaveBeenCalled();
  });

  it('routes the page’s own Back through history, so it pops the entry rather than leaving it behind', async () => {
    const onBack = vi.fn();
    await draw(true, onBack);

    await afterPopstate(() => back(), '‹ Back');

    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('pops ONCE for a double press, while the first pop is still on its way', async () => {
    const historyBack = vi.spyOn(history, 'back');
    const onBack = vi.fn();
    await draw(true, onBack);

    await afterPopstate(() => {
      back();
      back();
    }, 'a double ‹ Back');

    expect(historyBack).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('traverses to the entry under the page through the Navigation API, past entries a frame added', async () => {
    const traverseTo = vi.fn(() => ({
      committed: Promise.resolve(),
      finished: Promise.resolve(),
    }));
    const historyBack = vi.spyOn(history, 'back');
    const onBack = vi.fn();
    await draw(true, onBack);
    stubNavigation(['under', 'page'], traverseTo);
    act(() => back());

    expect(traverseTo).toHaveBeenCalledWith('under');
    expect(historyBack).not.toHaveBeenCalled();
  });

  it('closes on the one press a restored iOS tab ignores, and steps back through history from then on', async () => {
    const traverseTo = vi.fn(() => ({
      committed: new Promise(() => {}),
      finished: new Promise(() => {}),
    }));
    const onBack = vi.fn();
    await draw(true, onBack);
    stubNavigation(['under', 'page'], traverseTo);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      act(() => back());
      expect(onBack).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(LANDING_MS);
      });
      expect(onBack).toHaveBeenCalledTimes(1);
      act(() => {
        vi.runAllTimers();
      });
    } finally {
      vi.useRealTimers();
    }

    await draw(false, onBack);
    await draw(true, onBack);
    await afterPopstate(() => back(), 'the press after the ignored one');

    expect(traverseTo).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  describe('in a tab iOS restored, where `traverseTo` the entry it restored the tab on moves the browser and tells the page nothing', () => {
    async function loadPage(type: 'back_forward' | 'reload'): Promise<void> {
      vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
        { type } as PerformanceNavigationTiming,
      ]);
      vi.resetModules();
      const loaded = await import('./use-phone-back-entry');
      function Window({ open, onBack }: { open: boolean; onBack: () => void }) {
        back = loaded.usePhoneBackEntry('full-screen-dialog', open, onBack, {
          overFrame: true,
        });
        return null;
      }
      openWindow = (onBack) =>
        act(async () => {
          root.render(<Window open onBack={onBack} />);
        });
    }
    let openWindow: (onBack: () => void) => Promise<void>;
    let traversed: string[];
    let forgetListeners: () => void;

    beforeEach(() => {
      const listen = vi.spyOn(window, 'addEventListener');
      forgetListeners = () => {
        for (const [type, listener, options] of listen.mock.calls) {
          window.removeEventListener(type, listener, options);
        }
      };
      sessionStorage.clear();
      trackNavigation();
      const { navigation } = window as unknown as {
        navigation: { traverseTo: (key: string) => unknown };
      };
      traversed = [];
      navigation.traverseTo = (key) => {
        traversed.push(key);
        return {};
      };
    });

    afterEach(() => {
      forgetListeners();
      sessionStorage.clear();
    });

    it.each([
      ['as it was restored', []],
      ['after a reload of it', ['reload'] as const],
    ])('closes a window on its own press %s', async (_, reloads) => {
      await loadPage('back_forward');
      for (const type of reloads) {
        await loadPage(type);
      }
      const onBack = vi.fn();
      await openWindow(onBack);
      await afterPopstate(() => back(), 'the window’s ✕');

      expect(onBack).toHaveBeenCalledTimes(1);
      expect(traversed).toEqual([]);
    });
  });

  describe('the address a Back lands on once the app moved over the open page', () => {
    const read = async (go: () => Promise<void>): Promise<unknown[]> => {
      const kept: boolean[] = [];
      const route = (): void => {
        kept.push(keepsHeldAddress('#/chats/new'));
      };
      window.addEventListener('hashchange', route);
      await go();
      window.removeEventListener('hashchange', route);
      return [...kept, location.hash];
    };

    beforeEach(() => {
      history.replaceState(null, '', '#/chats/old');
    });

    it.each(['full-screen-dialog', 'bottom-sheet'])(
      'is the one on show when the Back closed a layer: %s',
      async (owner) => {
        await draw(true, vi.fn(), { owner });
        history.replaceState(history.state, '', '#/chats/new');

        expect(await read(systemBack)).toEqual([true, '#/chats/new']);
      },
    );

    it('is the one on show under a layer the closed one was opened from, which stays open', async () => {
      const closeOuter = vi.fn();
      function Two({ inner }: { inner: boolean }): null {
        usePhoneBackEntry('full-screen-dialog', true, closeOuter);
        usePhoneBackEntry('full-screen-dialog', inner, vi.fn());
        return null;
      }
      await act(async () => {
        root.render(<Two inner={false} />);
      });
      await act(async () => {
        root.render(<Two inner />);
      });
      history.replaceState(history.state, '', '#/chats/new');

      expect(await read(systemBack)).toEqual([true, '#/chats/new']);
      expect(closeOuter).not.toHaveBeenCalled();
      expect(await read(systemBack)).toEqual([true, '#/chats/new']);
      expect(closeOuter).toHaveBeenCalledTimes(1);
    });

    it('is the open thread’s own over the entry a viewer that closed itself left on another thread', async () => {
      const owner = 'full-screen-dialog';
      await draw(true, vi.fn(), { owner });
      await draw(false, vi.fn(), { owner });
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
      history.replaceState(history.state, '', '#/chats/new');
      window.dispatchEvent(new Event('pointerdown'));
      await draw(true, vi.fn(), { owner });

      expect(await read(systemBack)).toEqual(['#/chats/new']);
    });

    it('is the entry’s own when the Back closed a page, or left one a layer closed on earlier', async () => {
      await draw(true, vi.fn());
      history.replaceState(history.state, '', '#/chats/new');
      expect(await read(systemBack)).toEqual([false, '#/chats/old']);

      await draw(true, vi.fn(), { owner: 'full-screen-dialog' });
      await draw(false, vi.fn(), { owner: 'full-screen-dialog' });
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
      history.replaceState(history.state, '', '#/chats/new');
      expect(await read(systemBack)).toEqual([false, '#/chats/old']);
    });
  });

  it('works where `crypto.randomUUID` does not exist — the phone’s plain-http LAN page', async () => {
    vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
      throw new TypeError('crypto.randomUUID is not a function');
    });
    const push = vi.spyOn(history, 'pushState');
    const onBack = vi.fn();
    await draw(true, onBack);

    expect(push).toHaveBeenCalledTimes(1);
    await systemBack();
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('usePhoneBackHold', () => {
  function Held({ hold, onBack }: { hold: boolean; onBack: () => void }): null {
    back = usePhoneBackEntry('chats', true, onBack);
    usePhoneBackHold(hold);
    return null;
  }

  async function drawHeld(hold: boolean, onBack: () => void): Promise<void> {
    await act(async () => {
      root.render(<Held hold={hold} onBack={onBack} />);
    });
  }

  const flushTimers = (): Promise<void> =>
    act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    });

  const state = (): Record<string, unknown> =>
    (history.state as Record<string, unknown> | null) ?? {};

  // A hold outlives its component until its step back lands: the next case starts none before that.
  afterEach(async () => {
    await act(async () => {
      root.render(null);
    });
    await landed();
  });

  /** One platform Back under a hold, and the return that answers it. */
  const heldBack = async (): Promise<void> => {
    await systemBack();
    await vi.waitFor(() => expect(state().geniroPhoneHeld).toBeDefined());
    await vi.waitFor(() => expect(state().place).toBe(HELD_SPARES));
  };

  /** Waits out the hold's step back over its spares. */
  const released = (): Promise<void> =>
    act(async () => {
      await vi.waitFor(() => {
        expect(state()).not.toHaveProperty('geniroPhoneHeld');
        expect(state()).not.toHaveProperty('geniroPhoneHeldUnder');
      });
    });

  it('closes nothing however many platform Backs are pressed while held, going forward again each time', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    const page = state().geniroPhonePage;
    await drawHeld(true, onBack);
    const push = vi.spyOn(history, 'pushState');

    for (let pressed = 0; pressed < HELD_SPARES * 4; pressed++) {
      await heldBack();
    }

    expect(onBack).not.toHaveBeenCalled();
    expect(state().geniroPhonePage).toBe(page);
    expect(push).not.toHaveBeenCalled();
  });

  it('steps back over the spares once the hold ends, so the next Back closes the page', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    const page = state().geniroPhonePage;
    await drawHeld(true, onBack);
    await heldBack();

    await drawHeld(false, onBack);
    await released();
    await flushTimers();

    expect(state().geniroPhonePage).toBe(page);
    await systemBack();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('waits for a return under way before stepping back, when the hold ends right after a Back', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    const page = state().geniroPhonePage;
    await drawHeld(true, onBack);
    await systemBack();

    await drawHeld(false, onBack);
    await released();
    await flushTimers();

    expect(onBack).not.toHaveBeenCalled();
    expect(state().geniroPhonePage).toBe(page);
    await systemBack();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('keeps the address an answer moved to while a return was under way', async () => {
    const onBack = vi.fn();
    history.replaceState(null, '', '#/asked');
    await drawHeld(false, onBack);
    await drawHeld(true, onBack);
    // The answer lands between the Back and the return: the shell writes on the entry reached.
    window.addEventListener(
      'popstate',
      () => {
        history.replaceState(history.state, '', '#/answered');
        flushSync(() => root.render(<Held hold={false} onBack={onBack} />));
      },
      { once: true },
    );

    await backAndSettle();

    expect(location.hash).toBe('#/answered');
    expect(onBack).not.toHaveBeenCalled();
  });

  it('keeps the shell from routing on a traversal of its own, writing the address back', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    expect(keepsHeldAddress('#/thread')).toBe(false);
    await drawHeld(true, onBack);

    history.replaceState(state(), '', '#/elsewhere');

    expect(keepsHeldAddress('#/thread')).toBe(true);
    expect(location.hash).toBe('#/thread');
  });

  it('waits again for a Back that arrives as the hold is ending, before stepping back', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    await drawHeld(true, onBack);
    const go = vi.spyOn(history, 'go').mockImplementation(() => undefined);
    const landOn = (place: number): void => {
      history.replaceState({ ...state(), place }, '');
      window.dispatchEvent(new PopStateEvent('popstate'));
    };

    await act(async () => {
      landOn(HELD_SPARES - 1);
    });
    await drawHeld(false, onBack);
    await flushTimers();
    await act(async () => {
      landOn(HELD_SPARES);
      landOn(HELD_SPARES - 1);
    });
    await flushTimers();

    expect(go.mock.calls).toEqual([[1], [1]]);

    await act(async () => {
      landOn(HELD_SPARES);
    });
    await flushTimers();

    expect(go.mock.calls).toEqual([[1], [1], [-HELD_SPARES]]);
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await flushTimers();
  });

  it('does not go forward again after the app’s own way back during a hold', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    await drawHeld(true, onBack);

    await afterPopstate(() => back(), 'the page’s own Back');
    await flushTimers();
    await flushTimers();

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(state()).not.toHaveProperty('geniroPhoneHeld');
    expect(state()).not.toHaveProperty('geniroPhonePage');
  });

  it('goes back to the entry under the page and no further when its close and the end of the hold come together', async () => {
    for (let step = 1; step <= HELD_SPARES * 2; step++) {
      history.pushState({ step }, '');
    }
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    await drawHeld(true, onBack);

    await afterPopstate(() => {
      flushSync(() => root.render(<Held hold={false} onBack={onBack} />));
      back();
    }, 'the page’s own Back');
    await flushTimers();
    await flushTimers();

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(state().step).toBe(HELD_SPARES * 2);
    expect(state()).not.toHaveProperty('geniroPhonePage');
  });

  it('returns through the Navigation API from under every spare, the page reading nothing of it', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    const keys = ['under', 'page', 'spare-1', 'spare-2', 'spare-3'];
    const currentEntry = { index: keys.length - 1, key: keys.at(-1) };
    const traverseTo = vi.fn(() => ({}));
    Object.defineProperty(window, 'navigation', {
      configurable: true,
      value: {
        currentEntry,
        entries: () => keys.map((key, index) => ({ key, index })),
        traverseTo,
      },
    });
    await drawHeld(true, onBack);

    currentEntry.index = 0;
    history.replaceState(null, '');
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(traverseTo).toHaveBeenCalledWith('spare-3');
    expect(onBack).not.toHaveBeenCalled();
    // Lands the return, or the hold waits for it past this case.
    Reflect.deleteProperty(window, 'navigation');
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
  });

  it('stays on the address an answer moved to as the hold ends, rather than stepping back off it', async () => {
    function Moving({ done }: { done: boolean }): null {
      usePhoneBackEntry('chats', true, vi.fn());
      usePhoneBackHold(!done);
      useEffect(() => {
        if (done) {
          history.replaceState(history.state, '', '#/answered');
        }
      }, [done]);
      return null;
    }
    history.replaceState(history.state, '', '#/asked');
    await act(async () => {
      root.render(<Moving done={false} />);
    });

    await act(async () => {
      root.render(<Moving done />);
    });
    await flushTimers();
    await flushTimers();

    expect(location.hash).toBe('#/answered');
  });

  it('stays there too as the layer that asked closes past the spares it left', async () => {
    const onBack = vi.fn();
    function Asking({ hold }: { hold: boolean }): null {
      back = usePhoneBackEntry('full-screen-dialog', true, onBack);
      usePhoneBackHold(hold);
      return null;
    }
    history.replaceState(null, '', '#/asked');
    await act(async () => {
      root.render(<Asking hold={false} />);
    });
    await act(async () => {
      root.render(<Asking hold />);
    });
    history.replaceState(history.state, '', '#/answered');
    await act(async () => {
      root.render(<Asking hold={false} />);
    });
    await flushTimers();
    const route = vi.fn(() => keepsHeldAddress('#/answered'));
    window.addEventListener('hashchange', route);

    await afterPopstate(() => back(), 'the close');
    window.removeEventListener('hashchange', route);

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(route).toHaveReturnedWith(true);
    expect(location.hash).toBe('#/answered');
  });

  it('pushes nothing where no open page holds the entry, as in the desktop window', async () => {
    function Bare({ hold }: { hold: boolean }): null {
      usePhoneBackHold(hold);
      return null;
    }
    const push = vi.spyOn(history, 'pushState');

    await act(async () => {
      root.render(<Bare hold />);
    });

    expect(push).not.toHaveBeenCalled();
  });
});

describe('usePhoneBackHold — an answer that moved the app', () => {
  let closeWindow: () => void = () => undefined;
  let closePage: () => void = () => undefined;
  const onWindow = vi.fn();
  const onPage = vi.fn();

  function Screen({
    address,
    window: open = false,
    hold = false,
    page = null,
  }: {
    address: string;
    window?: boolean;
    hold?: boolean;
    page?: string | null;
  }): null {
    closeWindow = usePhoneBackEntry('full-screen-dialog', open, onWindow, {
      passWhenClosed: true,
      overFrame: true,
    });
    usePhoneBackEntry('section', page === 'section', onPage);
    closePage = usePhoneBackEntry('agent', page === 'agent', onPage);
    usePhoneBackHold(hold);
    useEffect(() => {
      history.replaceState(history.state, '', address);
    }, [address]);
    return null;
  }

  const drawScreen = async (
    props: React.ComponentProps<typeof Screen>,
  ): Promise<void> => {
    await act(async () => {
      root.render(<Screen {...props} />);
    });
    await landed();
  };

  /** New agent on Teams: its Create opens the agent's page. */
  const create = async (): Promise<void> => {
    await drawScreen({ address: '#/teams', window: true });
    await drawScreen({ address: '#/teams', window: true, hold: true });
    await drawScreen({ address: '#/agents/ann', page: 'agent' });
  };
  const createAndGoBack = async (): Promise<void> => {
    onPage.mockClear();
    await create();
    await backAndSettle();
    expect(onPage).toHaveBeenCalledTimes(1);
    await drawScreen({ address: '#/teams' });
  };

  const currentPage = (): unknown =>
    (history.state as Record<string, unknown> | null)?.geniroPhonePage;

  const startOver = (address: string): void => {
    onWindow.mockClear();
    onPage.mockClear();
    history.replaceState(history.state, '', '#/chats');
    history.pushState({ list: true }, '', address);
  };

  it('closes a window opened again after it on the first Back', async () => {
    startOver('#/teams');
    await createAndGoBack();
    await drawScreen({ address: '#/teams', window: true });

    await backAndSettle();

    expect(onWindow).toHaveBeenCalledTimes(1);
  });

  it('leaves nothing of it under a window opened again and closed by its own ✕', async () => {
    startOver('#/teams');
    await createAndGoBack();
    await drawScreen({ address: '#/teams', window: true });
    const go = vi.spyOn(history, 'go');

    await afterPopstate(() => closeWindow(), 'the ✕');
    await landed();

    expect(go).not.toHaveBeenCalled();
    expect(onWindow).toHaveBeenCalledTimes(1);
    expect(history.state).toHaveProperty('list');
    expect(history.state).not.toHaveProperty('geniroPhonePage');
  });

  it.each([1, 2])(
    'leaves the list on the first Back with nothing open, after %i of them',
    async (times) => {
      trackNavigation();
      startOver('#/teams');
      for (let made = 0; made < times; made++) {
        await createAndGoBack();
      }

      await backAndSettle();

      expect(location.hash).toBe('#/chats');
    },
  );

  it('leaves the list on the first Back once a tab returned to it', async () => {
    trackNavigation();
    startOver('#/teams');
    await drawScreen({ address: '#/teams', window: true });
    await drawScreen({ address: '#/teams', window: true, hold: true });
    await drawScreen({ address: '#/projects/one' });
    await drawScreen({ address: '#/teams' });

    await backAndSettle();

    expect(location.hash).toBe('#/chats');
  });

  it('returns to the list by the opened page’s own ‹', async () => {
    startOver('#/teams');
    await create();

    await afterPopstate(() => closePage(), 'the ‹');
    await landed();

    expect(onPage).toHaveBeenCalledTimes(1);
    expect(location.hash).toBe('#/agents/ann');
    expect(String(currentPage())).toMatch(/^full-screen-dialog:/);
  });

  it('returns to the page it was asked on, whose next Back closes that page', async () => {
    trackNavigation();
    startOver('#/settings');
    await drawScreen({ address: '#/settings/memory', page: 'section' });
    await drawScreen({
      address: '#/settings/memory',
      page: 'section',
      hold: true,
    });
    await drawScreen({ address: '#/chats/run-1' });

    await backAndSettle();
    expect(location.hash).toBe('#/settings/memory');
    expect(String(currentPage())).toMatch(/^section:/);
    await drawScreen({ address: '#/settings/memory', page: 'section' });
    expect(onPage).not.toHaveBeenCalled();
    await backAndSettle();

    expect(onPage).toHaveBeenCalledTimes(1);
  });

  it('closes the page alone on the first Back once a tab opened it again', async () => {
    trackNavigation();
    startOver('#/settings');
    const section = { address: '#/settings/memory', page: 'section' };
    await drawScreen(section);
    await drawScreen({ ...section, window: true });
    await drawScreen({ ...section, window: true, hold: true });
    await drawScreen({ address: '#/chats/run-1' });
    await drawScreen(section);

    await backAndSettle();

    expect(onPage).toHaveBeenCalledTimes(1);
    expect(history.state).toHaveProperty('list');
    expect(currentPage()).toBeUndefined();
  });
});

describe('usePhoneBackEntry — a sheet closed by a pick', () => {
  function Sheet({
    sheet,
    hold = false,
    onPage,
    onSheet,
    other = false,
    onOther = () => undefined,
  }: {
    sheet: boolean;
    hold?: boolean;
    onPage: () => void;
    onSheet: () => void;
    other?: boolean;
    onOther?: () => void;
  }): null {
    back = usePhoneBackEntry('editor', true, onPage);
    usePhoneBackEntry('bottom-sheet', sheet, onSheet, { passWhenClosed: true });
    usePhoneBackEntry('full-screen-dialog', other, onOther);
    usePhoneBackHold(hold);
    return null;
  }
  const drawSheet = async (
    props: React.ComponentProps<typeof Sheet>,
  ): Promise<void> => {
    await act(async () => {
      root.render(<Sheet {...props} />);
    });
  };
  it('spends no closed sheet’s step on a held dialog’s own traversal', async () => {
    const onPage = vi.fn();
    const onSheet = vi.fn();
    const draw = (sheet: boolean, hold = false): Promise<void> =>
      drawSheet({ sheet, hold, onPage, onSheet });
    await draw(false);
    await draw(true);
    await draw(false);
    await landed();
    // Under the entry: the one before the page, the page's and the sheet's.
    const top = 2 + HELD_SPARES;
    const position = { index: top };
    Object.defineProperty(window, 'navigation', {
      configurable: true,
      value: {
        get currentEntry() {
          return { index: position.index, key: `${position.index}` };
        },
        entries: () =>
          Array.from({ length: top + 1 }, (_, i) => ({
            key: `${i}`,
            url: location.href,
          })),
        traverseTo: (key: string) => {
          const to = Number(key);
          window.addEventListener('popstate', () => (position.index = to), {
            once: true,
            capture: true,
          });
          history.go(to - position.index);
          return {};
        },
      },
    });
    await draw(false, true);

    // Presses that queued land on the entry under the closed sheet's.
    position.index = 1;
    await afterPopstate(() => history.go(1 - top), 'the queued platform backs');
    await landed();
    await draw(false);
    await landed();
    // Back on the entry the sheet was closed over, one press from closing the page.
    Reflect.deleteProperty(window, 'navigation');

    await backAndSettle();

    expect(onPage).toHaveBeenCalledTimes(1);
  });

  it('closes the page under it on the first Back after the pick, rather than spending that Back on its entry', async () => {
    const onPage = vi.fn();
    const onSheet = vi.fn();
    await drawSheet({ sheet: false, onPage, onSheet });
    await drawSheet({ sheet: true, onPage, onSheet });
    await drawSheet({ sheet: false, onPage, onSheet });

    await backAndSettle();

    expect(onPage).toHaveBeenCalledTimes(1);
    expect(onSheet).not.toHaveBeenCalled();
  });

  it('closes the page on the first Back after a pick in a sheet whose own menu was opened and picked from', async () => {
    const onPage = vi.fn();
    function Sheets({ open }: { open: readonly string[] }): null {
      usePhoneBackEntry('page', true, onPage);
      const passing = { passWhenClosed: true };
      usePhoneBackEntry(
        'bottom-sheet',
        open.includes('menu'),
        vi.fn(),
        passing,
      );
      usePhoneBackEntry(
        'bottom-sheet',
        open.includes('range'),
        vi.fn(),
        passing,
      );
      usePhoneBackEntry(
        'bottom-sheet',
        open.includes('calendar'),
        vi.fn(),
        passing,
      );
      return null;
    }
    for (const open of [
      [],
      ['menu'],
      ['range'],
      ['range', 'calendar'],
      ['range'],
      ['range', 'calendar'],
      ['range'],
      [],
    ]) {
      await act(async () => {
        root.render(<Sheets open={open} />);
      });
      await landed();
    }

    await backAndSettle();

    expect(onPage).toHaveBeenCalledTimes(1);
  });

  it('closes the place picked in sheets, then the page, one per Back, where the address names the place', async () => {
    const onPage = vi.fn();
    const onPlace = vi.fn();
    function Places({
      place,
      sheet,
    }: {
      place: string | null;
      sheet: boolean;
    }): null {
      usePhoneBackEntry('list', true, onPage, {
        stackedOwners: ['place'],
        addressFollowsPicks: true,
      });
      usePhoneBackEntry('place', place !== null, onPlace, {
        addressFollowsPicks: true,
      });
      usePhoneBackEntry('bottom-sheet', sheet, () => undefined, {
        passWhenClosed: true,
      });
      useEffect(() => {
        const address = place === null ? '#/list' : `#/list/${place}`;
        history.replaceState(history.state, '', address);
      }, [place]);
      return null;
    }
    const drawPlaces = async (
      place: string | null,
      sheet: boolean,
    ): Promise<void> => {
      await act(async () => {
        root.render(<Places place={place} sheet={sheet} />);
      });
      await landed();
    };
    await drawPlaces(null, false);
    await drawPlaces(null, true);
    await drawPlaces('a', false);
    await drawPlaces('a', true);
    await drawPlaces('b', false);

    await backAndSettle();
    expect(onPlace).toHaveBeenCalledTimes(1);
    expect(onPage).not.toHaveBeenCalled();

    await drawPlaces(null, false);
    await backAndSettle();
    expect(onPage).toHaveBeenCalledTimes(1);
  });

  it('leaves its entry under a viewer the pick opened later, so Back closes the viewer alone, and the next Back the page', async () => {
    const onPage = vi.fn();
    const onOther = vi.fn();
    await drawSheet({ sheet: false, onPage, onSheet: vi.fn() });
    await drawSheet({ sheet: true, onPage, onSheet: vi.fn() });
    await drawSheet({ sheet: false, onPage, onSheet: vi.fn() });
    await landed();
    await drawSheet({
      sheet: false,
      other: true,
      onPage,
      onOther,
      onSheet: vi.fn(),
    });

    await backAndSettle();
    expect(onOther).toHaveBeenCalledTimes(1);
    expect(onPage).not.toHaveBeenCalled();

    await drawSheet({
      sheet: false,
      other: false,
      onPage,
      onOther,
      onSheet: vi.fn(),
    });
    await backAndSettle();
    expect(onPage).toHaveBeenCalledTimes(1);
  });
});

describe('usePhoneBackEntry — a page reloaded with a sheet and its confirmation open', () => {
  const onPage = vi.fn();
  const onSheet = vi.fn();
  const onConfirm = vi.fn();
  let closeSheet: () => void = () => undefined;
  function Page({
    sheet,
    confirm,
  }: {
    sheet: boolean;
    confirm: boolean;
  }): null {
    usePhoneBackEntry('projects', true, onPage);
    closeSheet = usePhoneBackEntry('bottom-sheet', sheet, onSheet, {
      passWhenClosed: true,
    });
    usePhoneBackEntry('full-screen-dialog', confirm, onConfirm, {
      passWhenClosed: true,
    });
    return null;
  }
  const drawPage = async (sheet: boolean, confirm: boolean): Promise<void> => {
    await act(async () => {
      root.render(<Page sheet={sheet} confirm={confirm} />);
    });
  };
  const closed = (): number[] =>
    [onConfirm, onSheet, onPage].map((spy) => spy.mock.calls.length);

  beforeEach(async () => {
    for (const spy of [onPage, onSheet, onConfirm]) {
      spy.mockReset();
    }
    const run = Math.random();
    const [page, sheet, confirm] = [
      `projects:${run}`,
      `bottom-sheet:${run}`,
      `full-screen-dialog:${run}`,
    ];
    history.replaceState({ geniroPhoneUnder: page }, '');
    history.pushState(
      {
        geniroPhonePage: page,
        geniroPhoneUnder: sheet,
        geniroPhoneStack: [page],
      },
      '',
    );
    history.pushState(
      {
        geniroPhonePage: sheet,
        geniroPhoneUnder: confirm,
        geniroPhoneStack: [page, sheet],
      },
      '',
    );
    history.pushState(
      {
        geniroPhonePage: confirm,
        geniroPhoneStack: [page, sheet, confirm],
      },
      '',
    );
    await drawPage(false, false);
  });

  it('closes one layer per Back once both are open again, never the page with the sheet', async () => {
    await drawPage(true, false);
    await drawPage(true, true);

    await backAndSettle();
    expect(closed()).toEqual([1, 0, 0]);
    await drawPage(true, false);

    await backAndSettle();
    expect(closed()).toEqual([1, 1, 0]);
    await drawPage(false, false);

    await backAndSettle();
    expect(closed()).toEqual([1, 1, 1]);
  });

  it('closes the sheet alone when its confirmation does not come back', async () => {
    await drawPage(true, false);

    await afterPopstate(() => closeSheet(), 'the sheet’s own close');
    await landed();
    expect(closed()).toEqual([0, 1, 0]);
    await drawPage(false, false);

    await backAndSettle();
    expect(closed()).toEqual([0, 1, 1]);
  });

  it('closes a dialog opened from the page itself alone, past the entry the sheet left', async () => {
    await drawPage(false, true);

    await backAndSettle();
    expect(closed()).toEqual([1, 0, 0]);
    await drawPage(false, false);

    await backAndSettle();
    expect(closed()).toEqual([1, 0, 1]);
  });
});

describe('usePhoneBackEntry — a page reloaded with a window open that does not come back', () => {
  const onOuter = vi.fn();
  const onPage = vi.fn();
  const onList = vi.fn();
  let closeList: () => void = () => undefined;
  function List({ onClose }: { onClose: () => void }): null {
    closeList = usePhoneBackEntry('bottom-sheet', true, onClose, {
      passWhenClosed: true,
    });
    return null;
  }
  function Screen({
    list,
    kept,
    page = true,
  }: {
    list: boolean;
    kept: boolean;
    page?: boolean;
  }) {
    usePhoneBackEntry('team', true, onOuter, {
      stackedOwners: ['team-member'],
    });
    usePhoneBackEntry('team-member', page, onPage);
    usePhoneBackEntry('bottom-sheet', kept && list, onList, {
      passWhenClosed: true,
    });
    return !kept && list ? <List onClose={onList} /> : null;
  }
  const drawScreen = async (list: boolean, kept = false): Promise<void> => {
    await act(async () => {
      root.render(<Screen list={list} kept={kept} />);
    });
  };
  const closed = (): number[] =>
    [onList, onPage, onOuter].map((spy) => spy.mock.calls.length);

  beforeEach(async () => {
    for (const spy of [onList, onPage, onOuter]) {
      spy.mockReset();
    }
    const run = Math.random();
    const [outer, page, dialog] = [
      `team:${run}`,
      `team-member:${run}`,
      `full-screen-dialog:${run}`,
    ];
    history.replaceState({ geniroPhoneUnder: outer }, '');
    history.pushState(
      {
        geniroPhonePage: outer,
        geniroPhoneUnder: page,
        geniroPhoneStack: [outer],
      },
      '',
    );
    history.pushState(
      {
        geniroPhonePage: page,
        geniroPhoneUnder: dialog,
        geniroPhoneStack: [outer, page],
      },
      '',
    );
    history.pushState(
      {
        geniroPhonePage: dialog,
        geniroPhoneStack: [outer, page, dialog],
      },
      '',
    );
    await drawScreen(false);
  });

  it('closes a list alone, then one page per Back', async () => {
    await drawScreen(true);

    await afterPopstate(() => closeList(), 'the list’s own close');
    await landed();
    expect(closed()).toEqual([1, 0, 0]);
    await drawScreen(false);

    const steps = vi.spyOn(history, 'back');
    await backAndSettle();
    expect(closed()).toEqual([1, 1, 0]);
    expect(steps).toHaveBeenCalledTimes(2);
  });

  it('takes one Back to close the outer page once the page over it closed itself after a list', async () => {
    await drawScreen(true);
    await afterPopstate(() => closeList(), 'the list’s own close');
    await landed();
    await act(async () => {
      root.render(<Screen list={false} kept={false} page={false} />);
    });
    await landed();

    await backAndSettle();

    expect(closed()).toEqual([1, 0, 1]);
  });

  it('closes a list opened again after a pick alone', async () => {
    await drawScreen(true, true);
    await drawScreen(false, true);
    await landed();
    await drawScreen(true, true);

    await backAndSettle();

    expect(closed()).toEqual([1, 0, 0]);
  });

  it.each([
    ['closes with it still drawn', true],
    ['takes it off the screen', false],
  ])('closes the page on one Back after a pick that %s', async (_, kept) => {
    await drawScreen(true, kept);
    await drawScreen(false, kept);
    await landed();

    await backAndSettle();

    expect(closed()).toEqual([0, 1, 0]);
  });
});

describe('usePhoneBackEntry — a page left and Backed into again', () => {
  function Thread({
    page,
    sheet = false,
    viewer = false,
    hold = false,
    onPage,
  }: {
    page: boolean;
    sheet?: boolean;
    viewer?: boolean;
    hold?: boolean;
    onPage: () => void;
  }): null {
    usePhoneBackEntry('chats', page, onPage);
    usePhoneBackEntry('bottom-sheet', sheet, vi.fn(), {
      passWhenClosed: true,
    });
    usePhoneBackEntry('full-screen-dialog', viewer, vi.fn());
    usePhoneBackHold(hold);
    return null;
  }
  const drawThread = async (
    props: React.ComponentProps<typeof Thread>,
  ): Promise<void> => {
    await act(async () => {
      root.render(<Thread {...props} />);
    });
  };
  /** A tab press to another view: the shell writes that view's address once the page has closed. */
  const pressTab = async (props: React.ComponentProps<typeof Thread>) => {
    pushViewOverPage();
    await act(async () => {
      root.render(<Thread {...props} page={false} />);
      history.replaceState(history.state, '', '#/tasks');
    });
    await landed();
  };
  const returnTo = async (
    props: React.ComponentProps<typeof Thread>,
  ): Promise<number> => {
    const push = vi.spyOn(history, 'pushState');
    await systemBack();
    history.replaceState(history.state, '', '#/chats/run-1');
    await drawThread(props);
    await landed();
    const pushed = push.mock.calls.length;
    push.mockRestore();
    return pushed;
  };

  it('pushes nothing after a Back from a tab back into the page, and the next Back closes it', async () => {
    const onPage = vi.fn();
    await drawThread({ page: true, onPage });
    await pressTab({ page: true, onPage });

    expect(await returnTo({ page: true, onPage })).toBe(0);
    expect(onPage).not.toHaveBeenCalled();
    await backAndSettle();
    expect(onPage).toHaveBeenCalledTimes(1);
  });
});

describe('usePhoneBackEntry — a close over a frame in a history at the browser’s cap', () => {
  const closeThread = vi.fn();
  const closeView = vi.fn();
  let closeOver: () => void = () => undefined;

  function ThreadWithView({ view }: { view: boolean }): null {
    usePhoneBackEntry('thread', true, closeThread);
    closeOver = usePhoneBackEntry('full-screen-dialog', view, closeView, {
      overFrame: true,
    });
    return null;
  }

  async function openViewOverThread(): Promise<void> {
    closeThread.mockClear();
    closeView.mockClear();
    await act(async () => {
      root.render(<ThreadWithView view={false} />);
    });
    await act(async () => {
      root.render(<ThreadWithView view />);
    });
  }

  async function closeAndSettle(): Promise<void> {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      act(() => closeOver());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(FRAME_STEP_MS * (HISTORY_CAP + 6));
      });
    } finally {
      vi.useRealTimers();
    }
    await act(async () => {
      root.render(<ThreadWithView view={false} />);
    });
  }

  const pageOf = (): unknown =>
    (history.state as Record<string, unknown> | null)?.geniroPhonePage;

  it('writes back the thread’s entry and the one under it once no step lands, so one Back closes the thread', async () => {
    await openViewOverThread();
    vi.spyOn(history, 'length', 'get').mockReturnValue(HISTORY_CAP);
    const steps = vi.spyOn(history, 'back').mockImplementation(() => {});

    await closeAndSettle();

    expect(closeView).toHaveBeenCalledTimes(1);
    expect(steps).toHaveBeenCalledTimes(HISTORY_CAP + 1);
    expect(String(pageOf())).toMatch(/^thread:/);
    steps.mockRestore();
    await systemBack();
    expect(closeThread).toHaveBeenCalledTimes(1);
  });

  it('stops on the first screen it reaches when that is not the one under the view, rather than walking the app through its history', async () => {
    for (const screen of ['#/one', '#/two', '#/three', '#/four']) {
      history.pushState(null, '', screen);
    }
    await openViewOverThread();
    vi.spyOn(history, 'length', 'get').mockReturnValue(HISTORY_CAP);
    const screens: string[] = [];
    const seen = (): void => void screens.push(location.hash);
    window.addEventListener('hashchange', seen);
    const step = history.back.bind(history);
    const steps = vi
      .spyOn(history, 'back')
      .mockImplementationOnce(() => history.go(-3))
      .mockImplementation(step);
    act(() => closeOver());
    await landed();
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, FRAME_STEP_MS * 3);
      });
    });
    window.removeEventListener('hashchange', seen);

    expect(closeView).toHaveBeenCalledTimes(1);
    expect(steps).toHaveBeenCalledTimes(1);
    expect(screens).toEqual(['#/three']);
  });
});

/** A Navigation API whose current entry is the last of `keys`. */
function stubNavigation(
  keys: string[],
  traverseTo: (key: string) => unknown,
): void {
  Object.defineProperty(window, 'navigation', {
    configurable: true,
    value: {
      currentEntry: { index: keys.length - 1, key: keys.at(-1) },
      entries: () => keys.map((key, index) => ({ key, index })),
      traverseTo,
    },
  });
}

/** A Navigation API that follows jsdom's own history from the current entry on. */
function trackNavigation(): void {
  const push = history.pushState.bind(history);
  const replace = history.replaceState.bind(history);
  const entries: { key: string; url: string }[] = [];
  const at = (): number =>
    entries.findIndex(
      ({ key }) =>
        key === (history.state as { entryKey?: string } | null)?.entryKey,
    );
  let made = 0;
  const own = (state: unknown, entryKey: string) => ({
    ...(state as Record<string, unknown> | null),
    entryKey,
  });
  replace(own(null, 'entry-0'), '');
  entries.push({ key: 'entry-0', url: location.href });
  vi.spyOn(history, 'pushState').mockImplementation((state, unused, url) => {
    const key = `entry-${++made}`;
    entries.splice(at() + 1);
    push(own(state, key), unused, url);
    entries.push({ key, url: location.href });
  });
  vi.spyOn(history, 'replaceState').mockImplementation((state, unused, url) => {
    const { key } = entries[at()]!;
    replace(own(state, key), unused, url);
    entries[at()] = { key, url: location.href };
  });
  Object.defineProperty(window, 'navigation', {
    configurable: true,
    value: {
      get currentEntry() {
        return { ...entries[at()], index: at() };
      },
      entries: () => entries,
      traverseTo: (key: string) => {
        history.go(entries.findIndex((entry) => entry.key === key) - at());
        return {};
      },
    },
  });
}

/** A later sibling whose effect stands in for the shell's hash write. */
function HashWrite({ onWrite }: { onWrite: () => void }): null {
  useEffect(() => {
    onWrite();
  }, [onWrite]);
  return null;
}
