import type { Meta, StoryObj } from '@storybook/react-vite';
import { Plus, Upload } from 'lucide-react';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { PageHeader } from './page-header';
import { SaveState } from './save-state';
import { SideColumnToggle } from './side-column';
import { Button } from './ui/button';

const SHEET_COLUMN = 'px-[24px]';

const meta = {
  title: 'Components/PageHeader',
  component: PageHeader,
  args: { title: 'Projects', column: SHEET_COLUMN },
} satisfies Meta<typeof PageHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

const twoActions = (
  <>
    <Button
      type="button"
      variant="outline"
      className="h-8 gap-2 rounded-control">
      <Upload aria-hidden="true" className="shrink-0" /> Import
    </Button>
    <Button type="button" className="h-8 gap-2 rounded-control">
      <Plus aria-hidden="true" className="shrink-0" /> New team
    </Button>
  </>
);

export const Playground: Story = {
  args: { count: 3, actions: twoActions },
  render: (args) => (
    <div className="w-[720px]">
      <PageHeader {...args} />
    </div>
  ),
};

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page" className="w-[640px]">
      <div className="flex flex-col gap-4">
        <PageHeader title="Chats" column={SHEET_COLUMN} />
        <PageHeader
          parents={['Settings']}
          title="Memory"
          column={SHEET_COLUMN}
          saveState={<SaveState state="saved" />}
        />
        <PageHeader
          title="Teams"
          count={3}
          actions={twoActions}
          column={SHEET_COLUMN}
        />
        <PageHeader
          parents={['Teams']}
          title="Dev Team"
          onBack={() => {}}
          column={SHEET_COLUMN}
          saveState={<SaveState state="saved" />}
        />
        <PageHeader
          title="General"
          edgeLead={
            <SideColumnToggle column="settings" hidden onChange={() => {}} />
          }
          column="px-[24px] pl-[44px]"
        />
        <PageHeader
          parents={['Projects']}
          title="Atlas"
          titleLead={
            <span
              aria-hidden="true"
              className="size-[8px] shrink-0 rounded-full bg-group-blue"
            />
          }
          onBack={() => {}}
          column={SHEET_COLUMN}
          saveState={<SaveState state="saved" />}
        />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair surface="page">
      <PhoneWidth>
        <PageHeader
          title="Teams"
          count={3}
          actions={twoActions}
          column={SHEET_COLUMN}
        />
      </PhoneWidth>
    </ThemePair>
  ),
};
