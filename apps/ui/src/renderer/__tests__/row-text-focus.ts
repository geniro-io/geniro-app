const RELEASE_PATTERN =
  /(?:^|\s)has-\[([^\]\s]+):focus-visible\]:overflow-visible(?:\s|$)/;

/**
 * Whether the row text's own "stop clipping while a press inside holds focus"
 * rule selects `press`. jsdom evaluates no stylesheet, so the rule is read
 * off the class and its selector is run against the rendered DOM.
 */
export function rowTextReleasesFocusOf(
  rowText: Element,
  press: Element,
): boolean {
  const selector = RELEASE_PATTERN.exec(rowText.className)?.[1];
  if (selector === undefined) {
    return false;
  }
  return Array.from(rowText.querySelectorAll(`:scope ${selector}`)).includes(
    press,
  );
}

const BLEED_PATTERN = /(?:^|\s)-mx-(\S+)(?:\s|$)/;
const ROOM_PATTERN = /(?:^|\s)px-(\S+)(?:\s|$)/;

/**
 * Whether the row text holds the whole backdrop of `press` inside its own
 * clip: its padding is as wide as the press's negative margin (the bleed past
 * the words), and its own negative margin takes that padding back, so the
 * words stay where they were. jsdom lays nothing out, so the sizes are read
 * off the classes.
 */
export function rowTextHoldsBleedOf(rowText: Element, press: Element): boolean {
  const bleed = BLEED_PATTERN.exec(press.className)?.[1];
  return (
    bleed !== undefined &&
    ROOM_PATTERN.exec(rowText.className)?.[1] === bleed &&
    BLEED_PATTERN.exec(rowText.className)?.[1] === bleed
  );
}
