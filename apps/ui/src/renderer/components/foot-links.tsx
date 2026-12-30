import { Fragment } from 'react';

import {
  DESKTOP_TEXT_REACH_CLASS,
  PHONE_TEXT_REACH_CLASS,
} from './ui/touch-reach';
import { cn } from './ui/utils';

export interface FootLink {
  key: string;
  label: string;
  onPress: () => void;
}

/**
 * A line at the foot of a page that leads to other sections of the app: `lead`,
 * then each name as an ordinary link. Nothing while there is no one to name.
 */
export function FootLinks({
  lead,
  links,
}: {
  lead: string;
  links: readonly FootLink[];
}): React.JSX.Element | null {
  if (links.length === 0) {
    return null;
  }
  return (
    <p
      data-slot="foot-links"
      className="m-0 min-w-0 text-[13px] leading-[20px] break-words text-muted-foreground max-sm:text-[15px] max-sm:leading-[1.6] [&_button]:text-[13px] [&_button]:leading-[inherit] [&_button]:font-normal max-sm:[&_button]:text-[15px]">
      {lead}{' '}
      {links.map((link, index) => (
        <Fragment key={link.key}>
          {index === 0 ? '' : index === links.length - 1 ? ' and ' : ', '}
          <button
            type="button"
            className={cn(
              'max-w-full cursor-pointer rounded-sm text-left break-words underline decoration-hint underline-offset-[3px] focus-outline is-hover:text-foreground',
              DESKTOP_TEXT_REACH_CLASS,
              PHONE_TEXT_REACH_CLASS,
            )}
            onClick={link.onPress}>
            {link.label}
          </button>
        </Fragment>
      ))}
    </p>
  );
}
