import type { Meta, StoryObj } from '@storybook/react-vite';
import { MessagesSquare, MoreHorizontal } from 'lucide-react';

import { MemberAvatar } from '../components/member-avatar';
import {
  AddPersonCard,
  PersonCard,
  PersonGrid,
} from '../components/person-card';
import { SaveState } from '../components/save-state';
import { Button } from '../components/ui/button';
import { ValueRow, ValueRows } from '../components/ui/value-row';
import { StageJourney } from './stage-journey';
import { TeamPage } from './team-page';

const MEMBERS = [
  {
    id: 'ada',
    name: 'Ada',
    job: 'Lead',
    model: 'Opus 5.6 · high',
  },
  {
    id: 'linus',
    name: 'Linus',
    job: 'Engineer',
    model: 'GPT-5.5 · high',
    avatar: { kind: 'emoji' as const, value: '🐧' },
  },
];

function Rows(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[24px]">
      <PersonGrid label="Members">
        {MEMBERS.map((member) => (
          <PersonCard
            key={member.id}
            label={`Open ${member.name}`}
            onOpen={() => {}}
            avatar={(size) => (
              <MemberAvatar
                name={member.name}
                avatar={member.avatar}
                colorKey={member.id}
                size={size}
              />
            )}
            name={member.name}
            job={member.job}
            foot={member.model}
          />
        ))}
        <AddPersonCard label="Add member" onAdd={() => {}} />
      </PersonGrid>
      <ValueRows>
        <ValueRow label="Instructions" value="3 blocks" />
        <ValueRow label="Stages" value="2 stages" />
        <ValueRow label="Used by" value="Atlas" />
      </ValueRows>
    </div>
  );
}

function Stages(): React.JSX.Element {
  return (
    <StageJourney
      stages={[
        {
          id: 'build',
          title: 'Build',
          goal: 'Green',
          responsible: ['linus'],
          next: ['ship'],
        },
        {
          id: 'ship',
          title: 'Ship',
          goal: 'Merged',
          responsible: ['ada'],
        },
      ]}
      members={MEMBERS}
      triggerMemberId="ada"
      onPickTrigger={() => {}}
      onOpenStage={() => {}}
      onAddStage={() => {}}
    />
  );
}

const ACTIONS = (
  <>
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Change with chat">
      <MessagesSquare />
    </Button>
    <Button type="button" variant="ghost" size="icon" aria-label="Team actions">
      <MoreHorizontal />
    </Button>
  </>
);

const meta = {
  title: 'Teams/TeamPage',
  component: TeamPage,
  args: {
    title: 'Dev Team',
    saveState: <SaveState state="saved" />,
    onBack: () => {},
    onCloseSection: () => {},
    headerActions: ACTIONS,
    children: null,
  },
  decorators: [
    (story) => <div className="h-[760px] bg-background">{story()}</div>,
  ],
} satisfies Meta<typeof TeamPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The team: its people once each, then its settings as rows. */
export const Default: Story = { args: { children: <Rows /> } };

/** One section of the team, a page of its own under the team's name. */
export const Section: Story = {
  args: { section: 'stages', children: <Stages /> },
};
