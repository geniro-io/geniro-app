import type { Meta, StoryObj } from '@storybook/react-vite';

import { ComparisonCard } from './comparison-block';

const meta = {
  title: 'Chats/ComparisonCard',
  component: ComparisonCard,
  args: {
    comparison: {
      title: 'Where the key should live',
      options: [
        { name: 'Per attempt', note: null },
        { name: 'Per order', note: null },
        { name: 'Order + group', note: null },
      ],
      criteria: [
        {
          label: 'Stops double charges',
          cells: [
            { value: 'no', verdict: 'bad' },
            { value: 'yes', verdict: 'good' },
            { value: 'yes', verdict: 'good' },
          ],
        },
        {
          label: 'Allows a manual re-charge',
          cells: [
            { value: 'yes', verdict: 'good' },
            { value: 'no', verdict: 'bad' },
            { value: 'yes', verdict: 'good' },
          ],
        },
        {
          label: 'Migration needed',
          cells: [
            { value: 'none', verdict: 'neutral' },
            { value: 'none', verdict: 'neutral' },
            { value: 'one column', verdict: 'neutral' },
          ],
        },
      ],
      recommendation: {
        option: 'Order + group',
        reason:
          'the only option that stops double charges and still allows a manual re-charge',
      },
      recommendedIndex: 2,
    },
  },
  decorators: [
    (story) => <div className="w-[760px] bg-background p-4">{story()}</div>,
  ],
} satisfies Meta<typeof ComparisonCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reference: Story = {};

export const SingleWriter: Story = {
  args: {
    comparison: {
      title: 'Local store for the daemon',
      options: [
        { name: 'SQLite', note: 'embedded, one file' },
        { name: 'Postgres', note: null },
      ],
      criteria: [
        {
          label: 'Setup cost',
          cells: [
            { value: 'none — a file', verdict: 'good' },
            { value: 'a server to run', verdict: 'bad' },
          ],
        },
        {
          label: 'Concurrency',
          cells: [
            { value: 'one writer', verdict: 'bad' },
            { value: 'many', verdict: 'good' },
          ],
        },
        {
          label: 'Wire format',
          cells: [
            { value: '', verdict: 'neutral' },
            { value: 'the same', verdict: 'neutral' },
          ],
        },
      ],
      recommendation: {
        option: 'SQLite',
        reason: 'the daemon is single-writer and local-first by rule',
      },
      recommendedIndex: 0,
    },
  },
};
