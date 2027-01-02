import { useEffect, useRef } from 'react';

import { randomId } from '../random-id';
import { useLatestCallback } from './use-latest-callback';

/** Marks, in `history.state`, the page's own entry (`PAGE`) and the one under it (`UNDER`). */
const PAGE = 'geniroPhonePage';
const UNDER = 'geniroPhoneUnder';
/** The page tokens of the entries a stack of pages pushed, bottom first. */
const STACK = 'geniroPhoneStack';
const UNDER_ADDRESSES = 'geniroPhoneUnderAddresses';
/** How many spare entries of held dialogs lie between an entry and the page's own. */
const SPARES_UNDER = 'geniroPhoneSparesUnder';

/** The kinds a tab press closes as overlays rather than as pages. */
export const BOTTOM_SHEET_BACK_OWNER = 'bottom-sheet';
export const FULL_SCREEN_BACK_OWNER = 'full-screen-dialog';
const OVERLAY_OWNERS = [BOTTOM_SHEET_BACK_OWNER, FULL_SCREEN_BACK_OWNER];

function isLayer(token: string): boolean {
  return OVERLAY_OWNERS.some((kind) => token.startsWith(`${kind}:`));
}

/** The kind of the entry a tab press gives the next view: no page ever holds it. */
const VIEW_OWNER = 'tab-view';

function stackOf(state: EntryState): string[] {
  const stack = state?.[STACK];
  if (Array.isArray(stack)) {
    return stack.filter((token): token is string => typeof token === 'string');
  }
  const page = state?.[PAGE];
  return typeof page === 'string' ? [page] : [];
}

function marksOf(state: EntryState): string[] {
  return [state?.[UNDER], state?.[PAGE]].filter(
    (token): token is string => typeof token === 'string',
  );
}

let arrivedAt: string | null = null;
let landedOnLayer: string | null = null;
let arrivalsHeard = false;

/**
 * A Back the browser animated has already slid the page under it into sight,
 * so what the app starts to animate for that Back is drawn at its end at once.
 */
function drawSettled(): void {
  const since = Number(document.timeline.currentTime);
  requestAnimationFrame(() => {
    for (const animation of document.getAnimations()) {
      if (
        Number(animation.startTime ?? since) >= since &&
        animation.effect?.getComputedTiming().endTime !== Infinity
      ) {
        animation.finish();
      }
    }
  });
}

function hearArrivals(): void {
  if (arrivalsHeard) {
    return;
  }
  arrivalsHeard = true;
  const arrive = (event?: PopStateEvent): void => {
    if (event?.hasUAVisualTransition) {
      drawSettled();
    }
    passSpares();
    arrivedAt = location.hash;
    landedOnLayer =
      marksOf(entryState()).find(
        (token) => isLayer(token) && held.has(token),
      ) ?? null;
  };
  const press = (): void => {
    arrivedAt = null;
  };
  arrive();
  window.addEventListener('popstate', arrive, true);
  window.addEventListener('pointerdown', press, true);
  window.addEventListener('keydown', press, true);
}

function sparesUnder(state: EntryState): number {
  const spares = state?.[SPARES_UNDER];
  return typeof spares === 'number' ? spares : 0;
}

/** {@link sparesUnder} of the entry the app last landed on or pushed. */
let sparesStoodOver = 0;
/** The pop being heard landed on a spare left behind, and the step past it has been asked for. */
let passingSpares = false;

/**
 * An answer that moves the app leaves its hold's spares behind, copies of the
 * page's entry. A Back from one onto the next would change nothing, so it goes
 * on to the entry under the page; from another address it goes to the page's own.
 */
function passSpares(): void {
  const spares = sparesUnder(entryState());
  passingSpares =
    holding === null &&
    settling === null &&
    spares > 0 &&
    spares < sparesStoodOver;
  sparesStoodOver = spares;
  if (passingSpares) {
    const popped = poppedHref();
    const moved = typeof popped === 'string' && popped !== location.href;
    goBack(moved ? spares : spares + 1);
  }
}

function underAddressesOf(state: EntryState): unknown[] {
  const addresses = state?.[UNDER_ADDRESSES];
  return Array.isArray(addresses) ? (addresses as unknown[]) : [];
}

function stateAbove(current: EntryState, token: string): EntryState {
  const addresses = underAddressesOf(current);
  const stack = stackOf(current);
  const own: Record<string, unknown> = { ...current };
  // The copied entry may have been under a page since closed; this one is not.
  Reflect.deleteProperty(own, UNDER);
  Reflect.deleteProperty(own, SPARES_UNDER);
  return {
    ...own,
    [PAGE]: token,
    [STACK]: [...stack, token],
    [UNDER_ADDRESSES]: [
      ...stack.map((_, i) => addresses[i] ?? null),
      location.hash,
    ],
  };
}

