import type { Meta, StoryObj } from '@storybook/react-vite';

import { inboxStoreOf } from '../__fixtures__/inbox-store';
import { WaitingStatus } from '../chats/waiting-status';
import type { FooterUpdate } from '../updates/update-status';
import { MenuToggle } from './nav-menu';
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
  title: 'Geniro 1.49.0 is ready.',
  version: '1.49.0',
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
    menu: <MenuToggle wide place="title-bar" onToggle={() => undefined} />,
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
        store={inboxStoreOf({
          counts: { needsYou: 3, questions: 2, decisions: 1 },
        })}
        onOpenThread={() => undefined}
        onOpenCard={() => undefined}
      />
    ),
  },
};

/** A 700px window with 29 threads waiting: the search field gives way to the cluster instead of running under it. */
export const NarrowWindow: Story = {
  args: {
    waiting: (
      <WaitingStatus
        store={inboxStoreOf({ counts: { needsYou: 29, questions: 29 } })}
        onOpenThread={() => undefined}
        onOpenCard={() => undefined}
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
