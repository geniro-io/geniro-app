import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { FigureBlock } from './figure-block';
import { SegmentedControl } from './ui/segmented-control';

const meta = {
  title: 'Components/FigureBlock',
  component: FigureBlock,
  args: {
    title: 'Spend',
    hint: 'per day · Oct 31 – Nov 29',
    children: <div className="h-[120px] rounded-md bg-accent" />,
  },
} satisfies Meta<typeof FigureBlock>;

export default meta;
type Story = StoryObj<typeof meta>;

export const States: Story = {
  render: (args) => (
    <ThemePair surface="page">
      <div className="flex w-[520px] flex-col gap-[12px]">
        <FigureBlock {...args} />
        <FigureBlock
          {...args}
          title="Where it went"
          hint={undefined}
          control={
            <SegmentedControl
              ariaLabel="Dimension"
              options={[
                { id: 'agent', label: 'Agent' },
                { id: 'model', label: 'Model' },
              ]}
              value="agent"
              onSelect={() => undefined}
            />
          }
        />
      </div>
    </ThemePair>
  ),
};
