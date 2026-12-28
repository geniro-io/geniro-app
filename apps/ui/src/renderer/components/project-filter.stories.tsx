import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import type { ProfileColor } from '../../shared/contracts';
import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { ProjectFilter } from './project-filter';

const PROJECTS = [
  { id: 'web', name: 'acme-web' },
  { id: 'api', name: 'acme-api' },
  { id: 'long', name: 'acme-platform-and-everything-around-it' },
];
const COLORS: ReadonlyMap<string, ProfileColor> = new Map([
  ['web', 'purple'],
  ['api', 'blue'],
  ['long', 'orange'],
]);

function Demo({
  start = null,
  ...props
}: { start?: string | null } & Partial<
  React.ComponentProps<typeof ProjectFilter>
>): React.JSX.Element {
  const [chosen, setChosen] = useState(start);
  return (
    <ProjectFilter
      {...props}
      projects={PROJECTS}
      picked={PROJECTS.find(({ id }) => id === chosen) ?? null}
      onChoose={setChosen}
      colors={COLORS}
    />
  );
}

const meta = {
  title: 'Components/ProjectFilter',
  component: ProjectFilter,
  args: {
    projects: PROJECTS,
    picked: null,
    onChoose: () => {},
    colors: COLORS,
  },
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
        <Demo />
        <Demo start="long" />
      </div>
    </ThemePair>
  ),
};

/** The one choice of the Tasks section, with what waits elsewhere and the ways on. */
export const Named: Story = {
  render: () => (
    <ThemePair>
      <Demo
        start="web"
        variant="named"
        hintOf={({ id }) => (id === 'api' ? 'Waits for you' : undefined)}
        waits="Another project waits for you"
        actions={{ onOpenProject: () => {}, onNewProject: () => {} }}
      />
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <Demo />
        <Demo start="long" variant="named" />
      </PhoneWidth>
    </ThemePair>
  ),
};
