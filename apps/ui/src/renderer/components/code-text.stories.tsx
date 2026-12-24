import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { CodeText } from './code-text';

const SENTENCE =
  'This install has been switched. Switch back with `cursor-agent update --channel cursor`.';

const meta = {
  title: 'Components/CodeText',
  component: CodeText,
  args: { text: SENTENCE },
} satisfies Meta<typeof CodeText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const NarrowColumn: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[260px] text-[13px]">
        <CodeText text={SENTENCE} />
      </div>
      <div className="w-[260px] text-[13px]">
        <CodeText text="Could not read `/Users/someone/Library/Application-Support/Geniro/plugins/a-very-long-name.plugin.yaml`." />
      </div>
    </ThemePair>
  ),
};
