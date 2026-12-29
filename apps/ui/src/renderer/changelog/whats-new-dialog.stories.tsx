import type { Meta, StoryObj } from '@storybook/react-vite';

import type { ChangelogRelease } from '../../shared/changelog';
import { WhatsNewDialog } from './whats-new-dialog';

const RELEASES: ChangelogRelease[] = [
  {
    version: '1.350.1',
    date: '2026-11-24',
    sections: [
      {
        kind: 'fixed',
        entries: [
          {
            text: 'A question card shows a picture or text the agent attached to every answer once, instead of under each answer',
          },
        ],
      },
    ],
  },
  {
    version: '1.350.0',
    date: '2026-11-23',
    sections: [
      {
        kind: 'improved',
        entries: [
          {
            text: '**System chats:** analyses, team builder chats and project chats now open as ordinary chats in a System section at the bottom of the chat list',
          },
        ],
      },
      {
        kind: 'new',
        entries: [
          {
            text: '**Plugins:** blocks in a chat’s right panel that run a command you approved and show what it prints',
            description:
              'Ask an agent to make one — for example, the last prod deploys. Its command runs only once you approve it, and only in the folders you pick.',
          },
        ],
      },
    ],
  },
  {
    version: '1.349.4',
    date: '2026-11-22',
    sections: [
      {
        kind: 'fixed',
        entries: [
          {
            text: 'A team’s header timer keeps counting while a member works inside a call it is still answering',
          },
        ],
      },
    ],
  },
];

const meta = {
  title: 'Changelog/WhatsNewDialog',
  component: WhatsNewDialog,
  args: {
    open: true,
    releases: RELEASES,
    changes: 23,
    current: '1.350.1',
    onClose: () => undefined,
    onOpenFullChangelog: () => undefined,
  },
} satisfies Meta<typeof WhatsNewDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Releases without a note: the newest one's first change stands for the update. */
export const WithoutANote: Story = {};

/** A stable release with its note: the note's first highlight. */
export const WithReleaseNote: Story = {
  args: {
    current: '1.351.0',
    releases: [
      {
        version: '1.351.0',
        date: '2026-12-18',
        notes:
          'Pick how soon you get changes: stable releases, or a beta after every merge.\n\n## Highlights\n\n### Update channel\nSettings → General → Updates now offers **Stable** and **Beta**.\n\n## Fixed\n- An update never picks a beta on Stable',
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
          {
            kind: 'fixed',
            entries: [{ text: 'An update never picks a beta on Stable' }],
          },
        ],
      },
      ...RELEASES,
    ],
  },
};
