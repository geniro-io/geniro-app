import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { MemberAvatar } from './member-avatar';
import { SideSheet } from './side-sheet';
import { TabStrip, type TabStripTab } from './tab-strip';
import { Button } from './ui/button';
import { Select, type SelectGroup } from './ui/select';

type PlannerTab = 'role' | 'instructions' | 'tools' | 'stats';

const PLANNER_TABS: TabStripTab<PlannerTab>[] = [
  { id: 'role', label: 'Role' },
  { id: 'instructions', label: 'Instructions' },
  { id: 'tools', label: 'Tools' },
  { id: 'stats', label: 'Stats' },
];

const APPROVALS: SelectGroup[] = [
  {
    items: [
      { value: 'auto', label: 'auto' },
      { value: 'ask', label: 'ask' },
    ],
  },
];

function PlannerSheet({
  scrim = false,
  open = true,
}: {
  scrim?: boolean;
  open?: boolean;
}): React.JSX.Element {
  const [tab, setTab] = useState<PlannerTab>('role');
  const [approval, setApproval] = useState<string | null>('auto');
  return (
    <div className="relative h-[340px] w-[420px] overflow-hidden">
      <SideSheet
        open={open}
        onClose={() => {}}
        title="Planner"
        width={360}
        scrim={scrim}
        tabs={
          <TabStrip
            tabs={PLANNER_TABS}
            value={tab}
            onSelect={setTab}
            label="Planner sections"
            idPrefix="planner"
          />
        }>
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">Role</span>
          <div className="rounded-lg bg-card p-2.5 text-[13px] leading-[1.5]">
            Reads a task and the relevant code and returns a concrete plan.
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] font-medium">Approval</span>
          <Select
            variant="ghost"
            aria-label="Approval"
            groups={APPROVALS}
            value={approval}
            onValueChange={setApproval}
          />
        </div>
      </SideSheet>
    </div>
  );
}

function ToggleSheet(): React.JSX.Element {
  const [open, setOpen] = useState(true);
  return (
    <div className="flex flex-col items-start gap-3">
      <button
        type="button"
        className="text-xs text-muted-foreground underline"
        onClick={() => setOpen((current) => !current)}>
        Toggle planner
      </button>
      <PlannerSheet open={open} />
    </div>
  );
}

const meta = {
  title: 'Components/SideSheet',
  component: SideSheet,
  args: {
    open: true,
    onClose: () => {},
    title: 'Planner',
    width: 360,
    children: null,
  },
} satisfies Meta<typeof SideSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <ToggleSheet />,
};

/** A side panel over the page with its tabs, slid in from the right, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <PlannerSheet />
    </ThemePair>
  ),
};

/** The inspector's sheet: its tabs say what it is, so the header draws no title. */
export const TitleHidden: Story = {
  render: () => (
    <ThemePair>
      <div className="relative h-[340px] w-[360px] overflow-hidden">
        <SideSheet
          open
          onClose={() => {}}
          title="Thread"
          hideTitle
          tabs={
            <TabStrip
              tabs={PLANNER_TABS}
              value="role"
              onSelect={() => {}}
              label="Planner sections"
              idPrefix="planner-hidden"
            />
          }>
          <p className="text-[13px]">The tabs name the panel.</p>
        </SideSheet>
      </div>
    </ThemePair>
  ),
};

/** The same panel with the scrim that dims the page beside it. */
export const WithScrim: Story = {
  render: () => (
    <ThemePair>
      <PlannerSheet scrim />
    </ThemePair>
  ),
};

/** A title that is a node names the sheet for a screen reader by `label`. */
export const NodeTitle: Story = {
  render: () => (
    <ThemePair>
      <div className="relative h-[340px] w-[420px] overflow-hidden">
        <SideSheet
          open
          onClose={() => {}}
          title={<span className="font-semibold">Wire the board</span>}
          label="Task: Wire the board"
          width={420}
          placement="beside">
          <p className="text-[13px]">Card text stands here.</p>
        </SideSheet>
      </div>
    </ThemePair>
  ),
};

type MemberTab = 'role' | 'model' | 'tools' | 'results';

const MEMBER_TABS: TabStripTab<MemberTab>[] = [
  { id: 'role', label: 'Role' },
  { id: 'model', label: 'Model' },
  { id: 'tools', label: 'Tools' },
  { id: 'results', label: 'Results' },
];

function MemberSheet(): React.JSX.Element {
  const [tab, setTab] = useState<MemberTab>('role');
  return (
    <div className="flex h-[420px] w-[560px] overflow-hidden bg-background">
      <div className="min-w-0 flex-1 p-4 text-[13px] text-muted-foreground">
        The page narrows; the sheet stands beside it.
      </div>
      <SideSheet
        open
        placement="beside"
        width={420}
        onClose={() => {}}
        title="Tess"
        lead={<MemberAvatar name="Tess" colorKey="tess" size={40} />}
        sub="cursor · gpt-5 · QA"
        phoneBar={{ title: 'Dev Team' }}
        banner={
          <div className="rounded-[9px] bg-attention-soft px-[12px] py-[9px] text-[12.5px]">
            Not signed in to cursor
          </div>
        }
        tabs={
          <TabStrip
            tabs={MEMBER_TABS}
            value={tab}
            onSelect={setTab}
            label="Member sections"
            idPrefix="member"
          />
        }
        footer={
          <Button type="button" variant="ghost">
            Restore team settings
          </Button>
        }>
        <div className="rounded-lg bg-card p-2.5 text-[13px] leading-[1.5]">
          QA — writes and runs the tests
        </div>
      </SideSheet>
    </div>
  );
}

/** A member's sheet beside the page: avatar head, a pinned problem, four tabs and a docked footer. */
export const Beside: Story = {
  render: () => (
    <ThemePair>
      <MemberSheet />
    </ThemePair>
  ),
};
