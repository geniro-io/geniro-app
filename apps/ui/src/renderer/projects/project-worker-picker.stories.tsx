import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aSavedAgent } from '../__fixtures__/saved-agents';
import { AgentIdentityContext } from '../agent-identity';
import {
  type ProjectWorkerPatch,
  ProjectWorkerPicker,
} from './project-worker-picker';

const AGENTS = [aSavedAgent('ada', { role: 'Plans the work' })];

const TEAMS = [
  { slug: 'release-crew', name: 'Release crew', memberCount: 3 },
  {
    slug: 'long',
    name: 'A team whose name is longer than the card it stands in, so it is cut',
    memberCount: 4,
  },
];

function PickerDemo({
  worker = { teamSlug: null, agentId: null },
  look = 'card',
  aside = null,
}: {
  worker?: ProjectWorkerPatch;
  look?: 'chip' | 'card';
  aside?: string | null;
}): React.JSX.Element {
  const [project, setProject] = useState(worker);
  return (
    <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
      <div className="h-[360px] w-[480px] bg-background p-3 text-foreground">
        <ProjectWorkerPicker
          project={project}
          agents={AGENTS}
          teams={TEAMS}
          look={look}
          aside={aside}
          onPick={setProject}
        />
      </div>
    </AgentIdentityContext.Provider>
  );
}

const meta = {
  title: 'Projects/ProjectWorkerPicker',
  component: PickerDemo,
  args: {
    worker: { teamSlug: null, agentId: null },
    look: 'card',
    aside: null,
  },
} satisfies Meta<typeof PickerDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nobody set: the card says what to do, in the attention colour. */
export const Nobody: Story = {};

export const ATeam: Story = {
  args: {
    worker: { teamSlug: 'release-crew', agentId: null },
    aside: 'Based on Review crew',
  },
};

export const AnAgent: Story = {
  args: { worker: { teamSlug: null, agentId: 'ada' } },
};

export const LongName: Story = {
  args: { worker: { teamSlug: 'long', agentId: null } },
};

/** The board's header wears a chip. */
export const Chip: Story = { args: { look: 'chip' } };
