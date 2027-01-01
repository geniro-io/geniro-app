import * as React from 'react';

import { focusRaisesKeyboard } from '../hardware-keyboard';
import { useLatestCallback } from '../use-latest-callback';
import { tabStops } from './focus-trap';
import { swallowHeldKey } from './held-key';

interface OpenOverlay {
  holds: (element: Element) => boolean;
  target: HTMLElement | null;
}

/**
 * The app's content region (the shell's `main`), where focus goes once an
 * overlay closes with nothing to give it back to.
 */
export const FOCUS_HOME_SELECTOR = '[data-focus-home]';

/**
 * Whether focus rests on nothing the user picked: no element, the body, or
 * the app's content region an overlay handed it to.
 */
export function focusOnNothing(target: EventTarget | null): boolean {
  return (
    target === null ||
    target === document.body ||
    (target instanceof Element && target.matches(FOCUS_HOME_SELECTOR))
  );
}

/** Whether the browser itself took focus from `target`: it left the page, or was disabled under the keyboard. */
export function focusTakenFrom(target: Element): boolean {
  return !target.isConnected || target.matches(':disabled');
}

/**
 * Moves focus to the app's content region, when focus is on nothing else. The
 * region takes focus only for this: it stops being focusable once focus leaves
 * it or a pointer is pressed, so a press on an empty part of the page still
 * leaves focus on nothing.
 */
export function focusHomeIfLost(): void {
  const home = document.querySelector<HTMLElement>(FOCUS_HOME_SELECTOR);
  if (home === null || !focusOnNothing(document.activeElement)) {
    return;
  }
  const release = (): void => {
    home.removeAttribute('tabindex');
    home.removeEventListener('blur', release);
    document.removeEventListener('pointerdown', release, true);
  };
  home.tabIndex = -1;
  home.addEventListener('blur', release);
  document.addEventListener('pointerdown', release, true);
  home.focus({ preventScroll: true });
}

interface RetryWait {
  what: string;
  /** The dialog card focus was handed to while the read ran again. */
  handedTo: HTMLElement | null;
  end: () => void;
}

/** A Retry that never hears back stops being waited for after the longest read's own wait. */
const RETRY_WAIT_MS = 30_000;

let retryWait: RetryWait | null = null;

/**
 * Remembers that the keyboard user pressed Retry on a failed read of `what`:
 * the read draws its loader while it runs again, which takes the button (and
 * focus with it) off the page, and if it fails again its new Retry should
 * have focus back. Any later key press or pointer press, or time, ends the
 * wait, so a user who has moved on is never pulled back.
 */
export function waitOnRetryFocus(what: string): void {
  retryWait?.end();
  const end = (): void => {
    clearTimeout(timer);
    document.removeEventListener('keydown', moveOn, true);
    document.removeEventListener('pointerdown', moveOn, true);
    if (retryWait === wait) {
      retryWait = null;
    }
  };
  const moveOn = (event: Event): void => {
    if (!(event instanceof KeyboardEvent && event.repeat)) {
      end();
    }
  };
  const timer = setTimeout(end, RETRY_WAIT_MS);
  const wait: RetryWait = { what, handedTo: null, end };
  retryWait = wait;
  document.addEventListener('keydown', moveOn, true);
  document.addEventListener('pointerdown', moveOn, true);
}

/**
 * A Retry for `what` has just appeared: when the user pressed the one it
 * replaces and focus has stayed on nothing since, it takes focus.
 */
export function resumeRetryFocus(
  what: string,
  button: HTMLElement | null,
): void {
  const wait = retryWait;
  if (wait === null || wait.what !== what || button === null) {
    return;
  }
  const active = document.activeElement;
  if (focusOnNothing(active) || active === wait.handedTo) {
    button.focus({ preventScroll: true });
  }
  wait.end();
}

let endHold: (() => void) | null = null;

/**
 * For a press in a dialog whose result takes its own control off the page, at
 * once or when a read lands: until the user presses again, focus that falls to
 * nothing goes back into the dialog, so Tab never reaches what is behind it. It
 * takes the control of the same row or bar while that stands, else the nearest
 * one left, what followed the pressed one before what preceded it.
 */
export function holdFocusNear(from: HTMLElement | null): void {
  const dialog = from?.closest<HTMLElement>('[role="dialog"]') ?? null;
  if (from === null || dialog === null) {
    return;
  }
  endHold?.();
  const stops = tabStops(dialog);
  const at = stops.indexOf(from);
  const nearby = [...stops.slice(at + 1), ...stops.slice(0, at).reverse()];
  const around: HTMLElement[] = [];
  for (let at = from; at !== dialog; at = at.parentElement!) {
    around.push(at);
  }
  const settle = (): void => {
    if (!dialog.isConnected) {
      end();
      return;
    }
    if (!focusOnNothing(document.activeElement)) {
      return;
    }
    const near = around.find((element) => element.isConnected);
    const beside = near?.closest('li, header') ? tabStops(near)[0] : undefined;
    const there = beside ?? nearby.find((element) => element.isConnected);
    const target =
      there === undefined || focusRaisesKeyboard(there)
        ? dialogCardOf(dialog)
        : there;
    target?.focus({ preventScroll: true });
  };
  const moveOn = (event: Event): void => {
    if (!(event instanceof KeyboardEvent && event.repeat)) {
      end();
    }
  };
  const watch = new MutationObserver(settle);
  const end = (): void => {
    watch.disconnect();
    clearTimeout(timer);
    document.removeEventListener('focusin', settle);
    document.removeEventListener('keydown', moveOn, true);
    document.removeEventListener('pointerdown', moveOn, true);
    if (endHold === end) {
      endHold = null;
    }
  };
  const timer = setTimeout(end, RETRY_WAIT_MS);
  endHold = end;
  watch.observe(dialog, { childList: true, subtree: true });
  document.addEventListener('focusin', settle);
  document.addEventListener('keydown', moveOn, true);
  document.addEventListener('pointerdown', moveOn, true);
}

