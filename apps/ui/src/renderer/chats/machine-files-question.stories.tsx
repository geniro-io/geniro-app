import type { Meta, StoryObj } from '@storybook/react-vite';

import { createPreloadStub } from '../__fixtures__/preload-stub';
import { Button } from '../components/ui/button';
import { RemoteChannelDeniedError } from '../remote/install-remote-bridge';
import {
  MachineFilesQuestionProvider,
  useMachineFilesQuestion,
} from './machine-files-question';

function Send(): React.JSX.Element {
  const ask = useMachineFilesQuestion();
  return (
    <Button
      type="button"
      onClick={() => void ask('/Users/me/shelf', 'Home server')}>
      Send
    </Button>
  );
}

function FilesQuestion({
  files,
}: {
  /** Null where this device may not look. */
  files: string[] | null;
}): React.JSX.Element {
  window.geniro = createPreloadStub({
    getMachineFiles: () =>
      files === null
        ? Promise.reject(
            new RemoteChannelDeniedError({
              code: 'REMOTE_CHANNEL_DENIED',
              channel: 'geniro:getMachineFiles',
              reason: 'reads a folder no thread works in',
            }),
          )
        : Promise.resolve({ files, allowed: null }),
    allowMachineFiles: () => Promise.resolve(),
  });
  return (
    <MachineFilesQuestionProvider>
      <Send />
    </MachineFilesQuestionProvider>
  );
}

const meta = {
  title: 'Chats/Machine files question',
  component: FilesQuestion,
} satisfies Meta<typeof FilesQuestion>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unchecked: Story = { args: { files: null } };
export const One: Story = { args: { files: ['.env'] } };
export const Many: Story = {
  args: {
    files: [
      '.env',
      '.env.local',
      'apps/api/.env',
      'apps/a-folder-with-a-name-long-enough-to-wrap/config/.env.production.local',
      'apps/web/.env',
      'infra/.envrc',
      'infra/staging/.env',
      'infra/production/.env',
    ],
  },
};
