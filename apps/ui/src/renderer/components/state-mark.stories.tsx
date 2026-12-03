import type { Meta, StoryObj } from '@storybook/react-vite';

import { StateGrid, ThemePair } from '../__stories__/sheet';
import { type MarkState, StateMark } from './state-mark';

const STATES: readonly MarkState[] = [
  'working',
  'needs-you',
  'completed',
  'failed',
  'stopped',
];

const meta = {
  title: 'Components/StateMark',
  component: StateMark,
  args: { state: 'working' },
  argTypes: {
    state: { control: 'select', options: STATES },
    glyphOnly: { control: 'boolean' },
  },
} satisfies Meta<typeof StateMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const AllStates: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['Glyph and word', 'Glyph only', 'Word overridden']}
        rows={STATES.map((state) => ({
          label: state,
          cells: [
            <StateMark state={state} />,
            <StateMark state={state} glyphOnly />,
            <StateMark state={state} label="in review" />,
          ],
        }))}
      />
    </ThemePair>
  ),
};
