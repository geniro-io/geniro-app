import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  ActiveHalfBar,
  HalfHead,
  HalvesDivider,
  HalvesStrip,
  SideDropZone,
} from './split-parts';

const nothing = (): void => undefined;

const meta = {
  title: 'Chats/SplitParts',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Heads: Story = {
  render: () => (
    <div className="grid w-[900px] grid-cols-2 bg-background">
      <div className="relative">
        <ActiveHalfBar />
        <HalfHead
          title="New chat"
          half={{ active: true, onClose: nothing }}
          onShowList={nothing}
        />
      </div>
      <div className="relative border-l border-border">
        <HalfHead
          title="A new chat with a name far too long for the half it stands in, cut before its close"
          half={{ active: false, onClose: nothing }}
        />
      </div>
    </div>
  ),
};

export const OneHalfWaits: Story = {
  render: () => (
    <div className="w-[520px] bg-background">
      <HalvesStrip
        halves={[
          { title: 'Fix the login', shown: true, asks: true, onShow: nothing },
          {
            title: 'Partial refunds on the order page of the web shop',
            shown: false,
            asks: true,
            onShow: nothing,
          },
        ]}
      />
    </div>
  ),
};

export const Divider: Story = {
  render: () => (
    <div className="grid h-[200px] w-[1000px] grid-cols-2 bg-background">
      <div />
      <HalvesDivider left={500} room={1000} onShare={nothing} />
    </div>
  ),
};

export const DropZone: Story = {
  render: () => (
    <div className="relative h-[300px] w-[900px] bg-background">
      <SideDropZone style={{}} onEnter={nothing} onDropChat={nothing} />
    </div>
  ),
};
