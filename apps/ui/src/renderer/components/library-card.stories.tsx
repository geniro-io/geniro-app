import type { Meta, StoryObj } from '@storybook/react-vite';
import { Ellipsis, TriangleAlert } from 'lucide-react';

import { PROFILE_COLORS } from '../../shared/contracts';
import { ThemePair } from '../__stories__/sheet';
import { ProjectDot } from '../teams/project-mark';
import {
  LIBRARY_GRID_CLASS,
  LibraryCard,
  LibraryCardName,
} from './library-card';
import { AvatarStack } from './member-avatar';
import { Button } from './ui/button';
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
          <AvatarStack people={PEOPLE} size={40} ringClassName="ring-card" />
        }
        menu={<More />}
        title="Dev Team"
        line="4 members · 2 projects"
      />
      <LibraryCard
        label="Open Docs pair"
        onOpen={() => {}}
        top={
          <AvatarStack
            people={PEOPLE.slice(0, 2)}
            size={40}
            ringClassName="ring-card"
          />
        }
        menu={<More />}
        title="Docs pair"
        line={
          <>
            <span className="truncate">2 members</span>
            <span className="ml-auto inline-flex shrink-0">
              <WarnPill icon={<TriangleAlert className="size-[12px]" />}>
                1 needs setup
              </WarnPill>
            </span>
          </>
        }
      />
      <LibraryCard
        label="Open Atlas"
        onOpen={() => {}}
        top={
          <>
            <ProjectDot color={PROFILE_COLORS[0]} />
            <LibraryCardName>Atlas</LibraryCardName>
          </>
        }
        aside={<span className="text-[13px] text-hint">Dev Team</span>}
        menu={<More />}
        line="2 in review · 1 working · 5 open"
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
    line: '4 members · 2 projects',
  },
} satisfies Meta<typeof LibraryCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  decorators: [(story) => <ul className="w-[340px]">{story()}</ul>],
};

/** A team card, one with a needs-setup mark, and a project card; ⋯ shows on hover. */
export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page">
      <div className="w-[1040px]">
        <Cards />
      </div>
    </ThemePair>
  ),
};
