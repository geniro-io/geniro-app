import type { Meta, StoryObj } from '@storybook/react-vite';

import { CODEX_CLOUD, CURSOR_CLOUD } from '../__fixtures__/cloud-places';
import { AgentCloud } from './agent-cloud';

const meta = {
  title: 'Settings/AgentCloud',
  component: AgentCloud,
  args: {
    place: { ...CURSOR_CLOUD, hasKey: false },
    api: {
      setCloudKey: () => Promise.resolve({ enabled: true, places: [] }),
      removeCloudKey: () => Promise.resolve({ enabled: true, places: [] }),
    },
    sharedWith: [],
    guest: false,
  },
} satisfies Meta<typeof AgentCloud>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NoKey: Story = {};

/** The same key opens the cloud for another agent app. */
export const KeyAdded: Story = {
  args: { place: CURSOR_CLOUD, sharedWith: ['Grok'] },
};

/** A cloud behind the CLI's own sign-in takes no key. */
export const BySignIn: Story = { args: { place: CODEX_CLOUD } };

export const CannotRun: Story = {
  args: {
    place: { ...CODEX_CLOUD, unavailableReason: 'Sign in to Codex first' },
  },
};

/** On a paired phone the key is the Mac's to take. */
export const OnPhone: Story = { args: { place: CURSOR_CLOUD, guest: true } };
