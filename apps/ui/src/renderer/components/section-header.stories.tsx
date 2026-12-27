import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { PEOPLE_PAGE_COLUMN } from './page-header';
import { SectionHeader } from './section-header';
import { SideColumnToggle } from './side-column';
import { Button } from './ui/button';

const meta = {
  title: 'Components/SectionHeader',
  component: SectionHeader,
  args: {
    view: 'knowledge',
    column: PEOPLE_PAGE_COLUMN,
    actions: <Button type="button">New document</Button>,
  },
} satisfies Meta<typeof SectionHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sheet: Story = {
  render: (args) => (
    <ThemePair surface="page" className="w-[760px]">
      <SectionHeader {...args} />
    </ThemePair>
  ),
};

/** With its left column put away, the button that brings it back stands first. */
export const ColumnHidden: Story = {
  args: {
    view: 'tasks',
    lead: <SideColumnToggle column="tasks" hidden onChange={() => undefined} />,
  },
};

export const Phone: Story = {
  render: (args) => (
    <PhoneWidth>
      <SectionHeader {...args} actions={undefined} />
    </PhoneWidth>
  ),
};