type EntryState = Record<string, unknown> | null;

/** Whether `token` names a page of one of the `stacked` kinds (space-separated). */
function isStacked(stacked: string, token: string): boolean {
  return stacked
    .split(' ')
    .some((kind) => kind !== '' && token.startsWith(`${kind}:`));
}

/** How long a close waits for its traversal to land before it closes the page without it. */
export const LANDING_MS = 300;

/** The Navigation API that took a traversal and never made it. */
let ignored: Navigation | undefined;

/** The Navigation API, until no pop comes of a traversal: every step after that goes by `history`. */
function navigationApi(): Navigation | undefined {
  const { navigation } = window as { navigation?: Navigation };
  return navigation === ignored ? undefined : navigation;
}

const RESTORED_ON_KEY = 'geniro.phoneRestoredOn';

/**
 * The entry iOS restored this tab on, kept over a reload, which leaves it as it
 * is. `traverseTo` there moves the browser and tells the page nothing, so the
 * two then stand on different entries and the next Back leaves for another
 * screen; `history.go` to it is heard.
 */
function readRestoredOn(): string | undefined {
  const [load] = (performance.getEntriesByType?.('navigation') ??
    []) as PerformanceNavigationTiming[];
  const loadedOn =
    load?.type === 'back_forward'
      ? navigationApi()?.currentEntry?.key
      : undefined;
  try {
    if (loadedOn !== undefined) {
      sessionStorage.setItem(RESTORED_ON_KEY, loadedOn);
    }
    return sessionStorage.getItem(RESTORED_ON_KEY) ?? undefined;
  } catch {
    return loadedOn;
  }
}

const restoredOn = readRestoredOn();

/** The entry `depth` back, where the browser lists this document's entries and jumps to it. */
function entryBack(depth: number): NavigationHistoryEntry | undefined {
  const navigation = navigationApi();
  const index = navigation?.currentEntry?.index ?? -1;
  const target =
    index >= depth ? navigation?.entries()[index - depth] : undefined;
  return target?.key === restoredOn ? undefined : target;
}

/** The page tokens whose entries an open page holds right now. */
const held = new Set<string>();

/**
 * What each page that pushed its entry wrote, in push order: the state of the
 * entry under it and of its own. A history at {@link HISTORY_CAP} drops its
 * oldest entries, these among them; a close over a frame writes them back.
 */
const written: { token: string; under: EntryState; page: EntryState }[] = [];

function leftoverOf(
  current: EntryState,
  owner: string,
  stacked: string,
  own: string | null,
): string | undefined {
  const addresses = underAddressesOf(current);
  const stack = stackOf(current);
  for (let i = stack.length - 1; i >= 0; i--) {
    const token = stack[i]!;
    const address = addresses[i];
    const elsewhere =
      typeof address === 'string' &&
      address !== location.hash &&
      address !== arrivedAt;
    if (token.startsWith(`${owner}:`)) {
      const taken = held.has(token) && token !== own;
      return taken || (elsewhere && OVERLAY_OWNERS.includes(owner))
        ? undefined
        : token;
    }
    if (elsewhere || (held.has(token) && !isStacked(stacked, token))) {
      return undefined;
    }
  }
  return undefined;
}

/** Takes focus off a field, so one that saves on blur saves before its page closes, as under any press that leaves it. */
function leaveFocusedField(): void {
  const field = document.activeElement;
  if (
    field instanceof HTMLInputElement ||
    field instanceof HTMLTextAreaElement
  ) {
    field.blur();
  }
}

function forget(token: string): void {
  const index = written.findIndex((entry) => entry.token === token);
  if (index >= 0) {
    written.splice(index, 1);
  }
}

/**
 * Writes back the entries of the pages still open under `token`'s, onto the
 * entry the close landed on: one Back then reaches each page under it again,
 * down to the one under them all, however many entries the browser dropped.
 */
function rewriteUnder(token: string): void {
  const below = written.filter(
    (entry) => entry.token !== token && held.has(entry.token),
  );
  const own = written.find((entry) => entry.token === token);
  const bottom = below[0]?.under ?? own?.under;
  if (bottom === undefined) {
    return;
  }
  history.replaceState(bottom, '');
  for (const entry of below) {
    history.pushState(entry.page, '');
  }
}

/** Whether the entries under the page now current hold fewer than the pages open under `token`'s need. */
function underDropped(token: string): boolean {
  const navigation = navigationApi();
  const index = navigation?.currentEntry?.index;
  if (index === undefined) {
    return true;
  }
  return (
    index <
    written.filter((entry) => entry.token !== token && held.has(entry.token))
      .length
  );
}

/**
 * Goes `depth` entries back in this document's own history. A frame on the page
 * adds entries to the same history (an agent's page turning its slides), so
 * `history.go` would step back inside the frame; the Navigation API lists this
 * document's entries alone, where the browser has it. Where it has not, a page
 * over a frame steps back one entry at a time instead (`stepBack` in
 * {@link usePhoneBackEntry}). A negative depth goes forward.
 */
