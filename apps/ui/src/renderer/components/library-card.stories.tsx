import type { Meta, StoryObj } from '@storybook/react-vite';
import { Ellipsis, TriangleAlert, Zap } from 'lucide-react';

import { ThemePair } from '../__stories__/sheet';
import { LIBRARY_GRID_CLASS, LibraryCard } from './library-card';
import { AvatarStack } from './member-avatar';
import { Button } from './ui/button';
import { Tag } from './ui/tag';
import { WarnPill } from './warn-pill';

const PEOPLE = ['Mira', 'Kenji', 'Tess', 'Rae'].map((name) => ({
  key: name.toLowerCase(),
  name,
}));

function More(): React.JSX.Element {
  return (
    <Button type="button" variant="ghost" size="icon" aria-label="More">
      <Ellipsis />
    </Button>
  );
}

function Cards(): React.JSX.Element {
  return (
    <ul className={LIBRARY_GRID_CLASS}>
      <LibraryCard
        label="Open Dev Team"
        onOpen={() => {}}
        top={
          <AvatarStack people={PEOPLE} size={28} ringClassName="ring-card" />
        }
        menu={<More />}
        title="Dev Team"
        description="Manager, two engineers and a reviewer. Plans, builds, reviews and opens the pull request."
        footer="4 members · 7 stages · 38 runs"
        footerAside={<span>2h ago</span>}
      />
      <LibraryCard
        label="Open Docs pair"
        onOpen={() => {}}
        top={
          <AvatarStack
            people={PEOPLE.slice(0, 2)}
            size={28}
            ringClassName="ring-card"
          />
        }
        aside={
          <WarnPill icon={<TriangleAlert className="size-[12px]" />}>
            1 needs setup
          </WarnPill>
        }
        menu={<More />}
        title="Docs pair"
        description="A writer and an editor for release notes and guides."
        footer="2 members · 3 stages · 9 runs"
        footerAside="Yesterday"
      />
      <LibraryCard
        label="Open Atlas"
        onOpen={() => {}}
        top={
          <>
            <span className="text-[14px] font-semibold">Atlas</span>
            <span className="type-mono text-hint">ATL</span>
          </>
        }
        aside={<Tag icon={<Zap />}>Autopilot</Tag>}
        menu={<More />}
        sub={<span className="type-mono text-hint">~/code/atlas</span>}
        description={null}
        footer="Dev Team"
        footerAside="2 running · 1 waiting"
      />
    </ul>
  );
}

const meta = {
  title: 'Components/LibraryCard',
  component: LibraryCard,
  args: {
    label: 'Open Dev Team',
    onOpen: () => {},
    top: null,
    title: 'Dev Team',
    description: 'Manager, two engineers and a reviewer.',
  },
} satisfies Meta<typeof LibraryCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  decorators: [(story) => <ul className="w-[340px]">{story()}</ul>],
};

/** A team card, one with a needs-setup pill, and a project card with no description; ⋯ shows on hover. */
export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page">
      <div className="w-[1040px]">
        <Cards />
      </div>
    </ThemePair>
  ),
};
