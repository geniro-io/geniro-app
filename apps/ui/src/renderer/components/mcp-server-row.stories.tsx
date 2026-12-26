import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { ProjectDot } from '../teams/project-mark';
import { McpServerRow } from './mcp-server-row';
import { SettingsList } from './settings-panel';
import { Button } from './ui/button';
import { Switch } from './ui/switch';

const noop = (): void => undefined;
const edits = { onEdit: noop, onDelete: noop };

function Rows(): React.JSX.Element {
  return (
    <SettingsList>
      <McpServerRow
        slot="story"
        name="acme-search"
        tag="Global"
        line="Its key is still in claude’s settings. Copy it into the macOS Keychain to finish the move."
        tone="warn"
        word="Key missing"
        open={{ title: 'Details', onPress: noop }}
        fix={
          <Button type="button" variant="secondary" size="sm">
            Copy key from claude
          </Button>
        }
        edits={edits}
        control={<Switch checked onCheckedChange={noop} />}
      />
      <McpServerRow
        slot="story"
        name="stand-dead-remote"
        tag="Global"
        line="Connection refused"
        lineTail="checked 3h ago"
        lineBad
        lineOnPhone
        tone="bad"
        word="Can't connect"
        open={{ title: 'Details', onPress: noop }}
        fix={
          <Button type="button" variant="secondary" size="sm">
            Check again
          </Button>
        }
        edits={edits}
        control={<Switch checked onCheckedChange={noop} />}
      />
      <McpServerRow
        slot="story"
        name="stand-echo"
        tag="This project"
        line="node stand-mcp-echo.mjs"
        tone="ok"
        word="Ready · 1 tool"
        open={{ title: 'Details', onPress: noop }}
        edits={edits}
        control={<Switch checked onCheckedChange={noop} />}
      />
      <McpServerRow
        slot="story"
        name="stand-off"
        tag="Global"
        line="Off in Geniro · node stand-mcp-echo.mjs"
        dim
        tone="unknown"
        word="Off"
        open={{ title: 'Details', onPress: noop }}
        edits={{ onDelete: noop }}
        control={<Switch checked={false} onCheckedChange={noop} />}
      />
    </SettingsList>
  );
}

/** Rows of one list that hold servers of several places. */
function PlacedRows(): React.JSX.Element {
  return (
    <SettingsList>
      <McpServerRow
        slot="story"
        name="acme-search"
        tag="Global"
        tagOnPhone={false}
        phonePlace="Global"
        phoneLine="the server did not accept the key"
        line="The server did not accept the key. Paste a new one."
        tone="warn"
        word="Key not accepted"
        open={{ title: 'Details', onPress: noop }}
        edits={edits}
        control={<Switch checked onCheckedChange={noop} />}
      />
      <McpServerRow
        slot="story"
        name="acme-warehouse"
        tag="Storefront and its back office"
        tagDot={<ProjectDot color="green" />}
        tagOnPhone={false}
        phonePlace="Storefront and its back office"
        phoneLine="connection refused"
        line="Connection refused"
        lineBad
        tone="bad"
        word="Can't connect"
        open={{ title: 'Details', onPress: noop }}
        edits={edits}
        control={<Switch checked onCheckedChange={noop} />}
      />
    </SettingsList>
  );
}

function CompactRows(): React.JSX.Element {
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      <McpServerRow
        slot="story"
        density="compact"
        name="linear"
        tag="CLI"
        tone="warn"
        word="Sign in"
        open={{ title: 'Show details', onPress: noop, expanded: false }}
        fix={
          <Button type="button" variant="outline" size="sm">
            Sign in
          </Button>
        }
        control={<Switch size="sm" checked onCheckedChange={noop} />}
      />
      <McpServerRow
        slot="story"
        density="compact"
        name="stand-oauth-keychain-failed"
        tag="Geniro"
        tone="warn"
        word="Needs sign-in"
        open={{ title: 'Show details', onPress: noop, expanded: false }}
        fix={
          <Button type="button" variant="outline" size="sm">
            Sign in again
          </Button>
        }
        control={<Switch size="sm" checked onCheckedChange={noop} />}
      />
      <McpServerRow
        slot="story"
        density="compact"
        name="stand-echo"
        tag="Geniro"
        tone="ok"
        word="1 tool"
        open={{ title: 'Show details', onPress: noop, expanded: false }}
        control={<Switch size="sm" checked onCheckedChange={noop} />}
      />
    </ul>
  );
}

const meta = {
  title: 'Components/McpServerRow',
  component: McpServerRow,
  args: {
    slot: 'story',
    name: 'stand-echo',
    tone: 'ok',
    word: 'Ready',
  },
} satisfies Meta<typeof McpServerRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Regular: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[680px]">
        <Rows />
      </div>
    </ThemePair>
  ),
};

export const Compact: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[400px]">
        <CompactRows />
      </div>
    </ThemePair>
  ),
};

/** Servers of several places in one list: each row names its own. */
export const Placed: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[680px]">
        <PlacedRows />
      </div>
    </ThemePair>
  ),
};

export const PlacedPhone: Story = {
  render: () => (
    <PhoneWidth>
      <PlacedRows />
    </PhoneWidth>
  ),
};

export const Phone: Story = {
  render: () => (
    <PhoneWidth>
      <Rows />
    </PhoneWidth>
  ),
};