function goBack(depth: number): void {
  const navigation = navigationApi();
  const target = entryBack(depth);
  if (navigation === undefined || target === undefined) {
    if (depth === 1) {
      history.back();
    } else {
      history.go(-depth);
    }
    return;
  }
  const result = navigation.traverseTo(target.key);
  result.committed?.catch(() => undefined);
  result.finished?.catch(() => undefined);
}

/**
 * How long one step back is waited for before the next is taken. A frame's
 * entry raises no popstate here, so the step that does raise one is the step
 * onto this document's own entry, and nothing is taken past it; a close whose
 * last step raised none ends there all the same.
 */
export const FRAME_STEP_MS = 120;

/**
 * The fewest entries a browser keeps for one tab (Chrome's). A history this
 * long has stopped growing and drops its oldest entries, so its growth since
 * the page took its entry undercounts what a frame added: a close there steps
 * until it lands, at most a whole history. Dropped from the bottom, the
 * entries under the page go before the page's own, so no step can leave the
 * app while the page's entry is still kept.
 */
export const HISTORY_CAP = 50;

/**
 * The page whose close is stepping back over a frame's entries one at a time:
 * until it has landed on the entry under it no other page's entry may read the
 * pops as its own back.
 */
let settling: { token: string; timer: ReturnType<typeof setTimeout> } | null =
  null;

/** What waits for the close under way to land, in the order it asked. */
let afterSettled: (() => void)[] = [];

function endSettling(): void {
  settling = null;
  const waiting = afterSettled;
  afterSettled = [];
  for (const run of waiting) {
    run();
  }
}

function settleFor(token: string, ms: number): void {
  if (settling !== null) {
    clearTimeout(settling.timer);
  }
  settling = { token, timer: setTimeout(endSettling, ms) };
}

function settled(token: string | null): void {
  if (settling !== null && settling.token === token) {
    clearTimeout(settling.timer);
    endSettling();
  }
}

/** Whether a page's close is stepping back over a frame's entries right now. */
export function phoneBackSettling(): boolean {
  return settling !== null;
}

/**
 * Runs `run` once the close stepping back over a frame's entries has landed,
 * or at once when none is under way: a navigation taken meanwhile (a tab
 * pressed) would cut the steps short and leave the frame's entries behind.
 */
export function afterPhoneBackSettles(run: () => void): void {
  if (settling === null) {
    run();
    return;
  }
  afterSettled.push(run);
}

/** Marks, in `history.state`, the spare entries a held dialog pushed (`HELD`, with their place) and the page entry under them (`HELD_UNDER`). */
const HELD = 'geniroPhoneHeld';
const HELD_UNDER = 'geniroPhoneHeldUnder';

/**
 * How many spare entries a held dialog rests on. A platform Back takes one and
 * is answered by going forward again; the others are for presses that arrive
 * before that lands. Nothing is pushed in answer: a push after a Back with no
 * press since makes the browser's own Back skip every entry of the page.
 */
export const HELD_SPARES = 3;

/** The hold whose spare entries are in the history now; a pop that lands on one of them, or on the page entry under them, is that hold's. */
let holding: string | null = null;
/** The top spare's key in the Navigation API, where the browser has it. */
let topSpare: string | null = null;
/** A return to the top spare has been asked for and has not landed. */
let returning = false;

/** How many entries the current one is under the hold's top spare. */
function underTopSpare(): number {
  const navigation = navigationApi();
  const index = navigation?.currentEntry?.index;
  if (index !== undefined && topSpare !== null) {
    const top = navigation!.entries().findIndex((e) => e.key === topSpare);
    if (top >= 0) {
      return top - index;
    }
  }
  const state = entryState();
  if (state?.[HELD] === holding && typeof state.place === 'number') {
    return HELD_SPARES - state.place;
  }
  return state?.[HELD_UNDER] === holding ? HELD_SPARES : 0;
}

function returnToTopSpare(): void {
  const under = underTopSpare();
  returning = under > 0;
  if (returning) {
    goBack(-under);
  }
}

/** The app is leaving the spares itself: its own step back is not answered. */
function stopReturning(): void {
  window.removeEventListener('popstate', returnToTopSpare);
  topSpare = null;
  returning = false;
}

function holdsEntry(state: EntryState): boolean {
  return holding !== null && (holdsMark(state) || underTopSpare() > 0);
}

/** Whether the entry is one the hold wrote or pushed, all of them at the page's address. */
function holdsMark(state: EntryState): boolean {
  return state?.[HELD] === holding || state?.[HELD_UNDER] === holding;
}

