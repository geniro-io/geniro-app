import type { Meta, StoryObj } from '@storybook/react-vite';

import { ChangelogVersion } from './changelog-release';

const meta = {
  title: 'Components/ChangelogVersion',
  component: ChangelogVersion,
  args: {
    release: {
      version: '1.318.0',
      date: '2026-11-23',
      sections: [
        {
          kind: 'new',
          entries: [
            {
              text: '**What’s new:** after an update, Geniro shows what changed since the version you last saw',
              description:
                'The first launch after an update opens a short note with every new feature, improvement and fix since the version you had before.',
            },
            { text: 'Search the changelog from Settings' },
          ],
        },
        { kind: 'improved', entries: [{ text: 'Faster start of a team run' }] },
        {
          kind: 'fixed',
          entries: [
            {
              text: 'Keep the `context` readout answering while an agent works',
            },
          ],
        },
        {
          kind: 'internal',
          entries: [{ text: 'Move version parsing to one module' }],
        },
      ],
    },
    current: false,
  },
  decorators: [(story) => <div className="max-w-2xl">{story()}</div>],
} satisfies Meta<typeof ChangelogVersion>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A release with every kind of change. */
export const Default: Story = {};

/** The release the app is running, marked as current. */
export const Current: Story = { args: { current: true } };

/** Changes merged but not shipped in any release yet. */
export const Unreleased: Story = {
  args: {
    release: {
      version: null,
      date: null,
      sections: [
        {
          kind: 'fixed',
          entries: [{ text: 'A fix waiting for the next release' }],
        },
      ],
    },
  },
};

/** A stable release with its hand-written note above its changes. */
export const WithReleaseNote: Story = {
  args: {
    release: {
      version: '1.449.0',
      date: '2026-12-18',
      notes:
        'Pick how soon you get changes.\n\n## Highlights\n\n### Update channel\nSettings → General → Updates now offers **Stable** and **Beta**.',
      noteImages: [],
      sections: [
        {
          kind: 'new',
          entries: [
            {
              text: '**Updates:** pick the Stable or Beta channel',
              description: 'Beta gets every change as soon as it is merged.',
            },
          ],
        },
      ],
    },
  },
};

/** The Beta block's version: every change since the last stable. */
export const BetaBlock: Story = {
  args: {
    current: true,
    heading: 'Beta 1.449.1-beta.2',
    subheading: 'Changes since 1.449.0',
    release: {
      version: '1.449.1-beta.2',
      date: null,
      prerelease: true,
      sections: [
        { kind: 'fixed', entries: [{ text: 'A fix on the beta channel' }] },
      ],
    },
  },
};
