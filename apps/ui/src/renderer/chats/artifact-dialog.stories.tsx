import type { Meta, StoryObj } from '@storybook/react-vite';

import { ANNOUNCING_PAGE_URL } from './__fixtures__/announcing-page';
import { ArtifactDialog } from './artifact-dialog';
import type { ArtifactSaver } from './artifact-save';
import {
  ArtifactAnswersContext,
  type ArtifactAnswersStore,
  ArtifactUrlContext,
  type PublishedArtifact,
} from './published-artifact';

const ARTIFACT: PublishedArtifact = {
  artifactId: 'login-redirect',
  version: 2,
  title: 'Login redirect — two fixes compared',
  summary: null,
  key: 'story-key',
};

const ANSWERS: ArtifactAnswersStore = {
  runId: 'preview',
  read: () => Promise.resolve({ choice: 'second', note: 'keep the redirect' }),
  save: (_artifactId, changes) => Promise.resolve(changes),
  subscribe: () => () => undefined,
};

const SAVER: ArtifactSaver = {
  canSave: true,
  save: () => undefined,
  savingFrom: null,
  failure: null,
  dismiss: () => undefined,
};

const meta = {
  title: 'Chats/ArtifactDialog',
  component: ArtifactDialog,
  args: {
    artifact: ARTIFACT,
    open: true,
    onClose: () => undefined,
    saver: SAVER,
  },
  decorators: [
    (story) => (
      <ArtifactUrlContext.Provider value={() => ANNOUNCING_PAGE_URL}>
        <ArtifactAnswersContext.Provider value={ANSWERS}>
          <div className="h-[273px]">{story()}</div>
        </ArtifactAnswersContext.Provider>
      </ArtifactUrlContext.Provider>
    ),
  ],
} satisfies Meta<typeof ArtifactDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A page at its second version, with two answers saved on it. */
export const SavedAnswers: Story = {};

/** A first version has no version chip, and no answers read yet. */
export const FirstVersion: Story = {
  args: {
    artifact: { ...ARTIFACT, version: 1 },
  },
};

/** A save that could not reach the Mac: the reason under the header, with Try again. */
export const SaveFailed: Story = {
  args: {
    saver: {
      ...SAVER,
      failure: {
        message:
          "Couldn't download the page: Geniro's background service isn't answering. It usually comes back by itself; try again in a moment.",
        detail: 'TypeError: Failed to fetch',
        reason:
          "Geniro's background service isn't answering. It usually comes back by itself; try again in a moment.",
        source: null,
      },
    },
  },
};
