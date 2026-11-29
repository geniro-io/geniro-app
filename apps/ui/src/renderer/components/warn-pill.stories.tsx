import type { Meta, StoryObj } from '@storybook/react-vite';
import { TriangleAlert } from 'lucide-react';

import { StateGrid, ThemePair } from '../__stories__/sheet';
import { WarnPill } from './warn-pill';

const meta = {
  title: 'Components/WarnPill',
  component: WarnPill,
  args: { children: '3 need setup', tone: 'attention' },
  argTypes: {
    tone: { control: 'select', options: ['attention', 'destructive'] },
    asButton: { control: 'boolean' },
  },
} satisfies Meta<typeof WarnPill>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  args: { icon: <TriangleAlert className="size-3.5" /> },
};

const ICON = <TriangleAlert aria-hidden="true" className="size-3.5" />;

export const Tones: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['Static', 'Button']}
        rows={[
          {
            label: 'attention',
            cells: [
              <WarnPill tone="attention" icon={ICON}>
                2 need setup
              </WarnPill>,
              <WarnPill tone="attention" icon={ICON} asButton>
                2 need setup
              </WarnPill>,
            ],
          },
          {
            label: 'failure',
            cells: [
              <WarnPill tone="destructive" icon={ICON}>
                Sign-in failed
              </WarnPill>,
              <WarnPill tone="destructive" icon={ICON} asButton>
                Sign-in failed
              </WarnPill>,
            ],
          },
          {
            label: 'plain',
            cells: [
              <WarnPill tone="attention">Waiting for review</WarnPill>,
              <WarnPill tone="attention" asButton>
                Waiting for review
              </WarnPill>,
            ],
          },
        ]}
      />
    </ThemePair>
  ),
};
