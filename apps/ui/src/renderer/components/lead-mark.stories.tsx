import type { Meta, StoryObj } from '@storybook/react-vite';

import { LeadBadge, LeadTag } from './lead-mark';
import { MemberAvatar } from './member-avatar';

const meta = {
  title: 'Components/LeadMark',
  component: LeadTag,
} satisfies Meta<typeof LeadTag>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Tagged: Story = {};

export const Badged: Story = {
  render: () => (
    <span className="relative inline-flex">
      <MemberAvatar name="Mira" colorKey="mira" size={28} />
      <LeadBadge />
    </span>
  ),
};
