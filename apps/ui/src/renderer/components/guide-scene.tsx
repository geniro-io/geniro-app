import {
  ChevronLeft,
  ChevronRight,
  MousePointer2,
  RotateCcw,
} from 'lucide-react';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { Button } from './ui/button';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';
import { usePrefersReducedMotion } from './use-prefers-reduced-motion';

const STEP_MS = 1_700;
/** How long the pointer is on its way before it presses. */
const LAND_MS = 620;

/** `type` fills the screen's `GuideTyped`, `send` turns it into the screen's `GuideSent`. */
type GuideAct = 'type' | 'send';

export interface GuideStep {
  /** The screen it happens on, by its key in `screens`. */
  screen: string;
  /** The `GuideSpot` of that screen the pointer goes to. */
  spot: string;
  caption: string;
  act?: GuideAct;
}

export interface Guide {
  screens: Readonly<Record<string, React.ReactNode>>;
  steps: readonly GuideStep[];
}

interface Moment {
  step: number;
  /** The pointer is there: what it does is done. */
  landed: boolean;
}

interface ScreenView {
  spot: string | null;
  typed: boolean;
  sent: boolean;
}

const RESTING: ScreenView = { spot: null, typed: false, sent: false };
const ScreenViewContext = createContext<ScreenView>(RESTING);

/**
 * A short silent film of somebody else's window: a pointer walks through its
 * steps once each time `cue` changes, and never loops. The arrows under it
 * step by hand; with reduced motion it stands still and only they move it.
 */
