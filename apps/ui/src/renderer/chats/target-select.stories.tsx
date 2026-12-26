import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aSavedAgent } from '../__fixtures__/saved-agents';
import { AgentIdentityContext } from '../agent-identity';
import { TargetSelect, type TargetTeam } from './target-select';

const AGENTS = [
  aSavedAgent('ada', { role: 'Plans the work and hands it out' }),
  aSavedAgent('grace', {
    name: 'Grace Hopper, the reviewer with a very long name that has to cut',
    role: 'Reviews changes and reports concrete bugs, risks and missing checks',
  }),
];

const TEAMS: TargetTeam[] = [
  {
    slug: 'release-crew',
    name: 'Release crew',
    memberCount: 3,
    description: 'Ships a release: scopes it, builds it and tags it.',
  },
  {
    slug: 'figures',
    name: 'Figures team with a name longer than the row it stands in',
    memberCount: 1,
  },
];

function TargetDemo({
  target = 'agent:ada',
  projectWorker = null,
  clis = true,
  nobody = false,
}: {
  target?: string;
  /** The project's own worker, offered on top of the list. */
  projectWorker?: string | null;
  clis?: boolean;
  nobody?: boolean;
}): React.JSX.Element {
  const [value, setValue] = useState(target);
  return (
    <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
      <div className="h-[420px] w-[620px] bg-background p-3 text-foreground">
        <TargetSelect
          value={value}
          agents={AGENTS}
          teams={TEAMS}
          projectId={null}
          projectDefault={
            projectWorker === null
              ? null
              : {
                  target: projectWorker,
                  label: 'Geniro default',
                  value: projectWorker,
                }
          }
          cliDetections={null}
          clis={clis}
          {...(nobody
            ? {
                nobody: {
                  label: 'Nobody',
                  note: 'You choose in every chat and on every card',
                },
              }
            : {})}
          aria-label="Who works"
          defaultOpen
          onChange={setValue}
        />
      </div>
    </AgentIdentityContext.Provider>
  );
}

const meta = {
  title: 'Chats/TargetSelect',
  component: TargetDemo,
  args: {
    target: 'agent:ada',
    projectWorker: null,
    clis: true,
    nobody: false,
  },
} satisfies Meta<typeof TargetDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Agents, teams and CLIs in one list, the chosen one previewed beside it. */
export const AgentChosen: Story = {};

/** The project's own worker stands above the rest. */
export const InsideAProject: Story = {
  args: { target: 'team:release-crew', projectWorker: 'team:release-crew' },
};

/** A project names only a team or an agent, so no CLI is offered, and nobody is a choice. */
export const ProjectsOwnWorker: Story = {
  args: { target: '', clis: false, nobody: true },
};
