import type { Meta, StoryObj } from '@storybook/react-vite';
import { use } from 'react';

import { SectionPage } from './section-page';

const unread = new Promise<never>(() => {});
const Unread = (): React.ReactNode => use(unread);

const meta = {
  title: 'Components/SectionPage',
  component: SectionPage,
  args: { view: 'teams', children: <Unread /> },
  decorators: [
    (draw) => (
      <div className="flex h-[320px] flex-col bg-background text-foreground">
        {draw()}
      </div>
    ),
  ],
} satisfies Meta<typeof SectionPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The section's tabs are there before the page's own code is. */
export const StillReading: Story = {};