/**
 * Whether a hash change is a held dialog's own traversal, or one onto an entry
 * of a layer open as it landed (the one under it included), never a navigation:
 * the shell reads no route from it. On such an entry `address` (the one the app
 * is on) is written back: the app may have moved since the layer opened.
 */
export function keepsHeldAddress(address: string | null): boolean {
  const state = entryState();
  const ofLayer =
    landedOnLayer !== null && marksOf(state).includes(landedOnLayer);
  if (!ofLayer && !holdsEntry(state)) {
    return false;
  }
  if (address !== null && (ofLayer || holdsMark(state))) {
    history.replaceState(state, '', address);
  }
  return true;
}

/** Whether the current entry is the one under a phone page: landing on it closes that page. */
export function underPhonePage(): boolean {
  return typeof entryState()?.[UNDER] === 'string';
}

/** Runs `run` once the traversal under way has landed, or after {@link HOLD_STEP_MS} if it raised no pop. */
function afterNextPop(run: (popped: boolean) => void): void {
  const landed = (event?: Event): void => {
    clearTimeout(fallback);
    window.removeEventListener('popstate', landed);
    setTimeout(() => run(event !== undefined), 0);
  };
  window.addEventListener('popstate', landed);
  const fallback = setTimeout(landed, HOLD_STEP_MS);
}

function withoutHoldMarks(state: EntryState): EntryState {
  const rest: Record<string, unknown> = { ...state };
  Reflect.deleteProperty(rest, HELD);
  Reflect.deleteProperty(rest, HELD_UNDER);
  return rest;
}

/**
 * While `active`, a platform Back closes nothing under a dialog waiting on its
 * own request (`Dialog`'s `closeHeld`), however often it is pressed, so the
 * dialog stays mounted and no dialog opened again can send a second request.
 * As the hold starts, close to the press that sent the request, it pushes
 * {@link HELD_SPARES} spare entries over the open page's entry; each Back takes
 * one and the hold goes forward again. Once the hold ends it steps back over
 * the spares, so the next Back closes the page as usual. Presses that queue
 * before the first return lands can outrun the entries (the spares, without the
 * Navigation API) and leave the page. Nothing is pushed where no open page holds
 * the entry (the desktop window), and nothing is stepped back once the address
 * changed meanwhile, which would take the app back to the address it left.
 */
export function usePhoneBackHold(active: boolean): void {
  const activeRef = useRef(active);
  const tokenRef = useRef<string | null>(null);
  const hrefRef = useRef('');
  useEffect(() => {
    activeRef.current = active;
    if (!active) {
      return;
    }
    queueMicrotask(() => {
      const current = entryState();
      if (
        !activeRef.current ||
        tokenRef.current !== null ||
        holding !== null ||
        !stackOf(current).some((page) => held.has(page))
      ) {
        return;
      }
      const token = randomId();
      tokenRef.current = token;
      holding = token;
      hrefRef.current = location.href;
      history.replaceState({ ...current, [HELD_UNDER]: token }, '');
      const under = sparesUnder(current);
      for (let place = 1; place <= HELD_SPARES; place++) {
        history.pushState(
          { ...current, [HELD]: token, place, [SPARES_UNDER]: under + place },
          '',
        );
      }
      sparesStoodOver = under + HELD_SPARES;
      const navigation = navigationApi();
      topSpare = navigation?.currentEntry?.key ?? null;
      window.addEventListener('popstate', returnToTopSpare);
    });
    return () => {
      activeRef.current = false;
      const token = tokenRef.current;
      tokenRef.current = null;
      if (token === null || holding !== token) {
        return;
      }
      // A task later: an answer that ends the hold and moves the app has not
      // written its address yet, and a step back now would undo the move.
      const href = hrefRef.current;
      setTimeout(() => stepOverSpares(token, href), 0);
    };
  }, [active]);
}

function stepOverSpares(token: string, href: string): void {
  if (holding !== token) {
    return;
  }
  // A step back asked for now would count from the entry the Back reached.
  if (returning) {
    // An address the app wrote on that entry goes with it to the top spare.
    const moved =
      holdsMark(entryState()) && location.href !== href ? location.href : null;
    afterNextPop((popped) => {
      if (!popped) {
        returning = false;
      }
      if (moved !== null) {
        history.replaceState(history.state, '', moved);
      }
      stepOverSpares(token, href);
    });
    return;
  }
  stopReturning();
  const current = entryState();
  const place = current?.[HELD] === token ? current.place : 0;
  if (location.href !== href) {
    holding = null;
    return;
  }
  if (typeof place === 'number' && place > 0) {
    afterNextPop(() => endHold(token));
    goBack(place);
    return;
  }
  endHold(token);
}

/** How long the step back over a hold's spares is waited for before the hold is let go regardless. */
const HOLD_STEP_MS = 1000;

