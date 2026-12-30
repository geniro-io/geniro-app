import type { Meta, StoryObj } from '@storybook/react-vite';

import { StateGrid, ThemePair } from '../__stories__/sheet';
import { type SlotCell, slotCells } from './agent-slots';
import { SlotMeter } from './slot-meter';

const meta = {
  title: 'Components/SlotMeter',
  component: SlotMeter,
  args: { cells: slotCells(2, 3) },
} satisfies Meta<typeof SlotMeter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

const STATES: readonly { label: string; cells: readonly SlotCell[] }[] = [
  { label: 'all free', cells: slotCells(0, 3) },
  { label: 'some in use', cells: slotCells(2, 3) },
  { label: 'full', cells: slotCells(3, 3) },
  { label: 'over the limit', cells: slotCells(4, 3) },
  { label: 'with idle ones', cells: ['busy', 'idle', 'idle', 'free'] },
];

export const States: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['']}
        rows={STATES.map(({ label, cells }) => ({
          label,
          cells: [<SlotMeter cells={cells} className="w-[280px]" />],
        }))}
      />
    </ThemePair>
  ),
};
