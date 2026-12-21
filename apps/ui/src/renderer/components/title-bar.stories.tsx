import type { Meta, StoryObj } from '@storybook/react-vite';

import { WaitingStatus } from '../chats/waiting-status';
import type { FooterUpdate } from '../updates/update-status';
import { TitleBar } from './title-bar';

const NO_UPDATE: FooterUpdate = { kind: 'none' };
const UPDATE_AVAILABLE: FooterUpdate = {
  kind: 'install',
  label: 'Update 1.49.0',
  title: 'Update to Geniro 1.49.0',
};
const DOWNLOADING: FooterUpdate = {
  kind: 'progress',
  label: 'Updating 42%',
  title: 'Downloading Geniro 1.49.0…',
  fraction: 0.42,
};
const READY: FooterUpdate = {
  kind: 'restart',
  label: 'Restart to update',
  title: 'Geniro 1.48.5 is ready — restart to use it.',
};
const FAILED: FooterUpdate = {
  kind: 'error',
  label: 'Update failed · Retry',
  title: 'The download failed: it made no progress for 3 minutes.',
};

const meta = {
  title: 'Components/TitleBar',
  component: TitleBar,
  args: {
    onOpenSearch: () => undefined,
    update: NO_UPDATE,
  },
  decorators: [
    (story) => (
      <div className="w-[1280px] overflow-hidden rounded-lg border border-border">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof TitleBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const ThreeNeedYou: Story = {
  args: {
    update: UPDATE_AVAILABLE,
    onInstallUpdate: () => undefined,
    waiting: (
      <WaitingStatus
        readings={[
          { runId: 'a', state: 'asking', since: '2026-11-30T08:00:00Z' },
          { runId: 'b', state: 'asking', since: '2026-11-30T08:01:00Z' },
          { runId: 'c', state: 'unseen', since: '2026-11-30T08:02:00Z' },
        ]}
        onJump={() => undefined}
      />
    ),
  },
};

/** A 700px window with 29 threads waiting: the search field gives way to the cluster instead of running under it. */
export const NarrowWindow: Story = {
  args: {
    waiting: (
      <WaitingStatus
        readings={Array.from({ length: 29 }, (_, at) => ({
          runId: `run-${at}`,
          state: 'asking' as const,
          since: '2026-11-30T08:00:00Z',
        }))}
        onJump={() => undefined}
      />
    ),
  },
  decorators: [(story) => <div className="w-[700px]">{story()}</div>],
};

export const NoDaemonYet: Story = {
  args: { onOpenSearch: undefined },
};

export const UpdateAvailable: Story = {
  args: { update: UPDATE_AVAILABLE, onInstallUpdate: () => undefined },
};

export const Downloading: Story = {
  args: { update: DOWNLOADING },
};

export const ReadyToRestart: Story = {
  args: { update: READY, onRelaunchUpdate: () => undefined },
};

export const UpdateFailed: Story = {
  args: { update: FAILED, onInstallUpdate: () => undefined },
};
