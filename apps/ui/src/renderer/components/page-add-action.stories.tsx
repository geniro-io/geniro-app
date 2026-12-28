import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PageAddAction } from './page-add-action';

function InHeader({ disabled }: { disabled?: boolean }): React.JSX.Element {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <div className="relative h-[220px] max-w-[560px]">
      <div ref={setSlot} className="flex justify-end" />
      <PageAddAction
        slot={slot}
        label="New instruction"
        onPress={() => undefined}
        disabled={disabled ?? false}
      />
    </div>
  );
}

const meta = {
  title: 'Components/PageAddAction',
  component: PageAddAction,
  args: {
    slot: null,
    label: 'New instruction',
    onPress: () => undefined,
  },
  render: ({ disabled }) => <InHeader disabled={disabled} />,
} satisfies Meta<typeof PageAddAction>;

export default meta;
type Story = StoryObj<typeof meta>;

/** In the header's slot; below `sm` the pill over the corner. */
export const Playground: Story = {};

export const Disabled: Story = { args: { disabled: true } };
