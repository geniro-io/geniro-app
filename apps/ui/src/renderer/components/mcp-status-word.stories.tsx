import type { Meta, StoryObj } from '@storybook/react-vite';

import { StateGrid, ThemePair } from '../__stories__/sheet';
import { McpStatusWord } from './mcp-status-word';

const meta: Meta<typeof McpStatusWord> = {
  title: 'Components/MCP status word',
  component: McpStatusWord,
};
export default meta;

type Story = StoryObj<typeof McpStatusWord>;

export const States: Story = {
  render: () => (
    <ThemePair surface="block">
      <StateGrid
        columns={['state']}
        rows={[
          {
            label: 'Ready',
            cells: [<McpStatusWord key="r" tone="ok" word="24 tools" />],
          },
          {
            label: 'Needs you',
            cells: [<McpStatusWord key="w" tone="warn" word="Key missing" />],
          },
          {
            label: 'Sign-in',
            cells: [
              <McpStatusWord key="i" tone="sign_in" word="Not signed in" />,
            ],
          },
          {
            label: 'Off',
            cells: [
              <McpStatusWord
                key="o"
                tone="unknown"
                word="Off"
                note="Storefront"
              />,
            ],
          },
          {
            label: 'Failed',
            cells: [<McpStatusWord key="b" tone="bad" word="Can’t connect" />],
          },
          {
            label: 'Running',
            cells: [<McpStatusWord key="s" tone="busy" word="Checking…" />],
          },
        ]}
      />
    </ThemePair>
  ),
};
