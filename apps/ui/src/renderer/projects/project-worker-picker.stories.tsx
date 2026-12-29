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

const TEAMS = [{ slug: 'release-crew', name: 'Release crew', memberCount: 3 }];

function PickerDemo({
  worker = { teamSlug: null, agentId: null },
  look = 'change',
}: {
  worker?: ProjectWorkerPatch;
  look?: 'chip' | 'change';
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
          row={<span className="font-medium">Ada</span>}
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
    look: 'change',
  },
} satisfies Meta<typeof PickerDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nobody set: a whole row says what to do, in the attention colour. */
export const Nobody: Story = {};

export const ATeam: Story = {
  args: {
    worker: { teamSlug: 'release-crew', agentId: null },
  },
};

export const AnAgent: Story = {
  args: { worker: { teamSlug: null, agentId: 'ada' } },
};

/** The New project form wears a chip. */
export const Chip: Story = { args: { look: 'chip' } };
