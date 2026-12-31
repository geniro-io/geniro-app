import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import type { SetupTask } from './setup-task-list';
import { SetupTasks } from './setup-tasks';

const run = (): void => undefined;

const BACKUPS: SetupTask = {
  key: 'connections',
  level: 'warning',
  title: 'Backups need sign-in',
  lines: [
    { key: 'work', name: 'Work', color: 'green', detail: 'sentry' },
    {
      key: 'home',
      name: 'Home',
      color: 'blue',
      detail: '8 connections',
      counted: true,
    },
  ],
  note: 'Works now. Needed only when a limit is hit.',
  fix: { label: 'Show', run },
};

const LONG: SetupTask = {
  ...BACKUPS,
  title: 'Sign-in needed',
  lines: [
    {
      key: 'long',
      name: 'Company workspace for the platform team, Europe',
      color: 'green',
      detail: '12 connections',
      counted: true,
    },
    {
      key: 'home',
      name: 'Home',
      color: 'blue',
      detail: 'claude.ai Google Calendar',
    },
    ...['a', 'b', 'c', 'd'].map((key) => ({ key, name: key })),
  ],
  note: 'It works without them until you sign in.',
};

const BLOCKED: SetupTask = {
  key: 'folder',
  level: 'error',
  title: 'Its account folder is gone',
  lines: [{ key: 'home', name: 'Home', color: 'blue' }],
  note: 'It can’t run until this is fixed.',
  fix: { label: 'Choose account', run },
};

const meta = {
  title: 'Teams/SetupTasks',
  component: SetupTasks,
  args: { tasks: [BACKUPS] },
} satisfies Meta<typeof SetupTasks>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Backups: Story = {};
export const Blocked: Story = { args: { tasks: [BLOCKED, BACKUPS] } };
export const Themes: Story = {
  render: () => (
    <ThemePair>
      <div className="flex w-[340px] flex-col gap-[16px]">
        <SetupTasks tasks={[BACKUPS]} />
        <SetupTasks tasks={[BLOCKED, LONG]} />
      </div>
    </ThemePair>
  ),
};
export const Phone: Story = {
  render: () => (
    <PhoneWidth>
      <SetupTasks tasks={[BLOCKED, LONG]} />
    </PhoneWidth>
  ),
};
