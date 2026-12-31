import { Loader2 } from 'lucide-react';
import type * as React from 'react';

import { cn } from './utils';

/**
 * The app's ONE "something is running" spinner.
 *
 * It draws the arc from an animated picture (`spinner-frames` in
 * `styles/global.css`), never from a CSS animation: an animation on the arc
 * restyles and repaints the page on every display frame for as long as it
 * turns, while the picture's frames advance for every copy together. The
 * picture is a mask over `currentColor`, so the tone still comes from the
 * theme, and the still arc shows when the system asks for less motion. An
 * iPhone is the exception: there the picture stops while the page works, and
 * the arc itself turns by a transform the compositor runs.
 *
 * Always `aria-hidden`: it decorates a row that already says in words what is
 * happening, so announcing it again would only interrupt a screen reader.
 */
export function Spinner({
  className,
  ...props
}: Omit<React.ComponentProps<'span'>, 'children'>): React.JSX.Element {
  return (
    <span
      {...props}
      aria-hidden="true"
      data-slot="spinner"
      className={cn(
        'inline-flex size-3 shrink-0 spinner-frames text-info',
        className,
      )}>
      <Loader2 className="size-full" />
    </span>
  );
}
