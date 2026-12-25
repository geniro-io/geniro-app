import type { Meta, StoryObj } from '@storybook/react-vite';

import { StateGrid, ThemePair } from '../__stories__/sheet';
import { SaveState } from './save-state';

const meta = {
  title: 'Components/SaveState',
  component: SaveState,
  args: { state: 'saved' },
} satisfies Meta<typeof SaveState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  decorators: [(story) => <div className="w-[320px]">{story()}</div>],
};

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page">
      <StateGrid
        columns={[
          'Saved',
          'Saving',
          'Chat working',
          'Not saved',
          'Not saved, reason',
          'Changed elsewhere',
        ]}
        rows={[
          {
            label: 'Save state',
            cells: [
              <SaveState key="saved" state="saved" />,
              <SaveState key="saving" state="saving" />,
              <SaveState
                key="chat"
                state="chat-working"
                chatWorkingLabel="The builder chat is changing this team"
                onOpenChat={() => undefined}
              />,
              <SaveState key="error" state="error" onRetry={() => undefined} />,
              <SaveState
                key="error-reason"
                state="error"
                errorReason="the settings file is read-only"
                onRetry={() => undefined}
              />,
              <SaveState key="changed" state="changed-elsewhere" />,
            ],
          },
        ]}
      />
    </ThemePair>
  ),
};
