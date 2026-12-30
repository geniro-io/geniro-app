import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { FigureTable } from './figure-table';

interface Row {
  name: string;
  calls: number;
  avg: string;
}

const ROWS: Row[] = [
  { name: 'Bash', calls: 412, avg: '1.2s' },
  { name: 'Read', calls: 380, avg: '40ms' },
  { name: 'codegraph_explore', calls: 51, avg: '2.8s' },
];

const meta = {
  title: 'Components/FigureTable',
  component: FigureTable<Row>,
  args: {
    ariaLabel: 'Tools',
    rows: ROWS,
    rowKey: (row: Row) => row.name,
    emptyLabel: 'No tool calls recorded.',
    columns: [
      { header: 'Tool', cell: (row: Row) => row.name },
      { header: 'Calls', align: 'end', cell: (row: Row) => row.calls },
      { header: 'Avg time', align: 'end', cell: (row: Row) => row.avg },
    ],
  },
} satisfies Meta<typeof FigureTable<Row>>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Empty: Story = { args: { rows: [] } };

export const Sortable: Story = {
  args: {
    columns: [
      { header: 'Tool', sortKey: 'name', cell: (row: Row) => row.name },
      {
        header: 'Calls',
        align: 'end',
        sortKey: 'calls',
        cell: (row: Row) => row.calls,
      },
      { header: 'Avg time', align: 'end', cell: (row: Row) => row.avg },
    ],
    sort: { key: 'calls', onSort: () => undefined },
  },
};

/** The redesign's ranked table: a grid template, 36px rows, a hint-toned header. */
export const Grid: Story = {
  args: { template: 'minmax(0,1.4fr) 64px 84px' },
  render: (args) => (
    <ThemePair surface="block">
      <div className="w-[420px]">
        <FigureTable {...args} />
      </div>
    </ThemePair>
  ),
};

/** Rows that open a page beside one that opens nothing and states one fact in place of its figures. */
export const GridPressed: Story = {
  args: {
    template: 'minmax(0,1.4fr) 64px 84px',
    onRowPress: () => undefined,
    canPress: (row: Row) => row.calls > 100,
    columns: [
      { header: 'Tool', cell: (row: Row) => row.name },
      {
        header: 'Calls',
        align: 'end',
        span: (row: Row) => (row.calls > 100 ? 1 : 2),
        cell: (row: Row) => (row.calls > 100 ? row.calls : 'Too few calls yet'),
      },
      { header: 'Avg time', align: 'end', cell: (row: Row) => row.avg },
    ],
  },
  render: (args) => (
    <ThemePair surface="block">
      <div className="w-[420px]">
        <FigureTable {...args} />
      </div>
    </ThemePair>
  ),
};
