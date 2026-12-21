// @vitest-environment jsdom
import { act, StrictMode, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { afterPopstate } from '../__tests__/after-popstate';
import {
  forgetSheetSteps,
  FRAME_STEP_MS,
  HELD_BACKS,
  HISTORY_CAP,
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
    let teamBack: () => void = () => undefined;
    function Stack({
      active,
      member,
    }: {
      active: boolean;
      member: boolean;
    }): null {
      teamBack = usePhoneBackEntry('team', active, closeTeam, {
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

    it('takes the team’s own Back past the entry left on top, in one pop', async () => {
      await afterPopstate(() => teamBack(), '‹ Back');

      expect(closeTeam).toHaveBeenCalledTimes(1);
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

  it('closes on a second press when the first pop went to an entry a frame added', async () => {
    vi.spyOn(history, 'back').mockImplementation(() => undefined);
    const onBack = vi.fn();
    await draw(true, onBack);

    act(() => back());
    expect(onBack).not.toHaveBeenCalled();
    act(() => back());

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

  it('still closes on the next press when the browser refuses the traversal', async () => {
    const refused = (): Promise<never> =>
      Promise.reject(new DOMException('refused', 'AbortError'));
    const traverseTo = vi.fn(() => ({
      committed: refused(),
      finished: refused(),
    }));
    const onBack = vi.fn();
    await draw(true, onBack);
    stubNavigation(['under', 'page'], traverseTo);
    act(() => back());
    await act(async () => {
      await Promise.resolve();
    });
    act(() => back());

    expect(traverseTo).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('runs onBack directly when no entry is held', async () => {
    const historyBack = vi.spyOn(history, 'back');
    const onBack = vi.fn();
    await draw(false, onBack);

    act(() => back());

    expect(historyBack).not.toHaveBeenCalled();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('ADOPTS its own entry when the page reopens on it, so back still works and nothing piles up', async () => {
    // Closed some other way (a tab switch, a rotation), then opened again
    // while still standing on the entry it pushed.
    const push = vi.spyOn(history, 'pushState');
    const onBack = vi.fn();
    await draw(true, onBack);
    await draw(false, onBack);
    await draw(true, onBack);

    expect(push).toHaveBeenCalledTimes(1);
    await systemBack();
    expect(onBack).toHaveBeenCalledTimes(1);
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

  it('never adopts an entry another kind of page pushed', async () => {
    // The composer's entry is current when a jump opens a Settings section.
    const push = vi.spyOn(history, 'pushState');
    await draw(true, vi.fn(), { owner: 'chats' });
    await draw(false, vi.fn(), { owner: 'chats' });
    const onBack = vi.fn();
    await draw(true, onBack, { owner: 'settings' });

    expect(push).toHaveBeenCalledTimes(2);
    await systemBack();
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

/** Runs `go` and waits for the popstate it leads to, outside the act that runs it. */
async function thenPopstate(go: () => Promise<void>): Promise<void> {
  const popped = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no popstate')), 2000);
    window.addEventListener(
      'popstate',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
  await go();
  await act(async () => {
    await popped;
  });
}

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

  /** Ends the hold and waits for its step back over the spares left. */
  const release = (onBack: () => void): Promise<void> =>
    thenPopstate(() => drawHeld(false, onBack));

  const flushTimers = (): Promise<void> =>
    act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    });

  const state = (): Record<string, unknown> =>
    (history.state as Record<string, unknown> | null) ?? {};

  it('takes as many platform Backs as it pushed spares while held, closing nothing', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    const page = state().geniroPhonePage;
    await drawHeld(true, onBack);

    for (let taken = 0; taken < HELD_BACKS; taken++) {
      await systemBack();
    }

    expect(onBack).not.toHaveBeenCalled();
    expect(state().geniroPhonePage).toBe(page);
  });

  it('pushes the spares as the hold starts, never after a Back, which a browser’s own Back would skip', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    await drawHeld(true, onBack);
    const push = vi.spyOn(history, 'pushState');

    await systemBack();
    await flushTimers();

    expect(push).not.toHaveBeenCalled();
  });

  it('closes the page on the Back past the last spare, as without a hold', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    await drawHeld(true, onBack);

    for (let taken = 0; taken <= HELD_BACKS; taken++) {
      await systemBack();
    }

    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('steps back over the spares left once the hold ends, so the next Back closes the page', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    const page = state().geniroPhonePage;
    await drawHeld(true, onBack);
    await systemBack();

    await release(onBack);
    await flushTimers();

    expect(state()).not.toHaveProperty('geniroPhoneHeld');
    expect(state()).not.toHaveProperty('geniroPhoneHeldUnder');
    expect(state().geniroPhonePage).toBe(page);
    await systemBack();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('clears the wait for the step back once it has landed, so no timer outlives the page', async () => {
    const onBack = vi.fn();
    const set = vi.spyOn(globalThis, 'setTimeout');
    const clear = vi.spyOn(globalThis, 'clearTimeout');
    await drawHeld(false, onBack);
    await drawHeld(true, onBack);
    await systemBack();

    await release(onBack);
    await flushTimers();

    const waits = set.mock.calls
      .map((call, index) => ({
        delay: call[1],
        id: set.mock.results[index]?.value,
      }))
      .filter((entry) => entry.delay === 1000);
    expect(waits).toHaveLength(1);
    expect(clear).toHaveBeenCalledWith(waits[0]!.id);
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

  it('leaves the spares where they are once the address changed during the hold', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    await drawHeld(true, onBack);
    history.replaceState(history.state, '', '#/projects');
    const go = vi.spyOn(history, 'go');

    await drawHeld(false, onBack);

    expect(go).not.toHaveBeenCalled();
  });

  it('keeps a page stacked over another through a held Back, and each later Back closes one page', async () => {
    const closeTeam = vi.fn();
    const closeMember = vi.fn();
    function Stack({ member, hold }: { member: boolean; hold: boolean }): null {
      usePhoneBackEntry('member', member, closeMember);
      usePhoneBackEntry('team', true, closeTeam, { stackedOwners: ['member'] });
      usePhoneBackHold(hold);
      return null;
    }
    const drawStack = async (member: boolean, hold: boolean): Promise<void> => {
      await act(async () => {
        root.render(<Stack member={member} hold={hold} />);
      });
    };
    await drawStack(false, false);
    await drawStack(true, false);
    await drawStack(true, true);

    await systemBack();
    await thenPopstate(() => drawStack(true, false));
    await flushTimers();
    await systemBack();
    await systemBack();

    expect(closeMember).toHaveBeenCalledTimes(1);
    expect(closeTeam).toHaveBeenCalledTimes(1);
  });

  it('gives a page opened over a spare none of the hold’s marks, so its own Back closes only it', async () => {
    const closeTeam = vi.fn();
    const closeMember = vi.fn();
    function Stack({ member, hold }: { member: boolean; hold: boolean }): null {
      usePhoneBackEntry('team', true, closeTeam, { stackedOwners: ['member'] });
      usePhoneBackEntry('member', member, closeMember);
      usePhoneBackHold(hold);
      return null;
    }
    const drawStack = async (member: boolean, hold: boolean): Promise<void> => {
      await act(async () => {
        root.render(<Stack member={member} hold={hold} />);
      });
    };
    await drawStack(false, false);
    await drawStack(false, true);

    await drawStack(true, true);

    expect(state()).not.toHaveProperty('geniroPhoneHeld');
    expect(state()).not.toHaveProperty('geniroPhoneHeldUnder');
    await systemBack();
    expect(closeMember).toHaveBeenCalledTimes(1);
    expect(closeTeam).not.toHaveBeenCalled();
  });

  it('lets the page’s own back close it while held, past every spare in one go', async () => {
    const onBack = vi.fn();
    await drawHeld(false, onBack);
    await drawHeld(true, onBack);

    await afterPopstate(() => back(), 'the page’s own back');

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(state()).not.toHaveProperty('geniroPhoneHeld');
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
  /** The platform back, and the step further it may lead to. */
  const backAndSettle = async (): Promise<void> => {
    await systemBack();
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 20);
      });
    });
  };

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

  it('leaves its entry under a viewer the pick opened later, so Back closes the viewer alone, and the next Back the page', async () => {
    const onPage = vi.fn();
    const onOther = vi.fn();
    await drawSheet({ sheet: false, onPage, onSheet: vi.fn() });
    await drawSheet({ sheet: true, onPage, onSheet: vi.fn() });
    await drawSheet({ sheet: false, onPage, onSheet: vi.fn() });
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 50);
      });
    });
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

  it('leaves its entry under a viewer the pick opened at once, so Back closes the viewer alone, and the next Back the page', async () => {
    const onPage = vi.fn();
    const onOther = vi.fn();
    await drawSheet({ sheet: false, onPage, onSheet: vi.fn() });
    await drawSheet({ sheet: true, onPage, onSheet: vi.fn() });
    await drawSheet({
      sheet: false,
      other: true,
      onPage,
      onOther,
      onSheet: vi.fn(),
    });
    await backAndSettle();
    expect(onOther).toHaveBeenCalledTimes(1);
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

  it('lets a dialog held right after the pick take its Backs, and the Back after the hold closes the page', async () => {
    const onPage = vi.fn();
    await drawSheet({ sheet: false, onPage, onSheet: vi.fn() });
    await drawSheet({ sheet: true, onPage, onSheet: vi.fn() });
    await drawSheet({ sheet: false, onPage, onSheet: vi.fn() });
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 20);
      });
    });

    await drawSheet({ sheet: false, hold: true, onPage, onSheet: vi.fn() });
    await backAndSettle();
    await backAndSettle();
    expect(onPage).not.toHaveBeenCalled();
    expect(
      (history.state as Record<string, unknown> | null)?.geniroPhoneHeld,
    ).toBeDefined();

    await thenPopstate(() =>
      drawSheet({ sheet: false, hold: false, onPage, onSheet: vi.fn() }),
    );
    await backAndSettle();
    expect(onPage).toHaveBeenCalledTimes(1);
  });

  it('lets the Back land where it lands when the sheet closed with an address change, as a tab press does', async () => {
    const onPage = vi.fn();
    const onSheet = vi.fn();
    await drawSheet({ sheet: false, onPage, onSheet });
    await drawSheet({ sheet: true, onPage, onSheet });

    await act(async () => {
      root.render(<Sheet sheet={false} onPage={onPage} onSheet={onSheet} />);
      history.replaceState(history.state, '', '#/tasks');
    });
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 20);
      });
    });
    await backAndSettle();

    expect(onPage).not.toHaveBeenCalled();
    expect(onSheet).not.toHaveBeenCalled();
  });

  it('takes no step past a picked sheet’s entry once a tab press has made it the next view’s', async () => {
    const onPage = vi.fn();
    await drawSheet({ sheet: false, onPage, onSheet: vi.fn() });
    await drawSheet({ sheet: true, onPage, onSheet: vi.fn() });
    await drawSheet({ sheet: false, onPage, onSheet: vi.fn() });
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 20);
      });
    });

    forgetSheetSteps();
    history.replaceState(history.state, '', '#/tasks');
    await backAndSettle();

    expect(onPage).not.toHaveBeenCalled();
  });

  it('takes no step past a picked sheet’s entry the shell rewrote to another view’s address, as the browser lists it', async () => {
    const onPage = vi.fn();
    await drawSheet({ sheet: false, onPage, onSheet: vi.fn() });
    await drawSheet({ sheet: true, onPage, onSheet: vi.fn() });
    await drawSheet({ sheet: false, onPage, onSheet: vi.fn() });
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 20);
      });
    });
    const rewritten = new URL('#/tasks', location.href).href;
    history.replaceState(history.state, '', '#/tasks');
    Object.defineProperty(window, 'navigation', {
      configurable: true,
      value: {
        currentEntry: { index: 1 },
        entries: () => [{ url: '' }, { url: '' }, { url: rewritten }],
        traverseTo: () => {
          history.back();
          return { committed: Promise.resolve(), finished: Promise.resolve() };
        },
      },
    });

    await backAndSettle();

    expect(onPage).not.toHaveBeenCalled();
  });

  it('leaves an entry its next sheet adopted to that sheet, so Back closes the sheet alone', async () => {
    const onPage = vi.fn();
    const onSheet = vi.fn();
    await drawSheet({ sheet: false, onPage, onSheet });
    await drawSheet({ sheet: true, onPage, onSheet });
    await drawSheet({ sheet: false, onPage, onSheet });
    await drawSheet({ sheet: true, onPage, onSheet });

    await backAndSettle();

    expect(onSheet).toHaveBeenCalledTimes(1);
    expect(onPage).not.toHaveBeenCalled();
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
  const settle = async (ms = 20): Promise<void> => {
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
      });
    });
  };
  const stateOf = (): Record<string, unknown> =>
    (history.state as Record<string, unknown> | null) ?? {};
  const backAndSettle = async (): Promise<void> => {
    await systemBack();
    await settle(50);
  };
  /** A tab press to another view: the shell writes that view's address once the page has closed. */
  const pressTab = async (props: React.ComponentProps<typeof Thread>) => {
    pushViewOverPage();
    await act(async () => {
      root.render(<Thread {...props} page={false} />);
      history.replaceState(history.state, '', '#/tasks');
    });
    await settle();
  };
  /** A link followed, or an address typed: the browser adds the entry. */
  const followLink = async (props: React.ComponentProps<typeof Thread>) => {
    await act(async () => {
      history.pushState(null, '', '#/tasks');
      root.render(<Thread {...props} page={false} />);
    });
    await settle();
  };
  const returnTo = async (
    props: React.ComponentProps<typeof Thread>,
  ): Promise<number> => {
    const push = vi.spyOn(history, 'pushState');
    await systemBack();
    history.replaceState(history.state, '', '#/chats/run-1');
    await drawThread(props);
    await settle();
    const pushed = push.mock.calls.length;
    push.mockRestore();
    return pushed;
  };
  const pick = async (onPage: () => void): Promise<void> => {
    history.replaceState({ start: true }, '');
    await drawThread({ page: true, onPage });
    await drawThread({ page: true, sheet: true, onPage });
    await drawThread({ page: true, sheet: false, onPage });
    await settle();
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

  it('adopts its own entry under the one a tab press gave the next view, when a press brings it back, so one Back closes it', async () => {
    const onPage = vi.fn();
    history.replaceState({ start: true }, '');
    await drawThread({ page: true, onPage });
    await pressTab({ page: true, onPage });
    const push = vi.spyOn(history, 'pushState');

    await drawThread({ page: true, onPage });
    await settle();
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();

    await backAndSettle();
    expect(onPage).toHaveBeenCalledTimes(1);
    expect(stateOf().start).toBe(true);
  });

  it('pushes nothing after a Back from a link followed after a pick, and the next Back closes the page', async () => {
    const onPage = vi.fn();
    await pick(onPage);
    await followLink({ page: true, onPage });

    expect(await returnTo({ page: true, onPage })).toBe(0);
    const steps = vi.spyOn(history, 'back');
    await backAndSettle();
    expect(steps).toHaveBeenCalledTimes(2);
    expect(onPage).toHaveBeenCalledTimes(1);
    expect(stateOf().start).toBe(true);
    expect(stateOf().geniroPhonePage).toBeUndefined();
  });

  it('pushes nothing after a Back from a tab pressed after a pick, and the next Back closes the page', async () => {
    const onPage = vi.fn();
    await pick(onPage);
    await pressTab({ page: true, onPage });

    expect(await returnTo({ page: true, onPage })).toBe(0);
    await backAndSettle();
    expect(onPage).toHaveBeenCalledTimes(1);
    expect(stateOf().start).toBe(true);
  });

  it('steps down past a sheet and the viewer its pick opened, both left above, so one Back closes the page', async () => {
    const onPage = vi.fn();
    await pick(onPage);
    await drawThread({ page: true, viewer: true, onPage });
    await pressTab({ page: true, viewer: false, onPage });

    expect(await returnTo({ page: true, onPage })).toBe(0);
    await backAndSettle();
    expect(onPage).toHaveBeenCalledTimes(1);
    expect(stateOf().start).toBe(true);
  });

  it('gives a tab press no entry where only a sheet holds one, which the press closes', async () => {
    await drawThread({ page: false, sheet: true, onPage: vi.fn() });
    const push = vi.spyOn(history, 'pushState');

    pushViewOverPage();

    expect(push).not.toHaveBeenCalled();
  });

  it('gives a tab press no entry while a hold’s spares are in the history', async () => {
    await drawThread({ page: true, onPage: vi.fn() });
    await drawThread({ page: true, hold: true, onPage: vi.fn() });
    const push = vi.spyOn(history, 'pushState');

    pushViewOverPage();

    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
    await thenPopstate(() => drawThread({ page: true, onPage: vi.fn() }));
    await settle();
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

  it('steps down to the bottom with a Navigation API that kept no entry under the view, then writes the thread back', async () => {
    await openViewOverThread();
    const traverseTo = vi.fn();
    stubNavigation(['view'], traverseTo);
    vi.spyOn(history, 'length', 'get').mockReturnValue(HISTORY_CAP);
    const steps = vi.spyOn(history, 'back').mockImplementation(() => {});

    await closeAndSettle();

    expect(traverseTo).not.toHaveBeenCalled();
    expect(closeView).toHaveBeenCalledTimes(1);
    expect(steps).toHaveBeenCalledTimes(HISTORY_CAP + 1);
    expect(String(pageOf())).toMatch(/^thread:/);
    steps.mockRestore();
    await systemBack();
    expect(closeThread).toHaveBeenCalledTimes(1);
  });

  it('writes back the entry under the thread when a Navigation API landed on the thread with none left under it', async () => {
    await openViewOverThread();
    let index = 1;
    Object.defineProperty(window, 'navigation', {
      configurable: true,
      value: {
        get currentEntry() {
          return { index, key: index === 0 ? 'thread' : 'view' };
        },
        entries: () => [
          { key: 'thread', index: 0 },
          { key: 'view', index: 1 },
        ],
        traverseTo: () => {
          index = 0;
          history.back();
          return {};
        },
      },
    });
    vi.spyOn(history, 'length', 'get').mockReturnValue(HISTORY_CAP);
    const push = vi.spyOn(history, 'pushState');

    await afterPopstate(() => closeOver(), 'the traversal');
    await act(async () => {
      root.render(<ThreadWithView view={false} />);
    });

    expect(closeView).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
    expect(String(pageOf())).toMatch(/^thread:/);
  });

  it('writes nothing back under the cap, where every entry under the view is still kept', async () => {
    await openViewOverThread();
    const push = vi.spyOn(history, 'pushState');

    act(() => closeOver());
    await vi.waitFor(() => expect(closeView).toHaveBeenCalledTimes(1), {
      timeout: FRAME_STEP_MS * 8,
    });

    expect(push).not.toHaveBeenCalled();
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

/** A later sibling whose effect stands in for the shell's hash write. */
function HashWrite({ onWrite }: { onWrite: () => void }): null {
  useEffect(() => {
    onWrite();
  }, [onWrite]);
  return null;
}
