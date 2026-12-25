import * as React from 'react';

/**
 * A press on the backdrop around `inside`. The browser hands the click of a
 * drag that starts on one side of the edge and ends on the other (a selection
 * dragged out of a field) to the element that holds both, so only a press that
 * both starts and ends outside counts.
 */
export function useBackdropPress(
  inside: React.RefObject<HTMLElement | null>,
  onPress: (() => void) | undefined,
): Pick<
  React.HTMLAttributes<HTMLElement>,
  'onMouseDownCapture' | 'onMouseUpCapture' | 'onClick'
> {
  const touchedInside = React.useRef(false);
  const isInside = (event: React.MouseEvent): boolean =>
    inside.current?.contains(event.target as Node) ?? false;
  return {
    onMouseDownCapture: (event) => {
      touchedInside.current = isInside(event);
    },
    onMouseUpCapture: (event) => {
      touchedInside.current ||= isInside(event);
    },
    onClick: () => {
      const crossed = touchedInside.current;
      touchedInside.current = false;
      if (!crossed) {
        onPress?.();
      }
    },
  };
}
