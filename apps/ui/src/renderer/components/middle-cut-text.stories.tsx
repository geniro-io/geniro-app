import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { MiddleCutText } from './middle-cut-text';

const meta = {
  title: 'Components/MiddleCutText',
  component: MiddleCutText,
  args: { text: 'src/gateway' },
} satisfies Meta<typeof MiddleCutText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page" className="w-[260px]">
      <div className="flex flex-col gap-2 text-[12.5px]">
        <MiddleCutText text="src/gateway" />
        <MiddleCutText text="/Users/ada/work/shop/apps/ui/src/renderer/chats/gateway" />
        <MiddleCutText text="feat/saved-searches-on-the-orders-page-for-field-teams" />
      </div>
    </ThemePair>
  ),
};
