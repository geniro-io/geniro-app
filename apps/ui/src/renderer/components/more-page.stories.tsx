import type { Meta, StoryObj } from '@storybook/react-vite';

import { MorePage } from './more-page';

const meta = {
  title: 'Components/MorePage',
  component: MorePage,
  args: { onNavigate: () => undefined },
  render: (args) => (
    <div className="h-[420px] w-[390px] border border-border">
      <MorePage {...args} />
    </div>
  ),
} satisfies Meta<typeof MorePage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const SettingsWaiting: Story = {
  args: {
    counts: { settings: 4 },
    details: {
      settings: '1 account needs sign-in · 3 waiting for your review',
    },
  },
};
