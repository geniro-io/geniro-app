import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { McpServerRow } from './mcp-server-row';
import { SettingsList } from './settings-panel';
import { Button } from './ui/button';
import { Switch } from './ui/switch';

const noop = (): void => undefined;
const open = { title: 'Details', onPress: noop };

const fix = (label: string): React.JSX.Element => (
  <Button type="button" variant="secondary" size="sm">
    {label}
  </Button>
);

function Rows(): React.JSX.Element {
  const on = <Switch checked onCheckedChange={noop} />;
  return (
    <SettingsList>
      <McpServerRow
        slot="story"
        name="tracker"
        tone="sign_in"
        word="Sign-in ran out"
        open={open}
        fix={fix('Sign in again')}
        control={on}
      />
      <McpServerRow
        slot="story"
        name="acme-warehouse-with-a-name-that-does-not-fit-a-phone"
        tone="bad"
        word="No answer"
        note="Storefront and its back office"
        open={open}
        fix={fix('Retry')}
        control={on}
      />
      <McpServerRow
        slot="story"
        name="search"
        tone="warn"
        word="Key missing"
        open={open}
        fix={fix('Copy key')}
        control={on}
      />
      <McpServerRow
        slot="story"
        name="calendar"
        tone="busy"
        word="Waiting for browser…"
        open={open}
        wideFix
        fix={
          <>
            {fix('Open the page again')}
            {fix('Cancel')}
          </>
        }
        control={on}
      />
      <McpServerRow
        slot="story"
        name="echo"
        tone="ok"
        word="42 tools"
        note="Off in: Docs site"
        open={open}
        control={on}
      />
      <McpServerRow
        slot="story"
        name="design"
        dim
        tone="unknown"
        word="Off"
        open={open}
        control={<Switch checked={false} onCheckedChange={noop} />}
      />
      <McpServerRow
        slot="story"
        name="search"
        struck
        tone="unknown"
        word="Not used here"
        note="this project has its own search"
        open={open}
        control={<Switch checked={false} disabled onCheckedChange={noop} />}
      />
    </SettingsList>
  );
}

const meta = {
  title: 'Components/McpServerRow',
  component: McpServerRow,
  args: { slot: 'story', name: 'echo', tone: 'ok', word: '42 tools' },
} satisfies Meta<typeof McpServerRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[680px]">
        <Rows />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <PhoneWidth>
      <Rows />
    </PhoneWidth>
  ),
};
