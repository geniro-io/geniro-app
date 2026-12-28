import { ArrowDownToLine, RotateCw, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { plural } from '../plural';
import type { FooterUpdate } from '../updates/update-status';
import { Button } from './ui/button';
import { Popover } from './ui/popover';
import { ProgressBar } from './ui/progress-bar';
import { cn } from './ui/utils';

/**
 * The app's ONE update affordance, wherever it is drawn.
 *
 * A component rather than a second copy of the markup: two renderings of one
 * state are two things that can disagree about it, and this one has six — an
 * offer, a readout, a download, a swap, a restart and a failed install.
 *
 * Words in neutral ink, on the chips tone, so the control reads as a status of
 * the window rather than a call to action. Only the restart is filled (the
 * primary ink): the card it opens leaves the app. A failed install keeps its
 * words neutral and marks itself with a crimson glyph alone.
 */
const CHIP =
  'app-no-drag focus-outline inline-flex h-[22px] shrink-0 items-center gap-[6px] whitespace-nowrap rounded-md px-[8px] text-[12px] font-medium tabular-nums';

const TONE: Record<
  Exclude<FooterUpdate['kind'], 'none' | 'readout'>,
  string
> = {
  install: 'bg-accent text-foreground is-hover:bg-muted',
  progress: 'bg-accent text-foreground',
  restart: 'bg-primary text-primary-foreground is-hover:bg-primary/90',
  error: 'bg-accent text-foreground is-hover:bg-muted',
};

/** What a restart does to the threads at work; `working` is null while it is not known. */
export function restartEffect(working: number | null): string {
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

/** The card behind "Restart to update": what the restart does, asked for afresh each time it opens. */
function RestartCard({
  version,
  countWorking,
  onRelaunch,
  onLater,
}: {
  version: string;
  countWorking?: () => Promise<number>;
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

export function UpdateControl({
  update,
  countWorking,
  onInstall,
  onRelaunch,
  onShowDetails,
}: {
  /**
   * What to offer, already resolved by the caller.
   *
   * A projection of main's one `UpdateState` (`footerUpdate`), not the state
   * itself: this RENDERS the offer, it does not decide there is one.
   */
  update: FooterUpdate;
  /** How many threads work right now, for the card a `restart` opens. */
  countWorking?: () => Promise<number>;
  /** Start the download for an `install`. */
  onInstall?: () => void;
  /** Restart into a bundle that has finished installing (`restart`). */
  onRelaunch?: () => void;
  /** Show why an `error` happened and what to do about it. */
  onShowDetails?: () => void;
}): React.JSX.Element | null {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [cardOpen, setCardOpen] = useState(false);

  if (update.kind === 'none') {
    return null;
  }

  if (update.kind === 'readout') {
    // Not a button: this install cannot apply the offer, and "no dead
    // affordance" means a control that cannot work is worse than none. The
    // title carries the command that does.
    return (
      <span
        data-slot="update-readout"
        aria-label={update.title}
        title={update.title}
        className="app-no-drag inline-flex h-[22px] shrink-0 items-center gap-[6px] px-1 text-[12px] font-medium tabular-nums whitespace-nowrap text-muted-foreground">
        <ArrowDownToLine aria-hidden="true" className="size-[12px] shrink-0" />
        <span>{update.label}</span>
      </span>
    );
  }

  const chip = (
    <button
      ref={triggerRef}
      type="button"
      data-slot="update-control"
      aria-expanded={update.kind === 'restart' ? cardOpen : undefined}
      aria-label={update.title}
      title={update.title}
      // `progress` is a state, not a control: the download is already running
      // and there is nothing a press could add.
      disabled={update.kind === 'progress'}
      onClick={
        update.kind === 'restart'
          ? () => setCardOpen(!cardOpen)
          : update.kind === 'error'
            ? onShowDetails
            : onInstall
      }
      className={cn(CHIP, TONE[update.kind], 'disabled:cursor-default')}>
      {update.kind === 'restart' ? (
        <RotateCw aria-hidden="true" className="size-[12px] shrink-0" />
      ) : update.kind === 'error' ? (
        <TriangleAlert
          aria-hidden="true"
          className="size-[12px] shrink-0 text-destructive"
        />
      ) : (
        <ArrowDownToLine
          aria-hidden="true"
          className="size-[12px] shrink-0 text-muted-foreground"
        />
      )}
      <span>{update.label}</span>
      {update.kind === 'progress' ? (
        <ProgressBar
          fraction={update.fraction}
          label={update.label}
          className="h-[2px] w-[22px]"
        />
      ) : null}
    </button>
  );
  if (update.kind !== 'restart') {
    return chip;
  }
  return (
    <>
      {chip}
      <Popover
        open={cardOpen}
        onClose={() => setCardOpen(false)}
        triggerRef={triggerRef}
        anchor="viewport"
        side="bottom"
        align="end"
        label={`Geniro ${update.version} is ready`}
        focusInside
        className="app-no-drag w-[270px] px-[14px] py-[12px]">
        <RestartCard
          version={update.version}
          countWorking={countWorking}
          onRelaunch={onRelaunch}
          onLater={() => setCardOpen(false)}
        />
      </Popover>
    </>
  );
}