/** The hold is over and its spares are behind: the page entry under them loses its mark. */
function endHold(token: string): void {
  if (holding !== token) {
    return;
  }
  holding = null;
  const current = entryState();
  if (current?.[HELD_UNDER] === token) {
    history.replaceState(withoutHoldMarks(current), '');
  }
}

/**
 * The tokens of sheets their caller closed while their entry was current. A
 * pop that lands on the entry under one of them (its mark is that token) goes
 * one step further, so the Back that popped the closed sheet's entry closes
 * the page under it.
 */
const passing = new Map<string, { href: string; withinView: boolean }>();
let passingHeard = false;

/** Whether `token`'s entry is current, or under nothing but those of sheets already closed by a pick. */
function onlyPassingAbove(token: string): boolean {
  const stack = stackOf(entryState());
  const at = stack.lastIndexOf(token);
  return at >= 0 && stack.slice(at + 1).every((above) => passing.has(above));
}

/** The open pages whose address names what is picked on them (`addressFollowsPicks`). */
const pickedByAddress = new Set<string>();

function viewOf(href: string): string {
  return /#\/[^/]*/.exec(href)?.[0] ?? '';
}

/** Whether `href` is still the page a sheet closed on. */
function stillOn(
  href: string,
  step: { href: string; withinView: boolean },
): boolean {
  return (
    href === step.href ||
    (step.withinView && viewOf(href) === viewOf(step.href))
  );
}

/**
 * The address of the entry a Back just popped, where the browser lists this
 * document's entries; `null` where it does not. A closed sheet's entry the
 * shell has since rewritten to another view's address (a tab pressed after
 * the pick) is that view's entry now, and its Back takes no step further.
 */
function poppedHref(): string | null | false {
  const navigation = navigationApi();
  const index = navigation?.currentEntry?.index;
  if (navigation === undefined || index === undefined) {
    return null;
  }
  return navigation.entries()[index + 1]?.url ?? false;
}

/** A view switch (a tab pressed) makes every closed sheet's entry part of the view it left: none takes a step further. */
export function forgetSheetSteps(): void {
  passing.clear();
}

/**
 * A tab press that switches view over an open page gives the view an entry of
 * its own, pushed on the press, and leaves the page's entry under it: a Back
 * then returns to the page on that entry, and the next Back closes it.
 * Rewritten to the view's address instead, the page's entry would send that
 * Back to the entry under the page, where the page opening again has to push
 * after a Back, which a browser's own Back skips. The view's entry lists the
 * pages under it as a closed page of its own would, so a page opened again on
 * it by a press adopts its own entry under it rather than pushing a second.
 * Nothing is pushed while a hold's spares are in the history, or where only
 * overlays the press closes hold the entry.
 */
export function pushViewOverPage(): void {
  if (holding !== null) {
    return;
  }
  const current = entryState();
  const stack = stackOf(current);
  const page = stack.some((token) => held.has(token) && !isLayer(token));
  if (!page) {
    return;
  }
  const view = `${VIEW_OWNER}:${randomId()}`;
  const entry: Record<string, unknown> = { ...stateAbove(current, view) };
  Reflect.deleteProperty(entry, UNDER);
  history.pushState(entry, '');
}

function hearPassing(): void {
  if (passingHeard) {
    return;
  }
  passingHeard = true;
  window.addEventListener('popstate', () => {
    const state = entryState();
    const under = state?.[UNDER];
    // A hold's own traversal spends no sheet's step: the Back after it needs it.
    if (typeof under !== 'string' || !passing.has(under) || holdsEntry(state)) {
      return;
    }
    const step = passing.get(under)!;
    passing.delete(under);
    const popped = poppedHref();
    if (popped === null || (popped !== false && stillOn(popped, step))) {
      goBack(1);
    }
  });
}

function entryState(): EntryState {
  const state: unknown = history.state;
  return typeof state === 'object' && state !== null
    ? (state as Record<string, unknown>)
    : null;
}

