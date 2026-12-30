import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import {
  type Guide,
  GuideScene,
  GuideSent,
  GuideSpot,
  GuideTyped,
} from './guide-scene';

const GUIDE: Guide = {
  screens: {
    chat: (
      <div className="flex h-full flex-col gap-[8px] p-[12px]">
        <GuideSent>Hello</GuideSent>
        <div className="mt-auto flex gap-[6px]">
          <GuideSpot
            name="field"
            className="h-[24px] flex-1 rounded-md border border-border-strong bg-card px-[8px]">
            <GuideTyped>Hello</GuideTyped>
          </GuideSpot>
          <GuideSpot
            name="send"
            className="h-[24px] rounded-md bg-primary px-[8px] text-primary-foreground">
            Send
          </GuideSpot>
        </div>
      </div>
    ),
    done: (
      <div className="m-auto">
        <GuideSpot name="ok" className="rounded-md bg-accent px-[8px]">
          Done
        </GuideSpot>
      </div>
    ),
  },
  steps: [
    { screen: 'chat', spot: 'field', caption: 'Write a word', act: 'type' },
    { screen: 'chat', spot: 'send', caption: 'Send it', act: 'send' },
    { screen: 'done', spot: 'ok', caption: 'That is all' },
  ],
};

const meta = {
  title: 'Components/GuideScene',
  component: GuideScene,
  args: { guide: GUIDE, label: 'Send a message', cue: 'start' },
} satisfies Meta<typeof GuideScene>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => (
    <div className="w-[280px]">
      <GuideScene {...args} />
    </div>
  ),
};

/** Both themes, at rest. */
export const Sheet: Story = {
  render: (args) => (
    <ThemePair>
      <div className="w-[270px]">
        <GuideScene {...args} cue={null} />
      </div>
    </ThemePair>
  ),
};
