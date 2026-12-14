import type { Meta, StoryObj } from '@storybook/react-vite';

import { StateGrid, ThemePair } from '../__stories__/sheet';
import { StatusDot } from './status-dot';

const meta = {
  title: 'Components/StatusDot',
  component: StatusDot,
  args: { tone: 'ok' },
  argTypes: {
    tone: {
      control: 'select',
      options: ['ok', 'info', 'warn', 'bad', 'unknown'],
    },
  },
} satisfies Meta<typeof StatusDot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Labelled: Story = { args: { tone: 'warn', label: 'needs setup' } };

const TONES = ['ok', 'info', 'warn', 'bad', 'unknown'] as const;
const WORDS = {
  ok: 'Ready',
  info: 'Working',
  warn: 'Not signed in',
  bad: 'Not installed',
  unknown: 'Update available',
} as const;

export const AllTones: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['Dot', 'Dot and word']}
        rows={TONES.map((tone) => ({
          label: tone,
          cells: [
            <StatusDot tone={tone} />,
            <StatusDot tone={tone} word={WORDS[tone]} />,
          ],
        }))}
      />
    </ThemePair>
  ),
};
