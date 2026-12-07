import type { Meta, StoryObj } from '@storybook/react-vite';

import { McpClientIdDialog } from './mcp-client-id-dialog';

const meta: Meta<typeof McpClientIdDialog> = {
  title: 'Components/MCP client ID dialog',
  component: McpClientIdDialog,
  args: {
    name: 'acme-docs',
    required:
      'acme-docs doesn’t let apps register themselves. Register Geniro once with its provider, then paste the client ID it gives you.',
    redirectUri: 'http://127.0.0.1:47655/v1/mcp/oauth/callback',
    onSave: () => Promise.resolve(),
    onClose: () => undefined,
  },
};
export default meta;

type Story = StoryObj<typeof McpClientIdDialog>;

export const Empty: Story = {};

export const Refused: Story = {
  args: {
    onSave: () =>
      Promise.reject(new Error('The provider refused this client ID.')),
  },
};
