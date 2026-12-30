import { useEffect, useLayoutEffect, useRef } from 'react';

import { FADE_EASE, playFrames } from '../components/play-frames';
import { focusOnNothing } from '../components/ui/return-focus';
import { prefersReducedMotion } from '../components/use-prefers-reduced-motion';

/** The rows under the block and the block's own foot move together. */
export const MOVE_MS = 280;
/** The last card leaves: its words, then the surface under the manager's row. */
const LAST_WORDS_MS = 160;
const LAST_SURFACE_MS = 400;
/** The next card takes the place of the one dealt with. */
const SWAP_OUT_MS = 120;
const SWAP_IN = { delay: 90, duration: 140 } as const;

const part = (
  within: ParentNode | null | undefined,
  slot: string,
): HTMLElement | null =>
  within?.querySelector<HTMLElement>(`[data-slot="${slot}"]`) ?? null;

const blockHeight = (deck: HTMLElement): number =>
  part(deck, 'inbox-stack-block')?.offsetHeight ?? 0;

const edgesOf = (deck: ParentNode): Element[] => [
  ...deck.querySelectorAll('[data-slot="inbox-stack-edge"]'),
];

/** A picture of what left, over its old place, that nothing can press or read. */
function asGhost(picture: HTMLElement, style: string): HTMLElement {
  picture.dataset.ghost = '';
  picture.setAttribute('aria-hidden', 'true');
  picture.inert = true;
  picture.style.cssText = `position:absolute;pointer-events:none;${style}`;
  return picture;
}

/**
 * The card closes up to the manager's row, which stays, and its surface melts
 * away. With reduced motion only the surface behind the row does.
 */
function playLast(root: HTMLElement, before: CardPicture): void {
  const ghost = asGhost(before.deck, 'inset:3px 0 auto;margin:0;z-index:-1');
  const block = part(ghost, 'inbox-stack-block');
  const row = part(ghost, 'manager-row');
  const list = block?.querySelector('ul') ?? null;
  if (block === null || row === null || list === null) {
    return;
  }
  row.style.visibility = 'hidden';
  delete row.dataset.slot;
  list.style.cssText = 'height:100%;overflow:hidden';
  root.append(ghost);
  const words = [part(ghost, 'inbox-stack-body'), ...edgesOf(ghost)];
  for (const element of words) {
    void playFrames(element, [{ opacity: 1 }, { opacity: 0 }], {
      duration: LAST_WORDS_MS,
      easing: FADE_EASE,
      fill: 'forwards',
    });
  }
  const alone = part(root, 'manager-row')?.offsetHeight ?? 0;
  const from = prefersReducedMotion() ? alone : before.height;
  void playFrames(block, [{ height: `${from}px` }, { height: `${alone}px` }], {
    duration: MOVE_MS,
    fill: 'forwards',
  });
  void playFrames(
    part(ghost, 'inbox-stack-surface'),
    [{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }],
    { duration: LAST_SURFACE_MS, easing: FADE_EASE, fill: 'forwards' },
  ).then(() => ghost.remove());
}

/** The card opens under the manager's row, its words once there is room for them. */
function playFirst(deck: HTMLElement): void {
  const still = prefersReducedMotion();
  const alone = part(deck, 'manager-row')?.offsetHeight ?? 0;
  const body = part(deck, 'inbox-stack-body');
  void playFrames(
    part(deck, 'inbox-stack-surface'),
    still
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          { opacity: 0, height: `${alone}px` },
          { opacity: 1, height: `${blockHeight(deck)}px` },
        ],
    { duration: MOVE_MS },
  );
  void playFrames(
    body,
    [
      {
        opacity: 0,
        ...(still
          ? {}
          : { clipPath: `inset(0 0 ${body?.offsetHeight ?? 0}px)` }),
      },
      { opacity: 0, offset: 0.35 },
      { opacity: 1, ...(still ? {} : { clipPath: 'inset(0)' }) },
    ],
    { duration: MOVE_MS },
  );
  for (const edge of edgesOf(deck)) {
    void playFrames(
      edge,
      [{ opacity: 0 }, { opacity: 0, offset: 0.9 }, { opacity: 1 }],
      { duration: MOVE_MS },
    );
  }
}

