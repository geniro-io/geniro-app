import { useEffect, useState } from 'react';

import { plural } from '../plural';
import { Button } from './ui/button';
import { Popover } from './ui/popover';

/** What a restart does to the threads at work; `working` is null while it is not known. */
function restartEffect(working: number | null): string {
  if (working === null) {
    return 'Chats at work stop for the restart and go on by themselves.';
  }
  if (working === 0) {
    return 'No chat is working right now. Geniro closes and opens again.';
  }
  return working === 1
    ? '1 chat is working. It stops for the restart and goes on by itself.'
    : `${plural(working, 'chat')} are working. They stop for the restart and go on by themselves.`;
}

function RestartCard({
  version,
  countWorking,
  onRelaunch,
  onLater,
}: {
  version: string;
  countWorking?: () => Promise<number | null>;
  onRelaunch?: () => void;
  onLater: () => void;
}): React.JSX.Element {
  const [working, setWorking] = useState<number | null>(null);
  useEffect(() => {
    let shut = false;
    countWorking?.().then(
      (count) => {
        if (!shut) {
          setWorking(count);
        }
      },
      () => undefined,
    );
    return () => {
      shut = true;
    };
  }, [countWorking]);
  return (
    <div data-slot="update-ready" className="flex flex-col">
      <p className="m-0 text-[13px] font-semibold text-foreground">
        Geniro {version} is ready
      </p>
      <p className="m-0 mt-[3px] min-h-[2lh] text-[12px] leading-[1.45] text-muted-foreground">
        {restartEffect(working)}
      </p>
      <div className="mt-[12px] flex items-center gap-[8px]">
        <Button type="button" onClick={onRelaunch}>
          Restart now
        </Button>
        <Button type="button" variant="ghost" onClick={onLater}>
          Later
        </Button>
      </div>
    </div>
  );
}

/**
 * The card behind every "Restart to update": the version that waits, what the
 * restart does to the chats at work, counted afresh each time it opens, and
 * Restart now or Later. The restart takes the daemon and every running turn
 * with it, so nothing restarts the app without this card.
 */
export function RestartPopover({
  open,
  onClose,
  triggerRef,
  version,
  countWorking,
  onRelaunch,
}: {
  open: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  version: string;
  /** How many threads work right now; null while it cannot be known. */
  countWorking?: () => Promise<number | null>;
  onRelaunch?: () => void;
}): React.JSX.Element {
  return (
    <Popover
      open={open}
      onClose={onClose}
      triggerRef={triggerRef}
      anchor="viewport"
      side="bottom"
      align="end"
      label={`Geniro ${version} is ready`}
      focusInside
      className="app-no-drag w-[270px] px-[14px] py-[12px]">
      <RestartCard
        version={version}
        countWorking={countWorking}
        onRelaunch={onRelaunch}
        onLater={onClose}
      />
    </Popover>
  );
}
