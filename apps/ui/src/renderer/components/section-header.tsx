import type React from 'react';

import type { WayBack } from './came-from';
import { type AppView, navItem, sectionOf } from './nav-rail';
import { HeaderBack, PageHeader } from './page-header';
import { SectionTabs } from './section-tabs';
import { useNarrowViewport } from './use-narrow-viewport';

/** The header's own row on every page of a section. */
export const SECTION_HEADER_COLUMN =
  'w-full pr-[14px] pl-[20px] max-sm:px-[16px]';

/**
 * The header of a page that is one of several in its section: the section's
 * name and the tabs of its pages under it, at every width.
 */
export function SectionHeader({
  view,
  actions,
  actionsGiveWay = false,
  phoneTitle,
  onBack,
  cameFrom = null,
}: {
  view: AppView;
  actions?: React.ReactNode;
  /** The actions shrink in their own order, and the name stays whole. */
  actionsGiveWay?: boolean;
  /** What a phone's header holds instead of the section's name. */
  phoneTitle?: React.ReactNode;
  /** A ‹ back to the screen a link on another page brought the user from. */
  onBack?: () => void;
  /** That screen, whose name leads the path and the arrow's label. */
  cameFrom?: WayBack | null;
}): React.JSX.Element {
  const phone = useNarrowViewport();
  return (
    <>
      {phone && phoneTitle !== undefined ? (
        <header className="flex h-[52px] shrink-0 items-center px-[8px]">
          {onBack === undefined || cameFrom === null ? null : (
            <HeaderBack label={cameFrom.label} onPress={onBack} />
          )}
          {phoneTitle}
        </header>
      ) : (
        <PageHeader
          title={navItem(sectionOf(view)).label}
          underlined={false}
          column={SECTION_HEADER_COLUMN}
          actions={actions}
          actionsGiveWay={actionsGiveWay}
          onBack={onBack}
          cameFrom={cameFrom}
        />
      )}
      <SectionTabs view={view} />
    </>
  );
}
