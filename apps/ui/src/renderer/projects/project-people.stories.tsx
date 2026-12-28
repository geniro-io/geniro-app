import type { Meta, StoryObj } from '@storybook/react-vite';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aSavedAgent } from '../__fixtures__/saved-agents';
import { AgentIdentityContext } from '../agent-identity';
import { ProjectAgentPeople } from './project-people';

const AGENTS = [
  aSavedAgent('ada', { role: 'Plans the work and hands it out' }),
  aSavedAgent(
    'ada-geniro',
    { name: 'Ada', role: 'Plans the work, for Geniro only' },
    { basedOn: 'ada', projectId: 'p1' },
  ),
];

function Frame({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
      <div className="w-[640px] max-w-full bg-background p-3 text-foreground">
        {children}
      </div>
    </AgentIdentityContext.Provider>
  );
}

function AgentsDemo({ empty = false }: { empty?: boolean }): React.JSX.Element {
  return (
    <Frame>
      <ProjectAgentPeople
        label="Agents only here"
        agents={empty ? [] : [AGENTS[1]!]}
        allAgents={AGENTS}
        agentsApi={null}
        configProfiles={[]}
        onOpen={() => undefined}
        onAdd={() => undefined}
      />
    </Frame>
  );
}

const meta = {
  title: 'Projects/ProjectPeople',
  component: AgentsDemo,
  args: { empty: false },
} satisfies Meta<typeof AgentsDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OwnAgents: Story = {};

export const NoneYet: Story = { args: { empty: true } };
