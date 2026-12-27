import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { CopiedNote } from './copied-note';

const meta = {
  title: 'Components/CopiedNote',
  component: CopiedNote,
  args: { text: 'Path copied' },
} satisfies Meta<typeof CopiedNote>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page">
      <div className="flex flex-col items-start gap-2">
        <CopiedNote text="Path copied" />
        <CopiedNote text="Path not copied" />
      </div>
    </ThemePair>
  ),
};