/** The next card shows in the place of the one that left; the block stands still. */
function playNext(deck: HTMLElement, before: CardPicture): void {
  const body = part(deck, 'inbox-stack-body');
  const block = part(deck, 'inbox-stack-block');
  const old = part(before.deck, 'inbox-stack-body');
  if (body === null || block === null || old === null) {
    return;
  }
  const ghost = document.createElement('div');
  ghost.append(...old.childNodes);
  asGhost(ghost, `inset:${body.offsetTop}px 6px auto`);
  block.append(ghost);
  void playFrames(ghost, [{ opacity: 1 }, { opacity: 0 }], {
    duration: SWAP_OUT_MS,
    easing: FADE_EASE,
  }).then(() => ghost.remove());
  void playFrames(body, [{ opacity: 0 }, { opacity: 1 }], {
    ...SWAP_IN,
    easing: FADE_EASE,
    fill: 'backwards',
  });
}

/**
 * Keeps the keyboard's place when what held it leaves with its card, dealt with
 * here or on another device: the next card takes it, else the manager's row.
 * Focus the user has meanwhile moved elsewhere stays there. Answers the card's
 * own focus handlers.
 */
export function useFocusAfterCard(
  root: React.RefObject<HTMLElement | null>,
  /** What the card is drawn from. */
  drawn: unknown,
): {
  onFocus: (event: React.FocusEvent) => void;
  onBlur: (event: React.FocusEvent) => void;
} {
  const heldRef = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const held = heldRef.current;
    if (held === null || held.isConnected) {
      return;
    }
    heldRef.current = null;
    if (focusOnNothing(document.activeElement)) {
      // The live block stands first; the picture of what left comes after it.
      const deck = part(root.current, 'inbox-stack-deck');
      (
        part(deck, 'inbox-stack-open') ??
        part(deck, 'manager-row')?.querySelector('button')
      )?.focus({ preventScroll: true });
    }
  }, [root, drawn]);
  return {
    onFocus: (event) => {
      heldRef.current = event.target;
    },
    // An element that leaves the page may blur first, and is still held then.
    onBlur: ({ target }) => {
      queueMicrotask(() => {
        if (target.isConnected && heldRef.current === target) {
          heldRef.current = null;
        }
      });
    },
  };
}

/** The block as it was drawn before the change now on screen. */
interface CardPicture {
  card: string | null;
  filter: string;
  deck: HTMLElement;
  height: number;
}

/**
 * Plays the card's own part of a change: the last one leaves the manager's row
 * alone, the first one opens under it, the next one takes the last one's
 * place. The rows under the block are moved by `useStackMotion`.
 */
export function useCardMotion({
  root,
  card,
  drawn,
  filter,
}: {
  root: React.RefObject<HTMLElement | null>;
  /** Which card is drawn; null while the manager stands alone. */
  card: string | null;
  /** Everything the card is drawn from: a change of it takes a new picture. */
  drawn: unknown;
  /** A change of it redraws the whole list, and nothing is played. */
  filter: string;
}): void {
  const pictureRef = useRef<CardPicture | null>(null);
  useLayoutEffect(() => {
    const before = pictureRef.current;
    const own = root.current;
    const deck = part(own, 'inbox-stack-deck');
    if (
      before === null ||
      own === null ||
      deck === null ||
      before.card === card ||
      before.filter !== filter
    ) {
      return;
    }
    if (card === null) {
      playLast(own, before);
    } else if (before.card === null) {
      playFirst(deck);
    } else {
      playNext(deck, before);
    }
  }, [root, card, filter]);
  // A frame later, once the options have fitted their row.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const deck = part(root.current, 'inbox-stack-deck');
      if (deck !== null) {
        const picture = deck.cloneNode(true) as HTMLElement;
        for (const ghost of picture.querySelectorAll('[data-ghost]')) {
          ghost.remove();
        }
        pictureRef.current = {
          card,
          filter,
          deck: picture,
          height: blockHeight(deck),
        };
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [root, card, drawn, filter]);
}
