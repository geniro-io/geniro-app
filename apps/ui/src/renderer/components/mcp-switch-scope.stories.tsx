import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { McpSwitchScope } from './mcp-switch-scope';

const noop = (): void => undefined;

function Lines(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[8px]">
      <McpSwitchScope switches={{ of: 'agent' }} onOpenConnections={noop} />
      <McpSwitchScope switches={{ of: 'agent' }} />
      <McpSwitchScope
        switches={{ of: 'agent', withBackups: 'Nick Fury' }}
        onOpenConnections={noop}
      />
      <McpSwitchScope
        switches={{ of: 'app', app: 'Example', reach: 'repository' }}
        onOpenConnections={noop}
      />
      <McpSwitchScope
        switches={{ of: 'app', app: 'Example', reach: 'everywhere' }}
      />
    </div>
  );
}

const meta = {
  title: 'Components/McpSwitchScope',
  component: McpSwitchScope,
  args: { switches: { of: 'agent' } },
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
