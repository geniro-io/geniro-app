import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { SideColumnToggle } from './side-column';

const meta = {
  title: 'Components/SideColumn',
  component: SideColumnToggle,
  args: { column: 'tasks-menu', hidden: false, onChange: () => undefined },
  render: (args) => {
    const [hidden, setHidden] = useState(args.hidden);
    return <SideColumnToggle {...args} hidden={hidden} onChange={setHidden} />;
  },
} satisfies Meta<typeof SideColumnToggle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Hidden: Story = { args: { hidden: true } };
