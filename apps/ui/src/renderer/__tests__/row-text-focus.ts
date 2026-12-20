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
