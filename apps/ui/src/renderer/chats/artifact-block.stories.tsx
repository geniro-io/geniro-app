import type { Meta, StoryObj } from '@storybook/react-vite';

import { ANNOUNCING_PAGE_URL } from './__fixtures__/announcing-page';
import { ArtifactCard } from './artifact-block';
import { ArtifactUrlContext } from './published-artifact';

const meta = {
  title: 'Chats/ArtifactCard',
  component: ArtifactCard,
  args: {
    artifact: {
      artifactId: 'login-redirect',
      version: 2,
      title: 'Login redirect — two fixes compared',
      summary:
        'Both fixes side by side: what changes, what can break, how to test each.',
      key: 'k'.repeat(64),
    },
  },
  decorators: [
    (story) => (
      <ArtifactUrlContext.Provider value={() => ANNOUNCING_PAGE_URL}>
        <div className="w-[760px] bg-background p-4">{story()}</div>
      </ArtifactUrlContext.Provider>
    ),
  ],
} satisfies Meta<typeof ArtifactCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reference: Story = {};

export const Superseded: Story = {
  args: { latest: false },
};

export const WithAnswers: Story = {
  args: {
    artifact: {
      ...meta.args.artifact,
      updatedAt: '2026-11-30T15:12:00',
    },
    answersSaved: 2,
  },
};

export const SharedCompact: Story = {
  args: {
    artifact: {
      artifactId: 'migration-plan',
      version: 3,
      title: 'Migration plan',
      summary: null,
      key: 'k'.repeat(64),
    },
    shared: true,
    compact: true,
  },
};
