import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { Confetti, RewardBurst } from './reward';
import { Button } from './ui/button';

function Rewards(): React.JSX.Element {
  const [played, setPlayed] = useState(0);
  return (
    <div className="flex w-[280px] flex-col gap-[12px]">
      <div className="relative flex h-[160px] items-center justify-center rounded-card border border-border">
        <span
          key={played}
          className="relative size-[22px] rounded-full bg-success">
          <RewardBurst />
        </span>
        <Confetti key={`confetti-${played}`} />
      </div>
      <Button variant="secondary" onClick={() => setPlayed(played + 1)}>
        Play again
      </Button>
    </div>
  );
}

const meta = {
  title: 'Components/Reward',
  component: Rewards,
} satisfies Meta<typeof Rewards>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
