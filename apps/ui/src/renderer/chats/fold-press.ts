import type * as React from 'react';

const OWN_CONTROLS =
  'a, button, input, textarea, select, label, [role="button"], [role="checkbox"], [role="menuitem"], [contenteditable="true"]';

/** A heading's press anywhere outside its own controls folds or unfolds it, as GitHub's file headers do; a press that selected text does not. Its fold button stays the one control the keyboard reaches. */
export function foldOnPress(
  toggle: () => void,
): (event: React.MouseEvent<HTMLElement>) => void {
  return (event) => {
    const target = event.target;
    if (target instanceof Element && target.closest(OWN_CONTROLS) !== null) {
      return;
    }
    if ((window.getSelection()?.toString() ?? '') !== '') {
      return;
    }
    toggle();
  };
}
