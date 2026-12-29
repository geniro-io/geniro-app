import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { aRegistryServer } from '../__fixtures__/mcp-registry';
import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { WorksIn, type WorksInProject } from './works-in';

const PROJECTS: readonly WorksInProject[] = [
  { id: 'p1', name: 'Atlas', color: 'blue', on: true, replaced: false },
  { id: 'p2', name: 'Billing', color: 'purple', on: false, replaced: false },
  { id: 'p3', name: 'Storefront', color: 'green', on: true, replaced: true },
  {
    id: 'p4',
    name: 'Customer support knowledge base',
    color: 'orange',
    on: true,
    replaced: false,
  },
  { id: 'p5', name: 'Docs site', color: 'pink', on: true, replaced: false },
  { id: 'p6', name: 'Mobile', color: 'teal', on: true, replaced: false },
  { id: 'p7', name: 'Infra', color: undefined, on: true, replaced: false },
];

function Block({ error = null }: { error?: string | null }): React.JSX.Element {
  const [projects, setProjects] = useState(PROJECTS);
  return (
    <WorksIn
      server={aRegistryServer({ id: 'global/tracker', name: 'tracker' })}
      projects={projects}
      error={error}
      onSwitch={(id, on) =>
        setProjects((held) =>
          held.map((project) =>
            project.id === id ? { ...project, on } : project,
          ),
        )
      }
    />
  );
}

const meta = {
  title: 'MCP/WorksIn',
  component: WorksIn,
  args: {
    server: aRegistryServer({ id: 'global/tracker', name: 'tracker' }),
    projects: PROJECTS,
    error: null,
    onSwitch: () => undefined,
  },
} satisfies Meta<typeof WorksIn>;

export default meta;
type Story = StoryObj<typeof meta>;

/** One project off, one with its own server of that name, and a seventh behind Show all. */
export const Default: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[440px]">
        <Block />
      </div>
    </ThemePair>
  ),
};

/** The daemon refused the last press. */
export const Refused: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[440px]">
        <Block error="The daemon did not answer." />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <PhoneWidth>
      <Block />
    </PhoneWidth>
  ),
};
