import type { Meta, StoryObj } from '@storybook/react-vite';

import { DeviceCodePanel } from './device-code-panel';

const meta = {
  title: 'Components/DeviceCodePanel',
  component: DeviceCodePanel,
  args: {
    site: 'GitHub',
    note: 'Enter this code on GitHub. It asks which account to use.',
    code: 'WDJB-MJHT',
    url: 'https://github.com/login/device',
    status: 'Waiting for GitHub…',
    onCancel: () => undefined,
  },
  decorators: [
    (story) => <div className="max-w-[560px] bg-card p-[14px]">{story()}</div>,
  ],
} satisfies Meta<typeof DeviceCodePanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const AskingForTheCode: Story = {
  args: { code: null, url: null, status: 'Asking GitHub for a code…' },
};

export const Finishing: Story = {
  args: { finishing: true, status: 'Signed in. Reading your accounts…' },
};

export const LongServerName: Story = {
  args: {
    site: 'gitlab.platform-engineering.example-company.com',
    note: 'Enter this code on gitlab.platform-engineering.example-company.com.',
    status: 'Waiting for gitlab.platform-engineering.example-company.com…',
  },
};
