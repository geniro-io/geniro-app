import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { McpSwitchScope } from './mcp-switch-scope';

const noop = (): void => undefined;

function Lines(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[8px]">
      <McpSwitchScope
        switches={{ app: 'Example', reach: 'repository' }}
        onOpenConnections={noop}
      />
      <McpSwitchScope switches={{ app: 'Example', reach: 'everywhere' }} />
    </div>
  );
}

const meta = {
  title: 'Components/McpSwitchScope',
  component: McpSwitchScope,
  args: { switches: { app: 'Example', reach: 'folder' } },
} satisfies Meta<typeof McpSwitchScope>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[460px]">
        <Lines />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <PhoneWidth>
      <Lines />
    </PhoneWidth>
  ),
};
