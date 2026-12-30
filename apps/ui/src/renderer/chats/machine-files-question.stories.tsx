import type { Meta, StoryObj } from '@storybook/react-vite';

import { createPreloadStub } from '../__fixtures__/preload-stub';
import { Button } from '../components/ui/button';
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

function FilesQuestion({ files }: { files: string[] }): React.JSX.Element {
  window.geniro = createPreloadStub({
    getMachineFiles: () =>
      Promise.resolve({ project: '/Users/me/shelf', files, allowed: null }),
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