/**
 * Hands focus on when the element that holds it leaves the page with its
 * owner: a Retry pressed, and its pane then drawing the data. The browser drops
 * focus to the body, so the keyboard would restart from the top of the window.
 * Focus goes to the card of the dialog or sheet the element stood in, else to
 * the app's content region, and only while it is still on nothing.
 */
export function useFocusHandOff(
  root: React.RefObject<HTMLElement | null>,
): void {
  React.useLayoutEffect(() => {
    const node = root.current;
    return () => {
      if (node === null || !node.contains(document.activeElement)) {
        return;
      }
      const scope = node.closest<HTMLElement>('[role="dialog"]');
      queueMicrotask(() => {
        if (!focusOnNothing(document.activeElement)) {
          return;
        }
        const card = dialogCardOf(scope);
        if (card === null) {
          focusHomeIfLost();
        } else {
          card.focus({ preventScroll: true });
          if (retryWait !== null) {
            retryWait.handedTo = card;
          }
        }
      });
    };
  }, [root]);
}

/**
 * For a field edited in place, which holds the keyboard and then leaves the
 * page by its own key or button: call the returned function as it closes, and
 * once `open` ends the keyboard goes to `to()` if it fell to nothing. Leaving
 * the field some other way (a blur) calls nothing, so focus is not pulled back;
 * `false` takes a call back, for a close that was then refused.
 */
export function useFocusBack(
  open: boolean,
  to: () => HTMLElement | null | undefined,
): (back?: boolean) => void {
  const wanted = React.useRef(false);
  const toRef = React.useRef(to);
  toRef.current = to;
  React.useLayoutEffect(() => {
    if (!open) {
      return;
    }
    wanted.current = false;
    return () => {
      if (!wanted.current) {
        return;
      }
      // After the commit, so what replaces the field is in the page.
      queueMicrotask(() => {
        const target = focusOnNothing(document.activeElement)
          ? toRef.current()
          : null;
        if (target) {
          swallowHeldKey();
          target.focus({ preventScroll: true });
        }
      });
    };
  }, [open]);
  return useLatestCallback((back: boolean = true) => {
    wanted.current = back;
  }, []);
}

/** The card of the dialog or sheet `element` stands in, which takes the keyboard when nothing in it can. */
export function dialogCardOf(element: Element | null): HTMLElement | null {
  const scope = element?.closest<HTMLElement>('[role="dialog"]');
  if (scope?.isConnected !== true) {
    return null;
  }
  return scope.matches('[tabindex]')
    ? scope
    : scope.querySelector<HTMLElement>('[tabindex="-1"]');
}

/** The overlays open now that named what they hold, each with where focus goes back to. */
const openOverlays = new Set<OpenOverlay>();

/**
 * Where focus goes back to once the open overlay holding `element` has gone,
 * or null when none holds it: a dialog opened from a sheet's row gives focus
 * there on close, since the row has gone with its sheet.
 */
export function returnTargetOf(element: Element | null): HTMLElement | null {
  if (element === null) {
    return null;
  }
  for (const overlay of openOverlays) {
    if (overlay.holds(element)) {
      return overlay.target;
    }
  }
  return null;
}

/**
 * Gives focus back to what held it when an overlay opened, once closing the
 * overlay dropped it to the page; an opener gone with its own overlay hands
 * over to where that one gives focus back. A layout cleanup, so a dialog opened
 * by the pick records the opener and an `autoFocus` field still wins.
 * `holder` is the overlay's own element, for {@link returnTargetOf}.
 */
export function useReturnFocus(
  open: boolean,
  fallback?: () => HTMLElement | null | undefined,
  holder?: () => Element | null | undefined,
): void {
  const fallbackRef = React.useRef(fallback);
  fallbackRef.current = fallback;
  const holderRef = React.useRef(holder);
  holderRef.current = holder;
  React.useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const prior = document.activeElement;
    const target =
      prior instanceof HTMLElement && !focusOnNothing(prior)
        ? prior
        : (fallbackRef.current?.() ?? null);
    const openerGone = returnTargetOf(target);
    const overlay: OpenOverlay = {
      holds: (element) => holderRef.current?.()?.contains(element) ?? false,
      target,
    };
    openOverlays.add(overlay);
    return () => {
      openOverlays.delete(overlay);
      const active = document.activeElement;
      const heldFocus =
        (holderRef.current?.()?.contains(active) ?? false) || active === target;
      const back = target?.isConnected ? target : openerGone;
      if (back?.isConnected && (focusOnNothing(active) || heldFocus)) {
        back.focus({ preventScroll: true });
      }
      if (heldFocus) {
        queueMicrotask(focusHomeIfLost);
      }
    };
  }, [open]);
}
