import type { Meta, StoryObj } from '@storybook/react-vite';

import type { FooterUpdate } from '../updates/update-status';
import { UpdateControl } from './update-control';

const meta = {
  title: 'Components/UpdateControl',
  component: UpdateControl,
  args: {
    update: {
      kind: 'install',
      label: 'Update 1.49.0',
      title: 'Update to Geniro 1.49.0',
    } satisfies FooterUpdate,
    onInstall: () => undefined,
    onRelaunch: () => undefined,
  },
} satisfies Meta<typeof UpdateControl>;

export default meta;
type Story = StoryObj<typeof meta>;

/** An offer this install can apply: a press starts the download. */
export const Playground: Story = {};

/** A download under way: its percentage and the small bar beside it. */
export const Progress: Story = {
  args: {
    update: {
      kind: 'progress',
      label: 'Updating 42%',
      title: 'Downloading Geniro 1.49.0…',
      fraction: 0.42,
    },
  },
};

/** A download that has not reported a chunk yet: the word, no percentage. */
export const Starting: Story = {
  args: {
    update: {
      kind: 'progress',
      label: 'Updating',
      title: 'Downloading Geniro 1.49.0…',
      fraction: null,
    },
  },
};

/** The swap is running: a word, no bar. */
export const Installing: Story = {
  args: {
    update: {
      kind: 'progress',
      label: 'Installing…',
      title: 'Installing Geniro 1.49.0…',
      fraction: null,
    },
  },
};

/** Installed and waiting: the one filled control; its card says what the restart does and has Restart now. */
export const Restart: Story = {
  args: {
    update: {
      kind: 'restart',
      label: 'Restart to update',
      title: 'Geniro 1.49.0 is ready.',
      version: '1.49.0',
    },
    countWorking: () => Promise.resolve(2),
  },
};

/** A failed install the user started: neutral words, a crimson glyph. */
export const Failed: Story = {
  args: {
    update: {
      kind: 'error',
      label: 'Update failed · Retry',
      title: 'The download failed: it made no progress for 3 minutes.',
    },
  },
};

/** An offer this install cannot apply: words only, never a dead button. */
export const Readout: Story = {
  args: {
    update: {
      kind: 'readout',
      label: '1.49.0 available',
      title: 'Update with: brew upgrade --cask geniro',
    },
  },
};
