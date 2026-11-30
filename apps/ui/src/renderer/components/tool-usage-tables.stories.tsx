import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { ToolUsageTables } from './tool-usage-tables';

const TOOLS = [
  {
    tool: 'Bash',
    mcpServer: null,
    calls: 4210,
    errors: 84,
    avgMs: 7_800,
    totalMs: 33_120_000,
  },
  {
    tool: 'Edit',
    mcpServer: null,
    calls: 2866,
    errors: 0,
    avgMs: 860,
    totalMs: 2_460_000,
  },
  {
    tool: 'Read',
    mcpServer: null,
    calls: 2140,
    errors: 0,
    avgMs: 500,
    totalMs: 1_080_000,
  },
  {
    tool: 'codegraph_explore',
    mcpServer: 'codegraph',
    calls: 51,
    errors: 2,
    avgMs: 2_800,
    totalMs: 142_800,
  },
  {
    tool: 'show_chart',
    mcpServer: 'geniro',
    calls: 4,
    errors: 0,
    avgMs: null,
    totalMs: null,
  },
];

const SERVERS = [
  { server: 'geniro', calls: 1904, errors: 0, tools: 12, totalMs: 1_320_000 },
  { server: 'linear', calls: 286, errors: 14, tools: 4, totalMs: 540_000 },
  { server: 'github', calls: 97, errors: 3, tools: 2, totalMs: null },
];

const meta = {
  title: 'Components/ToolUsageTables',
  component: ToolUsageTables,
  args: {
    emptyLabel: 'No tool calls recorded in this period.',
    tools: TOOLS,
    mcpServers: SERVERS,
  },
} satisfies Meta<typeof ToolUsageTables>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Empty: Story = { args: { tools: [], mcpServers: [] } };

/** One line per tool and per server: calls and the share that errored. */
export const List: Story = { args: { variant: 'list' } };

/** The Stats page's two titled cards, in both themes. */
export const Framed: Story = {
  render: (args) => (
    <ThemePair surface="page">
      <div className="w-[880px]">
        <ToolUsageTables {...args} framed />
      </div>
    </ThemePair>
  ),
};

export const FramedEmpty: Story = {
  render: (args) => (
    <ThemePair surface="page">
      <div className="w-[440px]">
        <ToolUsageTables {...args} tools={[]} mcpServers={[]} framed />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: (args) => (
    <ThemePair surface="page">
      <PhoneWidth>
        <ToolUsageTables {...args} framed />
      </PhoneWidth>
    </ThemePair>
  ),
};
