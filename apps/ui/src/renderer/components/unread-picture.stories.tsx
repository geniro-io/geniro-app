import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { SilentMachineContext } from './stored-on';
import { UnreadPicture } from './unread-picture';

const meta = {
  title: 'Components/UnreadPicture',
  component: UnreadPicture,
  args: {
    what: 'The attached picture',
    busy: false,
    onRetry: () => undefined,
    className: 'size-14 rounded-lg',
  },
} satisfies Meta<typeof UnreadPicture>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Sheet: Story = {
  render: (args) => (
    <ThemePair surface="page" className="w-[420px]">
      <div className="flex items-start gap-[12px] p-[16px]">
        <UnreadPicture {...args} />
        <UnreadPicture {...args} busy />
        <UnreadPicture {...args} className="h-[98px] w-[156px] rounded-lg">
          <span>Could not be read</span>
        </UnreadPicture>
        <UnreadPicture {...args} iconOnly className="size-6 rounded-md" />
      </div>
      <SilentMachineContext.Provider value="Dev server">
        <div className="flex items-start gap-[12px] px-[16px] pb-[16px]">
          <UnreadPicture {...args} className="h-14 rounded-lg" />
          <UnreadPicture {...args} className="h-[98px] w-[156px] rounded-lg" />
          <UnreadPicture {...args} iconOnly className="size-6 rounded-md" />
        </div>
      </SilentMachineContext.Provider>
      <div className="px-[16px] pb-[16px]">
        <UnreadPicture
          {...args}
          quiet
          className="h-[160px] w-full rounded-lg border border-border">
          <span>Could not read /tmp/shots/checkout.png</span>
        </UnreadPicture>
      </div>
    </ThemePair>
  ),
};
