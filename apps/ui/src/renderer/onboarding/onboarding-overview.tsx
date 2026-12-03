import { createElement } from 'react';

import { navItem } from '../components/nav-rail';
import { Row, RowText } from '../components/ui/row';

const WAYS = [
  {
    icon: navItem('chats').icon,
    title: 'Chat',
    detail: 'One agent, one task. The quickest start.',
  },
  {
    icon: navItem('teams').icon,
    title: 'Team',
    detail: 'Several agents with roles; a lead hands out the work.',
  },
  {
    icon: navItem('tasks').icon,
    title: 'Board',
    detail: 'A queue of tasks; each card gets its own branch.',
  },
];
const FACTS = [
  { title: 'On your Mac', detail: 'No cloud, no account, no telemetry.' },
  {
    title: 'Your agents',
    detail: 'Your subscriptions and logins, as they are.',
  },
  { title: 'You decide', detail: 'Nothing runs until you send a task.' },
];

export function OnboardingOverview(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[18px]">
      <ul
        aria-label="Ways to work"
        className="m-0 list-none divide-y divide-border overflow-hidden rounded-card bg-card p-0">
        {WAYS.map(({ icon, title, detail }) => (
          <li key={title} className="px-[14px] py-[9px]">
            <Row gap={2.5} className="min-h-[28px]">
              <span className="flex size-[28px] shrink-0 items-center justify-center rounded-control bg-accent text-muted-foreground">
                {createElement(icon, {
                  'aria-hidden': true,
                  className: 'size-[14px]',
                })}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-[13px] leading-[18px] font-medium">
                  {title}
                </span>
                <RowText className="text-[12.5px] leading-[17px] text-muted-foreground">
                  {detail}
                </RowText>
              </span>
            </Row>
          </li>
        ))}
      </ul>
      <dl className="grid gap-[18px] sm:grid-cols-3">
        {FACTS.map(({ title, detail }) => (
          <div key={title}>
            <dt className="text-[13px] leading-[18px] font-semibold">
              {title}
            </dt>
            <dd className="mt-[5px] text-[12.5px] leading-[1.5] text-muted-foreground">
              {detail}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
