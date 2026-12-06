import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { AttentionBar } from './attention-bar';
import { StatusDot } from './status-dot';

const meta = {
  title: 'Components/AttentionBar',
  component: AttentionBar,
  args: {},
} satisfies Meta<typeof AttentionBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  decorators: [
    (story) => (
      <div className="relative w-80 rounded-card bg-card p-3">{story()}</div>
    ),
  ],
};

export const Violet: Story = {
  args: { tone: 'violet', inset: 'card' },
  render: (args) => (
    <ThemePair>
      <div className="relative flex w-80 flex-col gap-1 rounded-card bg-card p-4">
        <AttentionBar {...args} />
        <p className="text-sm text-foreground">Next step · 1 of 3</p>
        <p className="text-xs text-muted-foreground">Pin a thread</p>
      </div>
    </ThemePair>
  ),
};

export const Destructive: Story = {
  args: { tone: 'destructive', inset: 'card' },
  render: (args) => (
    <ThemePair>
      <div className="relative flex w-80 flex-col gap-1 rounded-card bg-destructive-soft p-4">
        <AttentionBar {...args} />
        <p className="text-sm text-foreground">Sample folder</p>
        <p className="text-xs text-muted-foreground">Not removed</p>
      </div>
    </ThemePair>
  ),
};

export const OnRowAndCard: Story = {
  render: () => (
    <ThemePair>
      <div className="flex w-80 flex-col gap-3">
        <div className="relative flex h-11 items-center gap-3 rounded-card bg-card py-2 pl-4 pr-3">
          <AttentionBar />
          <span className="text-sm text-foreground">cursor</span>
          <span className="text-xs text-hint">2026.11.22</span>
          <span className="ml-auto flex items-center gap-2">
            <StatusDot tone="warn" word="Not signed in" />
          </span>
        </div>
        <div className="relative rounded-card bg-card p-4">
          <AttentionBar inset="card" />
          <p className="text-sm text-foreground">Checkout totals are rounded</p>
          <p className="text-xs text-muted-foreground">waiting for review</p>
        </div>
      </div>
    </ThemePair>
  ),
};
