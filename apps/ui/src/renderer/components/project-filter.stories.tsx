import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { ProjectFilter } from './project-filter';

const PROJECTS = [
  { id: 'web', name: 'acme-web' },
  { id: 'api', name: 'acme-api' },
  { id: 'long', name: 'acme-platform-and-everything-around-it' },
];

function Demo(): React.JSX.Element {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <ProjectFilter
      projects={PROJECTS}
      picked={PROJECTS.find(({ id }) => id === chosen) ?? null}
      onChoose={setChosen}
    />
  );
}

const meta = {
  title: 'Components/ProjectFilter',
  component: ProjectFilter,
  args: { projects: PROJECTS, picked: null, onChoose: () => {} },
} satisfies Meta<typeof ProjectFilter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <Demo />,
};

/** Every project and one picked, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex items-center gap-[12px]">
        <ProjectFilter projects={PROJECTS} picked={null} onChoose={() => {}} />
        <ProjectFilter
          projects={PROJECTS}
          picked={PROJECTS[2]!}
          onChoose={() => {}}
        />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <Demo />
      </PhoneWidth>
    </ThemePair>
  ),
};
