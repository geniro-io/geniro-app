import { MessageSquare, SlidersHorizontal, Users } from 'lucide-react';
import { createElement } from 'react';

import { MemberAvatar } from '../components/member-avatar';
import { Row, RowText } from '../components/ui/row';
import { Tag } from '../components/ui/tag';

const CONCEPTS = [
  {
    Icon: MessageSquare,
    title: 'Agent',
    description: 'Your coding assistant, run through its CLI on your computer.',
  },
  {
    Icon: SlidersHorizontal,
    title: 'Profile',
    description: 'An agent’s account, instructions and tools, kept apart.',
  },
  {
    Icon: Users,
    title: 'Team',
    description: 'Agents with clear roles that hand work to each other.',
  },
];
const EXAMPLE_TEAM = [
  { name: 'Planner', role: 'Break down the task' },
  { name: 'Builder', role: 'Make the changes' },
  { name: 'Reviewer', role: 'Check the result' },
];

export function OnboardingOverview(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[18px]">
      <section
        aria-label="Example team"
        className="overflow-hidden rounded-card bg-card">
        <div className="flex flex-col gap-[2px] px-[14px] pt-[12px] pb-[4px]">
          <Row gap={2}>
            <span className="text-[13px] leading-[18px] font-semibold">
              One task. A few clear roles.
            </span>
            <span className="flex-1" />
            <Tag>Example team</Tag>
          </Row>
          <p className="text-[12.5px] leading-[17px] text-muted-foreground">
            Start with one agent. Add a team whenever it helps.
          </p>
        </div>
        <ul className="mt-[6px] border-t border-border">
          {EXAMPLE_TEAM.map(({ name, role }) => (
            <li key={name} className="px-[14px] py-[9px]">
              <Row gap={3}>
                <MemberAvatar name={name} size={28} />
                <span className="text-[13px] leading-[18px] font-medium">
                  {name}
                </span>
                <RowText className="text-[12.5px] text-muted-foreground">
                  {role}
                </RowText>
              </Row>
            </li>
          ))}
        </ul>
      </section>
      <dl className="grid gap-[18px] sm:grid-cols-3">
        {CONCEPTS.map(({ Icon: icon, title, description }) => (
          <div key={title}>
            <dt className="flex items-center gap-[7px] text-[13px] leading-[18px] font-semibold">
              {createElement(icon, {
                'aria-hidden': true,
                className: 'size-[14px] text-muted-foreground',
              })}
              {title}
            </dt>
            <dd className="mt-[5px] text-[12.5px] leading-[1.5] text-muted-foreground">
              {description}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
