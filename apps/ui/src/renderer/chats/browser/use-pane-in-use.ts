import { type RefObject, useEffect } from 'react';

/**
 * Tells main whether the last thing the user touched in this window is the
 * chat's browser: Reload is then for its page, and a tab an agent opens stays
 * behind the one they are in.
 */
export function usePaneInUse(
  runId: string,
  pane: RefObject<HTMLElement | null>,
  visible: boolean,
): void {
  useEffect(() => {
    if (!visible) {
      return;
    }
    let told: boolean | null = null;
    const tell = (inUse: boolean): void => {
      if (told === inUse) {
        return;
      }
      told = inUse;
      window.geniro
        .browserPaneInUse(inUse ? runId : null)
        .catch(() => undefined);
    };
    const touched = ({ target }: Event): void =>
      tell(target instanceof Node && pane.current?.contains(target) === true);
    // Not `focusin`: focus also comes back by itself when the page leaves the window. A chord such as ⌘R only acts on what is in use.
    const typed = (event: KeyboardEvent): void => {
      if (
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        event.key !== 'Shift'
      ) {
        touched(event);
      }
    };
    // The page takes the keyboard unheard here, and main then counts the pane as in use.
    const forget = (): void => {
      told = null;
    };
    document.addEventListener('pointerdown', touched, true);
    document.addEventListener('keydown', typed, true);
    window.addEventListener('blur', forget);
    return () => {
      document.removeEventListener('pointerdown', touched, true);
      document.removeEventListener('keydown', typed, true);
      window.removeEventListener('blur', forget);
      tell(false);
    };
  }, [runId, pane, visible]);
}
