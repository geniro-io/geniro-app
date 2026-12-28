import type React from 'react';

import { type AppView, navItem, sectionOf } from './nav-rail';
import { PageHeader } from './page-header';
import { SectionTabs } from './section-tabs';
import { cn } from './ui/utils';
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
  const leading = lead !== undefined && lead !== null;
  return (
    <>
      <PageHeader
        title={navItem(phone ? sectionOf(view) : view).label}
        column={cn(
          'w-full pr-[14px] max-sm:px-[16px]',
          leading ? 'pl-[8px]' : 'pl-[20px]',
        )}
        actions={actions}
        {...(phone
          ? {}
          : {
              titleLead: lead,
              tabs: (
                <SectionTabs
                  view={view}
                  className={leading ? undefined : '-ml-[9px]'}
                />
              ),
            })}
      />
      {phone ? <SectionTabs view={view} /> : null}
    </>
  );
}
