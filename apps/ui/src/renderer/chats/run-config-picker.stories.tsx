import type { Meta, StoryObj } from '@storybook/react-vite';

import type { RunConfig } from '../../shared/contracts';
import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { AgentIdentityContext } from '../agent-identity';
import { SavedConfigurations } from './run-config-picker';
import type { WhereProject } from './where-pill';

const CONFIGS: RunConfig[] = [
  {
    id: 'c1',
    name: 'Atlas · main',
    cwd: '/Users/me/code/atlas-web',
    branch: 'main',
    target: 'team:dev-team',
    model: null,
    effort: null,
    contextWindow: null,
    modelParameters: {},
    approval: null,
    configDir: null,
    projectId: 'p-atlas',
  },
  {
    id: 'c2',
    name: 'Atlas · release',
    cwd: '/Users/me/code/atlas-web',
    branch: 'release/4.12',
    target: 'claude',
    model: null,
    effort: null,
    contextWindow: null,
    modelParameters: {},
    approval: null,
    configDir: null,
    projectId: 'p-atlas',
  },
  {
    id: 'c3',
    name: 'Geniro app · main',
    cwd: '/Users/me/code/geniro-app',
    branch: null,
    target: 'codex',
    model: null,
    effort: null,
    contextWindow: null,
    modelParameters: {},
    approval: null,
    configDir: null,
    projectId: 'p-geniro',
  },
];

const PROJECTS: WhereProject[] = [
  {
    id: 'p-atlas',
    name: 'Atlas',
    folder: '/Users/me/code/atlas-web',
    color: 'blue',
  },
  {
    id: 'p-geniro',
    name: 'Geniro app',
    folder: '/Users/me/code/geniro-app',
    color: 'purple',
  },
];

const TEAMS = [{ slug: 'dev-team', name: 'Dev Team', memberCount: 4 }];

function Demo(): React.JSX.Element {
  return (
    <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
      <div className="w-[640px] bg-background p-3 text-foreground">
        <SavedConfigurations
          configs={CONFIGS}
          teams={TEAMS}
          colorOf={(projectId) =>
            PROJECTS.find((project) => project.id === projectId)?.color
          }
          onApply={() => undefined}
          onManage={() => undefined}
        />
      </div>
    </AgentIdentityContext.Provider>
  );
}

const meta = {
  title: 'Chats/SavedConfigurations',
  component: Demo,
  args: {},
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Three cards with their project colour, and All configurations at the right. */
export const Cards: Story = {};
