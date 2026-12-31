import type { Meta, StoryObj } from '@storybook/react-vite';
import { Bot, Globe, MessageCircleQuestion } from 'lucide-react';
import { useState } from 'react';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { GroupBar } from './group-bar';
import { Switch } from './ui/switch';

const icon = 'size-[15px] shrink-0';

function Bars(): React.JSX.Element {
  const [folded, setFolded] = useState(false);
  const [on, setOn] = useState(true);
  return (
    <div className="flex flex-col gap-[4px]">
      <GroupBar
        label="Every project"
        icon={<Globe aria-hidden className={icon} />}
        count={6}
        folded={folded}
        onFold={setFolded}
      />
      <GroupBar
        label="Needs you"
        attention
        icon={
          <MessageCircleQuestion
            aria-hidden
            className="size-[15px] shrink-0 text-attention"
          />
        }
        count={1}
        folded={folded}
        onFold={setFolded}
      />
      <GroupBar
        label="From your Claude account"
        shortLabel="Claude account"
        icon={<Bot aria-hidden className={icon} />}
        count="3 of 8"
        help="What this account brings."
        folded={folded}
        onFold={setFolded}>
        <span className="text-[12.5px] text-muted-foreground">All of them</span>
        <Switch aria-label="All of them" checked={on} onCheckedChange={setOn} />
      </GroupBar>
    </div>
  );
}

const meta = {
  title: 'Components/GroupBar',
  component: GroupBar,
  args: { label: 'Every project', folded: false, onFold: () => undefined },
} satisfies Meta<typeof GroupBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[680px]">
        <Bars />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <PhoneWidth>
      <Bars />
    </PhoneWidth>
  ),
};
