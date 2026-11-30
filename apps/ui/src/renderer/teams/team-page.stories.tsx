import type { Meta, StoryObj } from '@storybook/react-vite';
import { MessagesSquare, MoreHorizontal } from 'lucide-react';
import { useState } from 'react';

import { MemberAvatar } from '../components/member-avatar';
import { MemberRow } from '../components/member-row';
import { SaveState } from '../components/save-state';
import { SettingsGroup } from '../components/settings-group';
import { SettingsList } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { StageJourney } from './stage-journey';
import { TeamHero, UNMEASURED_FIGURES } from './team-hero';
import { TeamMemoryTab, TeamStatsTab } from './team-insights';
import { TeamPage, TeamSection, type TeamTab } from './team-page';

const MEMBERS = [
  {
    id: 'ada',
    name: 'Ada',
    agent: 'claude' as const,
    approval: 'auto' as const,
    role: 'Leads the task and hands work to the others.',
  },
  {
    id: 'linus',
    name: 'Linus',
    agent: 'codex' as const,
    approval: 'auto' as const,
    role: 'Implements the plan in small, tested commits.',
    avatar: { kind: 'emoji' as const, value: '🐧' },
  },
];

function Page(): React.JSX.Element {
  const [tab, setTab] = useState<TeamTab>('team');
  const [query, setQuery] = useState('');
  return (
    <div className="h-[760px] bg-background">
      <TeamPage
        title="Dev Team"
        saveState={<SaveState state="saved" />}
        onBack={() => {}}
        headerActions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Change with chat">
              <MessagesSquare />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Team actions">
              <MoreHorizontal />
            </Button>
          </>
        }
        summary={
          <TeamHero
            name="Dev Team"
            description="Plans a change, builds it and reviews it."
            people={MEMBERS.map((member) => ({ key: member.id, ...member }))}
            memberCount={2}
            stageCount={2}
            figures={UNMEASURED_FIGURES}
          />
        }
        tab={tab}
        onTab={setTab}
        memoryCount={null}
        teamTab={
          <div className="flex flex-col gap-10">
            <SettingsGroup title="Members" count={MEMBERS.length}>
              <SettingsList className="overflow-hidden">
                {MEMBERS.map((member) => (
                  <MemberRow
                    key={member.id}
                    label={`Open ${member.name}`}
                    onOpen={() => {}}
                    avatar={
                      <MemberAvatar
                        name={member.name}
                        avatar={member.avatar}
                        colorKey={member.id}
                        size={28}
                      />
                    }
                    name={member.name}
                    role={member.role}
                    meta={member.agent}
                  />
                ))}
              </SettingsList>
            </SettingsGroup>
            <TeamSection title="Stages · 2" hint="The steps every run walks.">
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
            </TeamSection>
          </div>
        }
        memoryTab={<TeamMemoryTab query={query} onQueryChange={setQuery} />}
        statsTab={
          <TeamStatsTab
            stats={null}
            loading={false}
            error={null}
            memberOf={() => null}
          />
        }
      />
    </div>
  );
}

const meta = {
  title: 'Teams/TeamPage',
  component: TeamPage,
  args: {
    title: 'Dev Team',
    onBack: () => {},
    headerActions: null,
    summary: null,
    tab: 'team',
    onTab: () => {},
    memoryCount: null,
    teamTab: null,
    memoryTab: null,
    statsTab: null,
  },
} satisfies Meta<typeof TeamPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { render: () => <Page /> };
