import type { Meta, StoryObj } from '@storybook/react-vite';
import { Bot, GitBranch } from 'lucide-react';

import { PhoneWidth, ThemePair } from '../../__stories__/sheet';
import { Chip, ChipChevron } from './chip';
import { PaletteDot } from './palette-dot';

const meta = {
  title: 'Primitives/Chip',
  component: Chip,
  args: { children: 'Automatic' },
} satisfies Meta<typeof Chip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

function AgentChip(): React.JSX.Element {
  return (
    <Chip look="h" interactive tone="active">
      <Bot aria-hidden="true" />
      claude
      <span className="text-hint">· default model</span>
      <ChipChevron />
    </Chip>
  );
}

function WherePill(): React.JSX.Element {
  return (
    <Chip look="pill" interactive tone="active">
      <span className="text-hint">in</span>
      <PaletteDot color="blue" />
      Atlas
      <span className="text-hint">·</span>
      <GitBranch aria-hidden="true" />
      main
      <ChipChevron />
    </Chip>
  );
}

/** The four chip shapes of the composer, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-wrap items-center gap-2">
        <AgentChip />
        <WherePill />
        <Chip look="suggestion" interactive>
          Review the branch
        </Chip>
        <Chip>Automatic</Chip>
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <WherePill />
      </PhoneWidth>
    </ThemePair>
  ),
};
