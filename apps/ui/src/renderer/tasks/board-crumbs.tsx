import { ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';

import { Button } from '../components/ui/button';

export interface BoardCrumb {
  label: string;
  onPress: () => void;
}

/** Where a page of the board stands: a ‹ back, then what it is part of, each a press to it, then `children`. */
export function BoardCrumbs({
  back,
  parents,
  children,
}: {
  back: BoardCrumb;
  parents: readonly BoardCrumb[];
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <nav
      aria-label="Where this page is"
      className="flex min-w-0 items-center gap-[8px]">
      <Button
        variant="ghost"
        size="bar"
        className="-mr-[4px] -ml-[7px]"
        aria-label={`Back to ${back.label}`}
        onClick={back.onPress}>
        <ChevronLeft className="size-[16px]" aria-hidden />
      </Button>
      {parents.map((parent) => (
        <React.Fragment key={parent.label}>
          <button
            type="button"
            title={parent.label}
            onClick={parent.onPress}
            className="max-w-[240px] min-w-[24px] cursor-pointer truncate rounded-sm text-[13px] text-muted-foreground transition-colors duration-fast ease-standard focus-outline is-hover:text-foreground">
            {parent.label}
          </button>
          <ChevronRight
            className="size-[12px] shrink-0 text-hint"
            aria-hidden
          />
        </React.Fragment>
      ))}
      {children}
    </nav>
  );
}
