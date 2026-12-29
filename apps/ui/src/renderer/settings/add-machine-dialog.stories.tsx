import type { Meta, StoryObj } from '@storybook/react-vite';

import type { AddMachineResult } from '../../shared/machines';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { AddMachineDialog } from './add-machine-dialog';

function Asked({
  appVersion,
  answer,
}: {
  appVersion: string;
  answer: AddMachineResult;
}): React.JSX.Element {
  const stub = createPreloadStub();
  window.geniro = {
    ...stub,
    getStatus: async () => ({ ...(await stub.getStatus()), appVersion }),
    addMachine: async () => answer,
  };
  return (
    <div className="h-[420px]">
      <AddMachineDialog
        open
        onClose={() => undefined}
        onAdded={() => undefined}
      />
    </div>
  );
}

const USED: AddMachineResult = {
  ok: false,
  problem:
    'This line was used already. Make a new one. Not you? geniro devices there shows who came in.',
  fix: 'geniro connect',
  needsAddress: false,
};

const meta = {
  title: 'Settings/Add machine',
  component: Asked,
} satisfies Meta<typeof Asked>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Released: Story = { args: { appVersion: '1.4.0', answer: USED } };
export const FromSource: Story = {
  args: { appVersion: '0.1.0', answer: USED },
};
export const NotReached: Story = {
  args: {
    appVersion: '1.4.0',
    answer: {
      ok: false,
      problem:
        'This Mac cannot reach the server at 10.0.0.4. How do you reach it?',
      fix: null,
      needsAddress: true,
    },
  },
};