/**
 * Give a phone DETAIL page (an open thread, the new-chat composer, a Settings
 * section) a browser history entry, so the platform's own back — iOS Safari's
 * edge swipe, Android's back button — returns to the page under it instead of
 * leaving the app.
 *
 * While `open` is true the page holds one entry pushed on top of the current
 * one (same URL — the shell's hash sync rewrites it with `replaceState`, and
 * must keep `history.state` when it does). The entry under it carries a token
 * and the pushed one names it; a `popstate` that lands on that token is a
 * pop of the page's entry and calls `onBack`. A navigation that ADDS an entry
 * (a link pasted into the tab) lands somewhere without the token, so it is
 * never read as back. The returned function is the app's own way back (a
 * page's ‹ button, its tab pressed again): it pops the entry with
 * `history.back()`, so every way back runs the same `onBack` exactly once.
 *
 * The push waits for a microtask: a page can open in the same commit as a
 * view switch (a jump from Chats into a Settings section), and the shell's
 * hash write for that switch is an effect later in the same flush. Pushed
 * first, the entry underneath would keep the OLD view's hash, and popping
 * back to it would navigate to that view.
 *
 * A page closed some OTHER way (another tab chosen, the thread deleted, the
 * phone rotated wide) does not pop its entry — popping would race the shell's
 * own hash write and navigate off the tab just chosen; a tab press gives the
 * next view an entry of its own over it (`pushViewOverPage`). When the page
 * opens again while that entry is still current (or after a reload onto it),
 * it ADOPTS the entry rather than pushing a second one, so stale entries never
 * pile up into back presses that do nothing. Opening again on an entry a
 * closed sheet or viewer left above its own (a Back from a link followed after
 * a pick), it adopts its own entry under them, and the Back that pops them
 * goes on down to it and closes the page: a push there would come after a
 * Back, which a browser's own Back skips. An entry another open page of the
 * same kind still holds is never adopted: a page opened over it (a full-screen
 * dialog over another) pushes its own, so each back closes one.
 *
 * Pass `open` already gated on the phone width and on the page being on
 * screen, so a hidden view never holds an entry another view's back would pop.
 * A full-screen `Dialog` is the exception: it covers every view at any width,
 * so it holds its entry for as long as it is open (owner `full-screen-dialog`).
 * A platform Back takes focus off a field before `onBack`, and a page that
 * `keeps` itself open goes forward onto its entry again.
 *
 * `owner` names the page kind: an entry is adopted only by the kind that
 * pushed it, or a Settings section opened by a jump from the chat composer
 * would adopt the composer's entry and pop back to Chats. A page that other
 * pages open on top of (a team, whose member opens over it) names their kinds
 * in `stackedOwners`: reopening while one of them is current, it adopts its
 * own entry under them rather than pushing a second one above.
 */
