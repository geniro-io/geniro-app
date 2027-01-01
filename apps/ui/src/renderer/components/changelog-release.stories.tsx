import type { Meta, StoryObj } from '@storybook/react-vite';

import { ChangelogEntryLine, ChangelogKindHeading } from './changelog-release';

const meta = {
  title: 'Components/ChangelogEntryLine',
  component: ChangelogEntryLine,
  args: {
    kind: 'new',
    entry: {
      text: '**What’s new:** after an update, Geniro shows what changed since the version you last saw',
      description:
        'The first launch after an update opens a short note with every new feature since the version you had before.',
    },
  },
  decorators: [(story) => <ul className="max-w-2xl">{story()}</ul>],
} satisfies Meta<typeof ChangelogEntryLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const QuietMarker: Story = {
  args: {
    kind: 'fixed',
    marker: 'quiet',
    entry: { text: 'Keep the `context` readout answering' },
  },
};

export const KindHeadings: Story = {
  render: () => (
    <li className="flex flex-col gap-2">
      <ChangelogKindHeading kind="new" />
      <ChangelogKindHeading kind="improved" />
      <ChangelogKindHeading kind="fixed" />
      <ChangelogKindHeading kind="internal" />
    </li>
  ),
};
