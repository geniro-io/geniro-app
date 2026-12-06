import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { PracticeStepId } from '../../shared/contracts';
import { pushEscapeLayer } from '../components/ui/escape-layers';
import { showInTopLayer } from '../components/ui/top-layer';
import { useLatestCallback } from '../components/use-latest-callback';
import {
  type CoachContext,
  coachFallbackText,
  coachTarget,
} from './practice-coach';
import { PRACTICE_STEPS } from './practice-content';

const BUBBLE_WIDTH = 260;
const BUBBLE_GAP = 10;
const EDGE = 8;
const SPOT_PAD = 4;

interface Placed {
  spot: { top: number; left: number; width: number; height: number } | null;
  text: string;
  beside: boolean;
  avoid: { top: number; bottom: number } | null;
  floor: number;
}

function samePlace(a: Placed | null, b: Placed): boolean {
  return (
    a !== null &&
    a.text === b.text &&
    a.beside === b.beside &&
    a.avoid?.top === b.avoid?.top &&
    a.avoid?.bottom === b.avoid?.bottom &&
    a.spot?.top === b.spot?.top &&
    a.spot?.left === b.spot?.left &&
    a.spot?.width === b.spot?.width &&
    a.spot?.height === b.spot?.height &&
    a.floor === b.floor
  );
}

function phoneBarFloor(): number {
  const bar = document
    .querySelector('[data-slot="practice-phone-bar"]')
    ?.getBoundingClientRect();
  return bar !== undefined && bar.height > 0
    ? Math.round(bar.top)
    : window.innerHeight;
}

/**
 * "Show me": dims the window around the control the step needs next, with a
 * bubble beside it that follows the menus as the user opens them. Escape or
 * Stop ends it.
 */
