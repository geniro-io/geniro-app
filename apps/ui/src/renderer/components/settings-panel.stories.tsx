import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { SettingsPanel, SettingsPanelRow } from './settings-panel';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Row, RowText } from './ui/row';
import { Select, type SelectGroup } from './ui/select';
import { Switch } from './ui/switch';

const PERIODS: SelectGroup[] = [
  {
    items: [
      { value: 'forever', label: 'Keep for ever' },
      { value: 'week', label: 'Delete after a week' },
      { value: 'month', label: 'Delete after 30 days' },
      { value: 'year', label: 'Delete after a year' },
    ],
  },
];

const ARCHIVE_HINT =
  'Archived chats stay until the period you pick has passed, then they are deleted for good.';
const AWAKE_HINT =
  'While an agent works, the Mac stays awake. The display may still sleep.';

function SettingsRows(): React.JSX.Element {
  const [period, setPeriod] = useState<string | null>('forever');
  const [awake, setAwake] = useState(true);
  return (
    <SettingsPanel className="w-[440px]">
      <SettingsPanelRow
        label="Archived chats"
        hint={ARCHIVE_HINT}
        description="Deleting is permanent.">
        <Select
          aria-label="Archived chats"
          groups={PERIODS}
          value={period}
          onValueChange={setPeriod}
          className="w-36"
        />
      </SettingsPanelRow>
      <SettingsPanelRow
        label="Keep the Mac awake while agents work"
        hint={AWAKE_HINT}>
        <Switch
          checked={awake}
          onCheckedChange={setAwake}
          aria-label="Keep the Mac awake while agents work"
        />
      </SettingsPanelRow>
      <Row gap={2} className="min-h-row px-3.5 py-2.5 max-sm:min-h-[52px]">
        <span className="shrink-0 text-[13px] font-medium">codex</span>
        <RowText className="text-xs text-hint">codex-cli 0.172.0</RowText>
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-hint" />
          Update available · 0.173.0
        </span>
        <Button variant="secondary">Update</Button>
        <Button variant="ghost" size="icon" aria-label="Show codex details">
          <ChevronDown />
        </Button>
      </Row>
    </SettingsPanel>
  );
}

function ErrorRows(): React.JSX.Element {
  return (
    <SettingsPanel className="w-[440px]">
      <SettingsPanelRow
        label="Keep chats for"
        error="Whole days, from 1 to 3650.">
        <Input
          aria-label="Keep chats for, in days"
          defaultValue="0"
          aria-invalid
          className="w-20"
        />
      </SettingsPanelRow>
      <SettingsPanelRow label="Keep memory for" error={null}>
        <Input
          aria-label="Keep memory for, in days"
          defaultValue="30"
          className="w-20"
        />
      </SettingsPanelRow>
    </SettingsPanel>
  );
}

const meta = {
  title: 'Components/SettingsPanel',
  component: SettingsPanel,
  args: { children: null },
} satisfies Meta<typeof SettingsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <SettingsRows />,
};

/** The sheet's three rows, then a row with an error line and one with the line reserved. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-4">
        <SettingsRows />
        <ErrorRows />
      </div>
    </ThemePair>
  ),
};
