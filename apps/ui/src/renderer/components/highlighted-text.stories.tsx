import type { Meta, StoryObj } from '@storybook/react-vite';

import { HighlightedText } from './highlighted-text';

const meta = {
  title: 'Components/HighlightedText',
  component: HighlightedText,
  args: {
    text: 'The gateway keeps a bloom filter of the keys it has seen.',
    query: 'bloom gateway',
  },
} satisfies Meta<typeof HighlightedText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SeveralWords: Story = {};

export const NothingMatches: Story = { args: { query: 'redis' } };
