import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { SectionHeader } from './section-header';
import { Button } from './ui/button';

const meta = {
  title: 'Components/SectionHeader',
  component: SectionHeader,
  args: {
    view: 'knowledge',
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

/** With the section's menu put away, the button that brings it back stands first. */
export const MenuHidden: Story = {
  args: { view: 'tasks' },
  beforeEach: () => {
    localStorage.setItem('geniro:column-hidden:tasks-menu', '1');
    return () => localStorage.removeItem('geniro:column-hidden:tasks-menu');
  },
};

export const Phone: Story = {
  render: (args) => (
    <PhoneWidth>
      <SectionHeader {...args} actions={undefined} />
    </PhoneWidth>
  ),
};
