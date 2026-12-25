import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import type { GitInfo } from '../../shared/contracts';
import { aProject } from '../__fixtures__/projects';
import { WherePill, type WhereProject } from './where-pill';

const PROJECTS: WhereProject[] = [
  aProject({
    id: 'p-atlas',
    name: 'Atlas',
    folder: '/Users/me/code/atlas-web',
  }),
  aProject({
    id: 'p-geniro',
    name: 'Geniro app',
    folder: '/Users/me/code/geniro-app',
  }),
];

const GIT: GitInfo = {
  isRepo: true,
  branch: 'main',
  branches: ['main', 'release/4.12', 'feat/pills'],
  worktrees: [],
  dirty: false,
  worktreeOf: null,
};

const RECENTS = [
  '/Users/me/code/atlas-web',
  '/Users/me/code/geniro-app',
  '/Users/me/code/price-crawler',
];

function WhereDemo({
  defaultOpen = false,
  initialProject = 'p-atlas',
  initialFolder = '/Users/me/code/atlas-web',
}: {
  defaultOpen?: boolean;
  initialProject?: string | null;
  initialFolder?: string;
}): React.JSX.Element {
  const [projectId, setProjectId] = useState<string | null>(initialProject);
  const [folder, setFolder] = useState<string | null>(initialFolder);
  return (
    <div className="h-[260px] w-[420px] bg-background p-3 text-foreground">
      <WherePill
        projects={PROJECTS}
        projectId={projectId}
        onProjectChange={setProjectId}
        folder={folder}
        recentFolders={RECENTS}
        onChooseFolder={setFolder}
        onBrowseFolder={() => undefined}
        git={GIT}
        onSwitchBranch={() => undefined}
        homeFolder="/Users/me"
        defaultOpen={defaultOpen}
      />
    </div>
  );
}

const meta = {
  title: 'Chats/WherePill',
  component: WhereDemo,
  args: { defaultOpen: false, initialProject: 'p-atlas' },
} satisfies Meta<typeof WhereDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The pill under "What are we building?": in ● Atlas · ⎇ main. */
export const Closed: Story = {};

/** The Project / Folder / Branch rows, with the Folder level open to the right of it. */
export const Open: Story = { args: { defaultOpen: true } };

/** A folder that is not the project's own is named beside it. */
export const AnotherFolder: Story = {
  args: { initialFolder: '/Users/me/code/price-crawler' },
};

/** No project applies: the pill names the folder instead. */
export const FolderOnly: Story = {
  args: { defaultOpen: true, initialProject: null },
};
