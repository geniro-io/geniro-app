import type { Meta, StoryObj } from '@storybook/react-vite';

import { McpTurnOnDialog } from './mcp-turn-on-dialog';

const meta = {
  title: 'Components/McpTurnOnDialog',
  component: McpTurnOnDialog,
  decorators: [(story) => <div className="h-[420px]">{story()}</div>],
  parameters: {
    docs: {
      description: {
        component: 'Portalled to the body, so it follows the toolbar’s theme.',
      },
    },
  },
  args: {
    name: 'stand-off',
    scope: 'global',
    onCancel: () => undefined,
    onConfirm: () => undefined,
  },
} satisfies Meta<typeof McpTurnOnDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const GlobalServer: Story = {};

export const ProjectServer: Story = { args: { scope: 'project' } };

export const AccountConnection: Story = {
  args: { scope: 'account', name: 'Mail' },
};
