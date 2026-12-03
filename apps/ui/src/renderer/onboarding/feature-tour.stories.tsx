import type { Meta, StoryObj } from '@storybook/react-vite';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { AgentIdentityContext } from '../agent-identity';
import { FeatureTour } from './feature-tour';

const meta = {
  title: 'Onboarding/FeatureTour',
  component: FeatureTour,
  decorators: [(story) => <div className="max-w-[760px]">{story()}</div>],
} satisfies Meta<typeof FeatureTour>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The tour as onboarding's second step draws it, its agents named by their identities. */
export const Default: Story = {
  decorators: [
    (story) => (
      <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
        {story()}
      </AgentIdentityContext.Provider>
    ),
  ],
};

/** Before any agent is known: the agents line falls back to "Your coding agents". */
export const WithoutAgents: Story = {};
