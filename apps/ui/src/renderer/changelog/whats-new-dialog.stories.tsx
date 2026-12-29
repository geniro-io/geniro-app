import type { Meta, StoryObj } from '@storybook/react-vite';

import type { ChangelogRelease } from '../../shared/changelog';
import { WhatsNewDialog } from './whats-new-dialog';

const picture = (width: number, height: number): string =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><circle cx="50%" cy="50%" r="80" fill="gray"/></svg>`)}`;

const PICTURE = picture(1600, 1000);
const NARROW_PICTURE = picture(780, 1120);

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

/** No release has a highlight: the small changes are listed. */
export const OnlySmallChanges: Story = {};

/** Every highlight of every missed release, the patch without one left out. */
export const EveryMissedRelease: Story = {
  args: {
    current: '1.351.0',
    releases: [
      {
        version: '1.351.0',
        date: '2026-12-18',
        notes: `Pick how soon you get changes.\n\n## Highlights\n\n### Update channel\nSettings → General → Updates now offers **Stable** and **Beta**.\n\n![A picture 16:10](${PICTURE})\n\n### A release note for every release\nAfter a stable update, What’s new opens with a note.\n\n![A narrow picture](${NARROW_PICTURE})\n\n## Fixed\n- An update never picks a beta on Stable`,
        noteImages: [PICTURE, NARROW_PICTURE],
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
      {
        version: '1.349.0',
        date: '2026-11-20',
        notes:
          '## Highlights\n\n### Linked files open inside Geniro\nClick a linked file and read it without leaving the chat.',
        noteImages: [],
        sections: [],
      },
    ],
  },
};
