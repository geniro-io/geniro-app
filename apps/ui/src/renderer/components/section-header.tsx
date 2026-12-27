import type React from 'react';

import { type AppView, navItem, sectionOf } from './nav-rail';
import { PageHeader } from './page-header';
import { SectionTabs } from './section-tabs';
import { useNarrowViewport } from './use-narrow-viewport';

/**
 * The header of a page that is one tab of its section: the tabs stand where a
 * page's title does, at one place on every page of the section; a phone draws
 * the section's name and the tabs under it.
 */
export function SectionHeader({
  view,
  lead,
  actions,
}: {
  view: AppView;
  /** Before the tabs on a wide window: the button that shows a hidden column. */
  lead?: React.ReactNode;
  actions?: React.ReactNode;
}): React.JSX.Element {
  const phone = useNarrowViewport();
  return (
    <>
      <PageHeader
        title={navItem(phone ? sectionOf(view) : view).label}
        column="w-full pr-[14px] pl-[20px] max-sm:px-[16px]"
        actions={actions}
        {...(phone
          ? {}
          : {
              titleLead: lead,
              tabs: <SectionTabs view={view} className="-ml-[9px]" />,
            })}
      />
      {phone ? <SectionTabs view={view} /> : null}
    </>
  );
}
