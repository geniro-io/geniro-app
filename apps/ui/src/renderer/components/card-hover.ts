/**
 * The hover every clickable card shares: the hover ground, nothing that moves
 * the card or changes its edge. The card draws its own resting ring (`ring-1`).
 */
export const CARD_HOVER_CLASS =
  'transition-colors duration-150 ease-out is-hover:bg-accent motion-reduce:transition-none';

/** {@link CARD_HOVER_CLASS} on a card that is itself the button. */
export const CARD_BUTTON_CLASS = `${CARD_HOVER_CLASS} outline-none focus-visible:ring-2 focus-visible:ring-ring`;

/** The keyboard focus of a card whose press is a button filling it: one outline round the whole card. */
export const CARD_PRESS_CLASS = 'focus-outline focus-visible:ring-0';
