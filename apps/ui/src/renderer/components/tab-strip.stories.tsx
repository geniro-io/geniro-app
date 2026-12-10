import type { Meta, StoryObj } from '@storybook/react-vite';
import { History, NotebookPen, Puzzle, UsersRound } from 'lucide-react';
import { useState } from 'react';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { ProjectDot } from '../teams/project-mark';
import { StateGlyph } from './state-mark';
import { TabStrip, type TabStripTab } from './tab-strip';

type Section = 'members' | 'stages' | 'instructions';

const TABS: TabStripTab<Section>[] = [
  { id: 'members', label: 'Members', count: 3 },
  { id: 'stages', label: 'Stages', count: 2 },
  { id: 'instructions', label: 'Instructions' },
];

function TabDemo(): React.JSX.Element {
  const [value, setValue] = useState<Section>('members');
  return (
    <TabStrip
      tabs={TABS}
      value={value}
      onSelect={setValue}
      label="Team sections"
      idPrefix="team-sections"
    />
  );
}

const meta = {
  title: 'Components/TabStrip',
  component: TabStrip,
  args: {
    tabs: TABS,
    value: 'members',
    onSelect: () => {},
    label: 'Team sections',
    idPrefix: 'team-sections',
  },
} satisfies Meta<typeof TabStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <TabDemo />,
};

/** Tonal tabs with their counts, the chosen one in the chips tone. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <TabDemo />
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <TabDemo />
      </PhoneWidth>
    </ThemePair>
  ),
};

/** A state glyph after a tab's label: the task panel's Result tab while its agent works, and once it is done. */
export const WithMarks: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-[12px]">
        <TabStrip
          tabs={[
            { id: 'task', label: 'Task' },
            {
              id: 'result',
              label: 'Result',
              mark: <StateGlyph state="working" />,
            },
          ]}
          value="task"
          onSelect={() => {}}
          label="Task panel"
          idPrefix="marks-working"
        />
        <TabStrip
          tabs={[
            { id: 'task', label: 'Task' },
            {
              id: 'result',
              label: 'Result',
              count: 1,
              mark: <StateGlyph state="completed" />,
            },
          ]}
          value="result"
          onSelect={() => {}}
          label="Task panel"
          idPrefix="marks-done"
        />
      </div>
    </ThemePair>
  ),
};

/** A project's colour dot inside each tab before its name: Settings → MCP servers, one tab per project. */
export const WithDots: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[420px]">
        <TabStrip
          tabs={[
            { id: 'global', label: 'Global' },
            {
              id: 'web',
              label: 'acme-web',
              count: 5,
              dot: <ProjectDot color="blue" />,
            },
            {
              id: 'long',
              label: 'a-project-with-a-name-long-enough-to-be-cut-short',
              title: 'a-project-with-a-name-long-enough-to-be-cut-short',
              count: 2,
              dot: <ProjectDot color="purple" />,
            },
          ]}
          value="web"
          onSelect={() => {}}
          label="Where the servers work"
          idPrefix="dots"
        />
      </div>
    </ThemePair>
  ),
};

/** A glyph before each label: the thread inspector's Agents, Timeline and Notes. */
export const WithIcons: Story = {
  render: () => (
    <ThemePair>
      <TabStrip
        tabs={[
          { id: 'agents', label: 'Agents', icon: UsersRound, count: 3 },
          { id: 'timeline', label: 'Timeline', icon: History },
          { id: 'notes', label: 'Notes', icon: NotebookPen },
        ]}
        value="timeline"
        onSelect={() => {}}
        label="Thread inspector"
        idPrefix="icons"
      />
    </ThemePair>
  ),
};

/** Glyph alone on every tab but the shown one, the label kept for the tooltip: the thread inspector once its Plugins tab joins. */
export const IconOnly: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[315px]">
        <TabStrip
          tabs={[
            { id: 'agents', label: 'Agents', icon: UsersRound, iconOnly: true },
            {
              id: 'timeline',
              label: 'Timeline',
              icon: History,
              iconOnly: true,
            },
            { id: 'notes', label: 'Notes', icon: NotebookPen, iconOnly: true },
            {
              id: 'plugins',
              label: 'Plugins',
              icon: Puzzle,
              count: 4,
              mark: <StateGlyph state="failed" />,
            },
          ]}
          value="plugins"
          onSelect={() => {}}
          label="Thread inspector"
          idPrefix="icon-only"
        />
      </div>
    </ThemePair>
  ),
};
