import type { Meta, StoryObj } from '@storybook/react-vite';

import type { WhereProject } from '../chats/where-pill';
import { createLiveValue } from '../components/live-value';
import type { DaemonApis } from '../daemon-api';
import { EMPTY_INBOX, type InboxView } from './inbox-store';
import { ManagerProjects } from './manager-projects';

const project = (id: string, color: WhereProject['color']): WhereProject => ({
  id,
  name: id,
  folder: `/code/${id}`,
  color,
});

const meta: Meta<typeof ManagerProjects> = {
  title: 'Command center/ManagerProjects',
  component: ManagerProjects,
  args: {
    apis: { projects: {} } as DaemonApis,
    view: createLiveValue<InboxView>({
      ...EMPTY_INBOX,
      projectWaits: { 'acme-web': 2, 'acme-api': 1 },
    }),
    projects: [
      project('acme-web', 'orange'),
      project('acme-api', 'teal'),
      project(
        'a-project-whose-name-is-longer-than-the-menu-is-wide',
        undefined,
      ),
    ],
    active: true,
    onOpenThread: () => undefined,
  },
  decorators: [
    (story) => (
      <div className="flex h-[240px] w-[340px] items-start justify-end">
        {story()}
      </div>
    ),
  ],
  play: ({ canvasElement }) => {
    canvasElement
      .querySelector<HTMLButtonElement>('[data-slot="manager-projects"]')
      ?.click();
  },
};

export default meta;

type Story = StoryObj<typeof ManagerProjects>;

export const Open: Story = {};

export const OpenDark: Story = { globals: { theme: 'dark' } };
