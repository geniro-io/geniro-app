import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { ProjectDot } from '../teams/project-mark';
import { SettingsGroup } from './settings-group';
import { SettingsPanel, SettingsPanelRow } from './settings-panel';
import { Button } from './ui/button';
import { Switch } from './ui/switch';

function MemoryGroup(): React.JSX.Element {
  const [addable, setAddable] = useState(true);
  const [askFirst, setAskFirst] = useState(false);
  return (
    <SettingsGroup
      title="Memory"
      count={12}
      help="Notes every agent shares, whatever its CLI."
      actions={<Button variant="ghost">New entry</Button>}>
      <SettingsPanel className="w-[440px]">
        <SettingsPanelRow label="Agents can add entries">
          <Switch
            checked={addable}
            onCheckedChange={setAddable}
            aria-label="Agents can add entries"
          />
        </SettingsPanelRow>
        <SettingsPanelRow label="Ask before forgetting">
          <Switch
            checked={askFirst}
            onCheckedChange={setAskFirst}
            aria-label="Ask before forgetting"
          />
        </SettingsPanelRow>
      </SettingsPanel>
    </SettingsGroup>
  );
}

const meta = {
  title: 'Components/SettingsGroup',
  component: SettingsGroup,
  args: { title: 'Memory', children: null },
} satisfies Meta<typeof SettingsGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <MemoryGroup />,
};

/** A group titled Memory with its count and a New entry action, over two rows. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <MemoryGroup />
    </ThemePair>
  ),
};

/** A group whose explanation is a "?" after its title, opened by a press, a tap or keyboard focus. */
export const WithHelp: Story = {
  render: () => (
    <ThemePair>
      <SettingsGroup
        title="Runs on"
        help="The member's own CLI and model first, then each fallback in order when one cannot run.">
        <SettingsPanel className="w-[440px]">
          <SettingsPanelRow label="Approval">auto-approve</SettingsPanelRow>
        </SettingsPanel>
      </SettingsGroup>
    </ThemePair>
  ),
};

/** A project's group: its dot, its count and a few words about it, with an action at the right. */
export const OfAProject: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[560px]">
        <SettingsGroup
          title="Storefront"
          titleDot={<ProjectDot color="green" />}
          count={2}
          about="Only this project's agents"
          actions={<Button variant="ghost">Add server</Button>}>
          <SettingsPanel>
            <SettingsPanelRow label="tracker">Ready · 6 tools</SettingsPanelRow>
          </SettingsPanel>
        </SettingsGroup>
      </div>
    </ThemePair>
  ),
};
