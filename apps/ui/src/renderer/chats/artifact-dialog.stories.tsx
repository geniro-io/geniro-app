import type { Meta, StoryObj } from '@storybook/react-vite';
import { Download } from 'lucide-react';

import { Button } from '../components/ui/button';
import { ArtifactDialog } from './artifact-dialog';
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
  read: () => Promise.resolve({ choice: 'second', note: 'keep the redirect' }),
  save: (_artifactId, changes) => Promise.resolve(changes),
  subscribe: () => () => undefined,
};

const meta = {
  title: 'Chats/ArtifactDialog',
  component: ArtifactDialog,
  args: {
    artifact: ARTIFACT,
    open: true,
    onClose: () => undefined,
    action: (
      <Button variant="outline" size="sm">
        <Download className="size-3.5" aria-hidden />
        Save
      </Button>
    ),
  },
  decorators: [
    (story) => (
      <ArtifactUrlContext.Provider value={() => 'about:blank'}>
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