export function GuideScene({
  guide,
  label,
  cue,
  dots = false,
  stageClassName,
}: {
  guide: Guide;
  /** What it shows, for assistive tech: the captions follow it. */
  label: string;
  /** It plays from the start whenever this changes to something else than null. */
  cue: string | number | null;
  /** Dots tell how many pictures there are, for a film whose pictures are no steps of the reader's. */
  dots?: boolean;
  /** The size and the ground of the stage, in place of the small one beside a list of steps. */
  stageClassName?: string;
}): React.JSX.Element {
  const { steps, screens } = guide;
  const reduced = usePrefersReducedMotion();
  const [{ step, landed }, setMoment] = useState<Moment>({
    step: 0,
    landed: true,
  });
  const timers = useRef<number[]>([]);
  const stage = useRef<HTMLDivElement>(null);
  const pointer = useRef<HTMLSpanElement>(null);
  const current = steps[step]!;

  const stop = (): void => {
    for (const timer of timers.current.splice(0)) {
      window.clearTimeout(timer);
    }
  };
  const stepTo = (next: number): void => {
    stop();
    setMoment({ step: next, landed: true });
  };
  const play = useLatestCallback(() => {
    stop();
    if (reduced) {
      setMoment({ step: 0, landed: true });
      return;
    }
    setMoment({ step: 0, landed: false });
    for (const index of steps.keys()) {
      const at = index * STEP_MS;
      timers.current.push(
        window.setTimeout(() => setMoment({ step: index, landed: false }), at),
        window.setTimeout(
          () => setMoment({ step: index, landed: true }),
          at + LAND_MS,
        ),
      );
    }
  }, []);

  useEffect(() => {
    if (cue !== null) {
      play();
    }
    return stop;
  }, [cue, play]);

  const place = useLatestCallback(() => {
    const spot = stage.current?.querySelector(
      `[data-screen="${current.screen}"] [data-spot="${current.spot}"]`,
    );
    if (stage.current === null || pointer.current === null || !spot) {
      return;
    }
    const from = stage.current.getBoundingClientRect();
    const to = spot.getBoundingClientRect();
    const zoom = from.width / stage.current.offsetWidth || 1;
    const x = (to.left - from.left + Math.min(to.width * 0.72, 120)) / zoom;
    const y = (to.top - from.top + to.height * 0.62) / zoom;
    pointer.current.style.transform = `translate(${x}px, ${y}px)`;
  }, []);
  useLayoutEffect(place, [place, step]);
  useEffect(() => {
    const node = stage.current;
    if (node === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(place);
    observer.observe(node);
    return () => observer.disconnect();
  }, [place]);

  const before = steps[step - 1];
  const typed =
    current.act === 'type'
      ? landed
      : before?.act === 'type' &&
        before.screen === current.screen &&
        !(current.act === 'send' && landed);
  const view: ScreenView = {
    spot: landed ? current.spot : null,
    typed,
    sent: current.act === 'send' && landed,
  };

  return (
    <div
      role="group"
      aria-label={label}
      data-slot="guide-scene"
      className="min-w-0">
      <div
        ref={stage}
        aria-hidden="true"
        className={cn(
          'relative h-[172px] overflow-hidden rounded-lg border border-border bg-background text-[11.5px] leading-[16px] select-none',
          stageClassName,
        )}>
        {Object.entries(screens).map(([name, screen]) => (
          <div
            key={name}
            data-screen={name}
            className={cn(
              'pointer-events-none absolute inset-0 flex flex-col transition-opacity duration-base ease-standard motion-reduce:transition-none',
              name === current.screen ? 'opacity-100' : 'opacity-0',
            )}>
            <ScreenViewContext.Provider
              value={name === current.screen ? view : RESTING}>
              {screen}
            </ScreenViewContext.Provider>
          </div>
        ))}
        <span
          ref={pointer}
          className="pointer-events-none absolute top-0 left-0 z-10 size-[16px] transition-transform duration-[450ms] ease-standard motion-reduce:hidden">
          {landed ? (
            <span
              key={step}
              className="absolute -top-[10px] -left-[10px] size-[24px] animate-tap-ring rounded-full border-2 border-info opacity-0"
            />
          ) : null}
          <MousePointer2 className="size-[16px] fill-foreground stroke-background stroke-[1.5]" />
        </span>
      </div>
      <div className="flex min-h-[28px] items-center gap-[6px] text-[12px] text-muted-foreground @max-[600px]:min-h-[44px] @max-[600px]:items-start">
        {dots ? (
          <span aria-hidden="true" className="mr-[4px] flex gap-[4px]">
            {steps.map((_, index) => (
              <span
                key={index}
                className={cn(
                  'size-[6px] rounded-full',
                  index === step ? 'bg-foreground' : 'bg-border-strong/45',
                )}
              />
            ))}
          </span>
        ) : null}
        <span
          title={current.caption}
          className="min-w-0 flex-1 truncate @max-[600px]:pt-[4px] @max-[600px]:whitespace-normal">
          {dots ? null : (
            <span className="mr-[6px] text-hint tabular-nums">
              {step + 1}/{steps.length}
            </span>
          )}
          {current.caption}
        </span>
        <span className="flex shrink-0">
          <SceneButton
            label="Previous picture"
            disabled={step === 0}
            onClick={() => stepTo(step - 1)}>
            <ChevronLeft aria-hidden="true" />
          </SceneButton>
          <SceneButton
            label="Next picture"
            disabled={step === steps.length - 1}
            onClick={() => stepTo(step + 1)}>
            <ChevronRight aria-hidden="true" />
          </SceneButton>
          {reduced ? null : (
            <SceneButton label="Replay" onClick={play}>
              <RotateCcw aria-hidden="true" />
            </SceneButton>
          )}
        </span>
      </div>
    </div>
  );
}

function SceneButton({
  label,
  ...rest
}: { label: string } & React.ComponentProps<'button'>): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      className="size-[24px]"
      {...rest}
    />
  );
}

/** A place on a screen the pointer goes to; it is ringed while the pointer is on it. */
export function GuideSpot({
  name,
  className,
  children,
}: {
  name: string;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const { spot } = useContext(ScreenViewContext);
  return (
    <span
      data-spot={name}
      className={cn(
        className,
        spot === name && 'shadow-[0_0_0_2px_var(--info)]',
      )}>
      {children}
    </span>
  );
}

/** Words that are typed in at a `type` step. */
export function GuideTyped({
  children,
}: {
  children: string;
}): React.JSX.Element {
  const { typed } = useContext(ScreenViewContext);
  return (
    <span
      className={cn(
        'inline-block overflow-hidden align-bottom whitespace-nowrap transition-[max-width] duration-[400ms] [transition-timing-function:steps(12)] motion-reduce:transition-none',
        typed ? 'max-w-[200px]' : 'max-w-0',
      )}>
      {children}
    </span>
  );
}

/** A message that stands in the conversation once a `send` step sent it. */
export function GuideSent({
  children,
}: {
  children: string;
}): React.JSX.Element {
  const { sent } = useContext(ScreenViewContext);
  return (
    <span
      className={cn(
        'self-start rounded-control bg-accent px-[8px] py-[3px] transition-opacity duration-base motion-reduce:transition-none',
        sent ? 'opacity-100' : 'opacity-0',
      )}>
      {children}
    </span>
  );
}
