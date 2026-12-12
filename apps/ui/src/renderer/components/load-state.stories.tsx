import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { DataState, LoadFailed, LoadingState } from './load-state';

const meta = {
  title: 'Components/LoadState',
  component: LoadingState,
  args: { children: 'Loading your tasks…' },
} satisfies Meta<typeof LoadingState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  decorators: [
    (story) => (
      <div className="h-40 w-80 rounded-lg border border-border">{story()}</div>
    ),
  ],
};

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page" className="w-[420px]">
      <div className="flex flex-col">
        <div className="h-[96px]">
          <LoadingState>Loading your tasks…</LoadingState>
        </div>
        <div className="h-[120px]">
          <LoadFailed
            what="your projects"
            message='daemon GET /v1/projects failed (500): {"code":"BUSY","message":"The database is busy."}'
            onRetry={() => undefined}
          />
        </div>
        <div className="px-[16px] py-[12px]">
          <LoadFailed
            layout="inline"
            what="this sub-agent’s steps"
            message="daemon GET /v1/chats/x/calls failed (500): {}"
            onRetry={() => undefined}
          />
        </div>
        <div className="h-[80px]">
          <DataState<string[]>
            data={[]}
            what="projects"
            loading="Loading projects…"
            empty="No projects yet.">
            {(rows) => rows.join(', ')}
          </DataState>
        </div>
      </div>
    </ThemePair>
  ),
};