export function CoachMark({
  step,
  context,
  onStop,
}: {
  step: PracticeStepId;
  context: CoachContext;
  onStop: () => void;
}): React.JSX.Element {
  const { runId, title, projectName, runsAsTeam, teamName } = context;
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [bubbleHeight, setBubbleHeight] = useState(0);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const stop = useLatestCallback(onStop, [onStop]);

  useEffect(() => pushEscapeLayer({ close: stop }), [stop]);

  useEffect(() => {
    if (runId === null) {
      return;
    }
    document
      .querySelector(`[data-practice-run="${CSS.escape(runId)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [runId]);

  useEffect(() => {
    let frame = 0;
    let last: Placed | null = null;
    let revealed: HTMLElement | null = null;
    const reveal = (element: HTMLElement | null): void => {
      if (element === revealed) {
        return;
      }
      revealed?.removeAttribute('data-practice-coached');
      element?.setAttribute('data-practice-coached', '');
      revealed = element;
    };
    const measure = (): void => {
      const floor = phoneBarFloor();
      const where = { runId, title, projectName, runsAsTeam, teamName };
      const target = coachTarget(step, where);
      reveal(target?.reveal ?? null);
      const next: Placed =
        target === null
          ? {
              spot: null,
              text: coachFallbackText(step, where),
              beside: false,
              avoid: null,
              floor,
            }
          : (() => {
              const rect = target.element.getBoundingClientRect();
              const avoid = target.avoid?.getBoundingClientRect();
              return {
                avoid:
                  avoid === undefined
                    ? null
                    : {
                        top: Math.round(avoid.top),
                        bottom: Math.round(avoid.bottom),
                      },
                spot: {
                  top: Math.round(rect.top - SPOT_PAD),
                  left: Math.round(rect.left - SPOT_PAD),
                  width: Math.round(rect.width + SPOT_PAD * 2),
                  height: Math.round(rect.height + SPOT_PAD * 2),
                },
                text: target.text,
                beside: target.beside === true,
                floor,
              };
            })();
      if (!samePlace(last, next)) {
        last = next;
        setPlaced(next);
      }
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => {
      cancelAnimationFrame(frame);
      reveal(null);
    };
  }, [step, runId, title, projectName, runsAsTeam, teamName]);

  useEffect(() => {
    setBubbleHeight(bubbleRef.current?.offsetHeight ?? 0);
  }, [placed?.text]);

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const width = Math.min(BUBBLE_WIDTH, viewportWidth - EDGE * 2);
  const spot = placed?.spot ?? null;
  const floor = placed?.floor ?? viewportHeight;
  const column = document
    .querySelector('[data-slot="practice-panel"]')
    ?.getBoundingClientRect();
  const rightEdge =
    column !== undefined &&
    column.width > 0 &&
    (spot === null || spot.left + spot.width <= column.left)
      ? column.left
      : viewportWidth;
  const stepNumber = PRACTICE_STEPS.findIndex((item) => item.id === step) + 1;
  const stepTitle = PRACTICE_STEPS.find((item) => item.id === step)?.title;
  let bubbleTop: number;
  let bubbleLeft: number;
  let side: 'below' | 'above' | 'right' | 'left' = 'below';
  let arrowLeft = width / 2;
  let arrowTop = 0;
  let arrow = true;
  const besideRight =
    spot !== null &&
    placed?.beside === true &&
    spot.left + spot.width + BUBBLE_GAP + width <= rightEdge - EDGE;
  const besideLeft =
    spot !== null &&
    placed?.beside === true &&
    !besideRight &&
    spot.left - BUBBLE_GAP - width >= EDGE;
  if (spot !== null && (besideRight || besideLeft)) {
    side = besideRight ? 'right' : 'left';
    bubbleLeft = besideRight
      ? spot.left + spot.width + BUBBLE_GAP
      : spot.left - BUBBLE_GAP - width;
    bubbleTop = Math.min(
      Math.max(EDGE, spot.top + spot.height / 2 - bubbleHeight / 2),
      floor - bubbleHeight - EDGE,
    );
    arrowTop = Math.min(
      Math.max(12, spot.top + spot.height / 2 - bubbleTop),
      Math.max(12, bubbleHeight - 12),
    );
  } else if (spot === null) {
    bubbleTop = Math.min(viewportHeight - 96, floor - EDGE) - bubbleHeight;
    bubbleLeft = (rightEdge - width) / 2;
  } else {
    const top = Math.min(spot.top, placed?.avoid?.top ?? spot.top);
    const bottom = Math.max(
      spot.top + spot.height,
      placed?.avoid?.bottom ?? spot.top + spot.height,
    );
    const below = bottom + BUBBLE_GAP + bubbleHeight <= floor - EDGE;
    side = below ? 'below' : 'above';
    arrow = below ? bottom === spot.top + spot.height : top === spot.top;
    bubbleTop = below
      ? bottom + BUBBLE_GAP
      : Math.max(EDGE, top - BUBBLE_GAP - bubbleHeight);
    bubbleLeft = Math.min(
      Math.max(EDGE, spot.left + spot.width / 2 - width / 2),
      rightEdge - width - EDGE,
    );
    arrowLeft = Math.min(
      Math.max(14, spot.left + spot.width / 2 - bubbleLeft),
      width - 14,
    );
  }

  return (
    <div
      ref={(node) => {
        if (node !== null) {
          showInTopLayer(node);
        }
      }}
      popover="manual"
      data-slot="practice-coach"
      className="pointer-events-none fixed inset-0 m-0 size-full overflow-visible border-0 bg-transparent p-0">
      {spot === null ? null : (
        <div
          data-slot="practice-coach-spot"
          className="practice-coach-spot absolute rounded-lg"
          style={{
            top: spot.top,
            left: spot.left,
            width: spot.width,
            height: spot.height,
          }}
        />
      )}
      <div
        ref={bubbleRef}
        role="status"
        data-slot="practice-coach-bubble"
        data-side={side}
        data-arrow={arrow ? undefined : 'none'}
        className="practice-coach-bubble pointer-events-auto absolute rounded-xl bg-violet px-[12px] py-[10px] text-violet-foreground shadow-panel-lg"
        style={{
          top: bubbleTop,
          left: bubbleLeft,
          width,
          ['--arrow-left' as string]: `${arrowLeft}px`,
          ['--arrow-top' as string]: `${arrowTop}px`,
        }}>
        <p
          data-slot="practice-coach-heading"
          className="mb-[3px] text-[11.5px] font-semibold opacity-80">
          {stepNumber} of {PRACTICE_STEPS.length} · {stepTitle}
        </p>
        <p className="text-[12.5px] leading-[18px]">{placed?.text}</p>
        <div className="mt-[6px] flex items-center justify-end">
          <button
            type="button"
            className="app-no-drag inline-flex items-center gap-[4px] rounded-md px-[4px] text-[11.5px] underline-offset-2 opacity-80 hover:underline hover:opacity-100 focus-outline"
            onClick={stop}>
            <X aria-hidden="true" className="size-[12px]" />
            Stop
          </button>
        </div>
      </div>
    </div>
  );
}
