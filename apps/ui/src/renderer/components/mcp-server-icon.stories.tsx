import type { Meta, StoryObj } from '@storybook/react-vite';

import { StateGrid, ThemePair } from '../__stories__/sheet';
import { MCP_SERVER_ICON_SIZES, McpServerIcon } from './mcp-server-icon';

const NAMES = [
  'linear',
  'sentry',
  'notion',
  'stripe',
  'acme-docs',
  'postgres',
  'context7',
  'github',
];

const meta: Meta<typeof McpServerIcon> = {
  title: 'Components/MCP server icon',
  component: McpServerIcon,
};
export default meta;

type Story = StoryObj<typeof McpServerIcon>;

export const Sizes: Story = {
  render: () => (
    <ThemePair surface="block">
      <StateGrid
        columns={NAMES}
        rows={MCP_SERVER_ICON_SIZES.map((size) => ({
          label: `${size}px`,
          cells: NAMES.map((name) => (
            <McpServerIcon key={name} name={name} size={size} />
          )),
        }))}
      />
    </ThemePair>
  ),
};