export function usePhoneBackEntry(
  owner: string,
  open: boolean,
  onBack: () => void,
  {
    stackedOwners = [],
    overFrame = false,
    onLeaving,
    passWhenClosed = false,
    addressFollowsPicks = false,
    keeps,
  }: {
    stackedOwners?: readonly string[];
    /**
     * Closed by its caller (a pick in a sheet) while its entry is current, it
     * leaves the entry where it is, and the Back that later pops it goes one
     * step further, so that Back closes the page under it instead of doing
     * nothing. Popping it at the close would race whatever the pick opens. A
     * close that came with an address change (a tab press, a link) is a
     * navigation, not a pick, and leaves the Back to land where it lands:
     * checked as the entry is popped where the browser lists its entries, else
     * a task after the close, once the shell has written the address.
     */
    passWhenClosed?: boolean;
    /**
     * The page's address names what is picked on it, so a sheet's pick that
     * changes it within the page's view is still a pick, not a navigation: the
     * Back that pops that sheet's entry closes the page under it too.
     */
    addressFollowsPicks?: boolean;
    /**
     * A frame inside the page may add entries above the page's own. Where the
     * browser has no Navigation API, every way back steps back over as many
     * entries as the history grew by since the page took its entry, one at a
     * time, until one lands on the entry under the page.
     */
    overFrame?: boolean;
    /** A way back that steps over a frame's entries has begun; the page closes once it lands. */
    onLeaving?: () => void;
    /** Asked as a platform Back would close the page; true keeps it open, and so does a function, run once the page is on its entry again. */
    keeps?: () => boolean | (() => void);
  } = {},
): () => void {
  const stacked = stackedOwners.join(' ');
  const passWhenClosedRef = useRef(passWhenClosed);
  passWhenClosedRef.current = passWhenClosed;
  const addressFollowsPicksRef = useRef(addressFollowsPicks);
  addressFollowsPicksRef.current = addressFollowsPicks;
  useEffect(() => {
    if (passWhenClosed) {
      hearPassing();
    }
  }, [passWhenClosed]);
  useEffect(hearArrivals, []);
  const openRef = useRef(open);
  const pushedRef = useRef(false);
  /** The token the entry under the page carries. */
  const tokenRef = useRef<string | null>(null);
  /** The app's own back asked for a pop that has not been delivered yet. */
  const poppingRef = useRef(false);
  const landingRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  /** A stacked page's entry this page reopened under, while it stays on top. */
  const aboveRef = useRef<string | null>(null);
  const aheadRef = useRef(false);
  const onBackRef = useRef(onBack);
  useEffect(() => {
    onBackRef.current = onBack;
  }, [onBack]);
  const keepsRef = useRef(keeps);
  useEffect(() => {
    keepsRef.current = keeps;
  }, [keeps]);
  const stackedRef = useRef(stacked);
  useEffect(() => {
    stackedRef.current = stacked;
  }, [stacked]);
  /**
   * A close stepping back over a frame's entries one at a time: the steps it
   * may still take, and the timer for the next. The history's growth only
   * bounds the steps; landing is read from this document's own popstate.
   */
  const stepsRef = useRef<{
    left: number;
    timer: ReturnType<typeof setTimeout> | null;
  } | null>(null);
  /** This close steps over a frame's entries in a history at {@link HISTORY_CAP}, which may have dropped the entries under the page. */
  const cappedRef = useRef(false);
  const closed = (): void => {
    const token = tokenRef.current;
    clearTimeout(landingRef.current);
    settled(token);
    poppingRef.current = false;
    if (cappedRef.current && token !== null) {
      cappedRef.current = false;
      if (underDropped(token)) {
        rewriteUnder(token);
      }
    }
    letGo();
    onBackRef.current();
  };
  const stepBack = (): void => {
    const steps = stepsRef.current;
    if (steps === null) {
      return;
    }
    if (steps.left <= 0) {
      stepsRef.current = null;
      closed();
      return;
    }
    steps.left -= 1;
    history.back();
    steps.timer = setTimeout(stepBack, FRAME_STEP_MS);
  };
  const overFrameRef = useRef(overFrame);
  useEffect(() => {
    overFrameRef.current = overFrame;
  }, [overFrame]);
  const onLeavingRef = useRef(onLeaving);
  useEffect(() => {
    onLeavingRef.current = onLeaving;
  }, [onLeaving]);
  useEffect(
    () => () => {
      const steps = stepsRef.current;
      if (steps !== null && steps.timer !== null) {
        clearTimeout(steps.timer);
      }
      stepsRef.current = null;
      clearTimeout(landingRef.current);
      settled(tokenRef.current);
      leave();
    },
    [],
  );

  /** The history's length when the page took its entry: no frame's entries above it can outnumber what it grew by since. */
  const heldLengthRef = useRef(0);
  /** The address when the page took its entry. */
  const hrefRef = useRef('');
  const hold = (token: string): void => {
    tokenRef.current = token;
    hrefRef.current = location.href;
    passing.delete(token);
    pushedRef.current = true;
    heldLengthRef.current = history.length;
    held.add(token);
    if (addressFollowsPicksRef.current) {
      pickedByAddress.add(token);
    }
  };
  // Every hook's popstate listener sees one pop: a token is let go after the
  // dispatch, unless this page has taken it again by then.
  const letGo = (): void => {
    const token = tokenRef.current;
    pushedRef.current = false;
    if (token === null) {
      return;
    }
    setTimeout(() => {
      if (pushedRef.current && tokenRef.current === token) {
        return;
      }
      held.delete(token);
      pickedByAddress.delete(token);
      forget(token);
      if (tokenRef.current === token) {
        tokenRef.current = null;
      }
    }, 0);
  };

  const leave = (): void => {
    const token = tokenRef.current;
    if (
      passWhenClosedRef.current &&
      pushedRef.current &&
      !poppingRef.current &&
      token !== null &&
      onlyPassingAbove(token)
    ) {
      const href = hrefRef.current;
      setTimeout(() => {
        const stack = stackOf(entryState());
        if (pushedRef.current || !stack.includes(token)) {
          return;
        }
        const page = stack
          .slice(0, stack.indexOf(token))
          .findLast((under) => held.has(under));
        const step = {
          href,
          withinView: page !== undefined && pickedByAddress.has(page),
        };
        if (navigationApi() !== undefined || stillOn(location.href, step)) {
          passing.set(token, step);
        }
      }, 0);
    }
    letGo();
    aboveRef.current = null;
    aheadRef.current = false;
  };

  useEffect(() => {
    openRef.current = open;
    if (!open) {
      leave();
      return;
    }
    queueMicrotask(() => {
      // Re-checked here: the page may have closed again before the microtask,
      // and StrictMode runs this effect twice for one opening.
      if (!openRef.current || pushedRef.current) {
        return;
      }
      const current = withoutHoldMarks(entryState());
      const top = current?.[PAGE];
      const stack = stackOf(current);
      const leftover = leftoverOf(current, owner, stacked, tokenRef.current);
      if (leftover !== undefined) {
        for (const token of stack.slice(stack.lastIndexOf(leftover) + 1)) {
          passing.delete(token);
        }
        aboveRef.current =
          typeof top === 'string' && top !== leftover ? top : null;
        hold(leftover);
      } else {
        const token = `${owner}:${randomId()}`;
        const under = { ...current, [UNDER]: token };
        const page = stateAbove(current, token);
        history.replaceState(under, '');
        history.pushState(page, '');
        forget(token);
        written.push({ token, under, page });
        hold(token);
      }
    });
  }, [open, owner, stacked]);

  useEffect(() => {
    const onPopState = (): void => {
      if (passingSpares) {
        return;
      }
      if (settling !== null && settling.token !== tokenRef.current) {
        return;
      }
      if (holdsEntry(entryState())) {
        return;
      }
      const marked = entryState()?.[UNDER];
      const landedUnder =
        tokenRef.current !== null && marked === tokenRef.current;
      const poppedOpenPage = typeof marked === 'string' && held.has(marked);
      if (poppingRef.current) {
        const steps = stepsRef.current;
        if (steps !== null) {
          if (steps.timer !== null) {
            clearTimeout(steps.timer);
          }
          // An entry without this page's token is already past it.
          const stillOver =
            tokenRef.current !== null &&
            stackOf(entryState()).includes(tokenRef.current);
          if (!landedUnder && stillOver && steps.left > 0) {
            stepBack();
            return;
          }
          stepsRef.current = null;
        }
        closed();
        return;
      }
      if (!pushedRef.current) {
        const page = entryState()?.[PAGE];
        if (
          openRef.current &&
          typeof page === 'string' &&
          page.startsWith(`${owner}:`) &&
          !held.has(page)
        ) {
          hold(page);
        }
        return;
      }
      if (
        tokenRef.current !== null &&
        entryState()?.[PAGE] === tokenRef.current
      ) {
        const above =
          aboveRef.current ??
          (typeof marked === 'string' && isStacked(stackedRef.current, marked)
            ? marked
            : null);
        aboveRef.current = null;
        aheadRef.current = false;
        // A stacked page popped, and this page's own entry is current again.
        // When no open page held the entry popped, the back was meant for
        // this page: pop its own entry too.
        if (!poppedOpenPage && above !== null && !held.has(above)) {
          const kept = keepsRef.current?.();
          if (typeof kept === 'function') {
            kept();
          } else if (kept !== true) {
            leaveFocusedField();
            pushedRef.current = false;
            poppingRef.current = true;
            goBack(1);
          }
        }
        return;
      }
      const stack = stackOf(entryState());
      if (tokenRef.current !== null && stack.includes(tokenRef.current)) {
        const page = entryState()?.[PAGE];
        const above = aboveRef.current;
        if (above === null || typeof page !== 'string') {
          return;
        }
        const onTop = stack.findLast((token) => held.has(token));
        if (onTop !== undefined && onTop !== tokenRef.current) {
          if (!stack.includes(above)) {
            aboveRef.current = onTop;
          }
          return;
        }
        const returned = page === above && aheadRef.current;
        aheadRef.current =
          !poppedOpenPage && page !== above && stack.includes(above);
        if (poppedOpenPage) {
          aboveRef.current = page;
        }
        if (!poppedOpenPage && !returned && !aheadRef.current) {
          goBack(1);
        }
        return;
      }
      const kept = landedUnder ? keepsRef.current?.() : undefined;
      if (kept !== undefined && kept !== false) {
        if (typeof kept === 'function') {
          afterNextPop(kept);
        }
        history.forward();
        return;
      }
      letGo();
      if (landedUnder) {
        leaveFocusedField();
        onBackRef.current();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const close = useLatestCallback((): void => {
    // A close stepping over a frame's entries makes the frame tell of each
    // step; it is the same close, still under way.
    if (stepsRef.current !== null) {
      return;
    }
    if (pushedRef.current) {
      stopReturning();
      // Entries a stacked page left above this one's go too.
      const stack = stackOf(entryState());
      const index =
        tokenRef.current === null ? -1 : stack.lastIndexOf(tokenRef.current);
      pushedRef.current = false;
      poppingRef.current = true;
      const top = entryState();
      const depth = (index < 0 ? 1 : stack.length - index) + sparesUnder(top);
      if (top?.[HELD] === holding) {
        // This step leaves the spares too: the hold's own step back must not follow it.
        holding = null;
      }
      const navigation = navigationApi();
      const capped = overFrameRef.current && history.length >= HISTORY_CAP;
      cappedRef.current = capped;
      if (
        overFrameRef.current &&
        tokenRef.current !== null &&
        entryBack(depth) === undefined
      ) {
        const grown = Math.max(0, history.length - heldLengthRef.current);
        const steps = depth + (capped ? HISTORY_CAP : grown);
        settleFor(tokenRef.current, FRAME_STEP_MS * (steps + 2));
        stepsRef.current = { left: steps, timer: null };
        if (steps > depth) {
          onLeavingRef.current?.();
        }
        stepBack();
      } else {
        goBack(depth);
        landingRef.current = setTimeout(() => {
          if (poppingRef.current && openRef.current) {
            ignored = navigation ?? ignored;
            closed();
          }
        }, LANDING_MS);
      }
    } else {
      // Also a press while an earlier pop has not landed: a frame's own entry
      // took it, so the page closes without one.
      clearTimeout(landingRef.current);
      settled(tokenRef.current);
      poppingRef.current = false;
      onBackRef.current();
    }
  }, []);
  return close;
}
