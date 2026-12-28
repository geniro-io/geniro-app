import { useRef, useState } from 'react';

import type { UpdateController } from '../updates/use-update-state';
import { RestartPopover } from './restart-popover';
import { Button } from './ui/button';

/**
 * The press a Geniro update waits on: Update now while one this install can
 * apply is offered, Restart to update once it is installed, which opens the
 * title bar's own card, nothing otherwise.
 */
export function AppUpdateActions({
  update,
  countWorking,
}: {
  update: UpdateController;
  countWorking?: () => Promise<number | null>;
}): React.JSX.Element | null {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const state = update.state;
  if (state?.phase === 'available' && state.canInstall) {
    return (
      <Button
        type="button"
        variant="default"
        size="sm"
        title="Download and install the new version. Geniro keeps running until you restart it."
        onClick={() => void update.install()}>
        Update now
      </Button>
    );
  }
  if (state?.phase === 'ready') {
    return (
      <>
        <Button
          ref={triggerRef}
          type="button"
          variant="default"
          size="sm"
          aria-expanded={cardOpen}
          title="See what the restart does, then restart now or later."
          onClick={() => setCardOpen(!cardOpen)}>
          Restart to update
        </Button>
        <RestartPopover
          open={cardOpen}
          onClose={() => setCardOpen(false)}
          triggerRef={triggerRef}
          version={state.currentVersion}
          countWorking={countWorking}
          onRelaunch={() => void update.relaunch()}
        />
      </>
    );
  }
  return null;
}
