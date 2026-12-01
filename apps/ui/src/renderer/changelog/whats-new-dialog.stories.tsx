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
    since: '1.349.4',
    current: '1.350.1',
    onClose: () => undefined,
    onOpenFullChangelog: () => undefined,
  },
} satisfies Meta<typeof WhatsNewDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** After an update: the range on top, every change in it, newest first. */
export const AfterUpdate: Story = {};

/** The first version a profile sees: no range, only this version's notes. */
export const FirstVersion: Story = {
  args: {
    since: null,
    releases: RELEASES.slice(0, 1),
  },
};
