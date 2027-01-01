import type { Meta, StoryObj } from '@storybook/react-vite';

import { StateGrid, ThemePair } from '../__stories__/sheet';
import { type MarkState, StateGlyph } from './state-mark';

const STATES: readonly MarkState[] = [
  'working',
  'needs-you',
  'completed',
  'failed',
  'stopped',
];

const meta = {
  title: 'Components/StateGlyph',
  component: StateGlyph,
  args: { state: 'working' },
  argTypes: {
    state: { control: 'select', options: STATES },
  },
} satisfies Meta<typeof StateGlyph>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const AllStates: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['Glyph']}
        rows={STATES.map((state) => ({
          label: state,
          cells: [<StateGlyph state={state} />],
        }))}
      />
    </ThemePair>
  ),
};
