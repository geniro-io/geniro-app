import { cn } from './ui/utils';

const BURST_DOTS = 12;
const BURST_HUES = ['bg-success', 'bg-violet', 'bg-info'] as const;
const CONFETTI_PIECES = 26;
const CONFETTI_HUES = [
  'bg-success',
  'bg-violet',
  'bg-info',
  'bg-attention',
] as const;
/** The confetti's longest piece: its fall plus its latest start. */
export const CONFETTI_MS = 1900;

/** Sparks out of the middle of a mark the user's own act just earned. Plays once, over a `relative` parent. */
export function RewardBurst(): React.JSX.Element {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      {Array.from({ length: BURST_DOTS }, (_, index) => {
        const angle = (index / BURST_DOTS) * 2 * Math.PI;
        return (
          <span
            key={index}
            className={cn(
              'practice-burst-dot absolute top-1/2 left-1/2 -mt-[3px] -ml-[3px] size-[6px] rounded-full',
              BURST_HUES[index % BURST_HUES.length],
            )}
            style={{
              ['--dx' as string]: `${Math.round(Math.cos(angle) * 22)}px`,
              ['--dy' as string]: `${Math.round(Math.sin(angle) * 22)}px`,
            }}
          />
        );
      })}
    </span>
  );
}

/** Falls once over a `relative` parent, for the end of something with several steps. */
export function Confetti(): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="confetti"
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {Array.from({ length: CONFETTI_PIECES }, (_, index) => (
        <span
          key={index}
          className={cn(
            'practice-confetti-piece absolute -top-[8px] h-[9px] w-[6px] rounded-sm',
            CONFETTI_HUES[index % CONFETTI_HUES.length],
          )}
          style={{
            left: `${4 + ((index * 37) % 92)}%`,
            animationDelay: `${(index % 7) * 40}ms`,
            ['--dx' as string]: `${((index * 53) % 60) - 30}px`,
            ['--dy' as string]: `${160 + ((index * 29) % 140)}px`,
            ['--r' as string]: `${((index * 71) % 540) - 270}deg`,
          }}
        />
      ))}
    </span>
  );
}
