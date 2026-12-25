/**
 * jsdom answers `:focus-visible` for any focused element, so a test cannot tell
 * a focus that followed a key from one that followed a press. The stub answers
 * it for the focused element only, from what the test says the last input was.
 */
export function stubFocusVisible(): {
  afterKey: (afterKey: boolean) => void;
  restore: () => void;
} {
  let afterKey = false;
  const realMatches = Element.prototype.matches;
  Element.prototype.matches = function (this: Element, selector: string) {
    return selector === ':focus-visible'
      ? afterKey && this === document.activeElement
      : realMatches.call(this, selector);
  } as typeof realMatches;
  return {
    afterKey: (value) => {
      afterKey = value;
    },
    restore: () => {
      Element.prototype.matches = realMatches;
    },
  };
}
