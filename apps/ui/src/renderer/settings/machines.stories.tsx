import type { Meta, StoryObj } from '@storybook/react-vite';

import type { MachineView } from '../../shared/machines';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { gitlabRow, setupOf } from './machine-setup/__fixtures__/setup-rows';
import { Machines } from './machines';

const MACHINES: MachineView[] = [
  {
    id: 'm-1',
    kind: 'own-server',
    access: { by: 'geniro-key', keyId: 'k-1', hostKey: 'h-1' },
    name: 'Home server',
    address: 'me@home-server',
    geniroId: 'g-1',
    status: 'ready',
    version: '1.4.0',
    problem: null,
    fix: null,
    silentSince: null,
  },
  {
    id: 'm-2',
    kind: 'own-server',
    access: { by: 'user-ssh' },
    name: 'A machine with a name long enough to be cut on a phone',
    address: 'ssh://deploy@build-machine-with-a-long-name.example.net:2222',
    geniroId: 'g-2',
    status: 'no-answer',
    version: null,
    problem: 'The machine did not accept your SSH key.',
    silentSince: new Date(Date.now() - 40 * 60_000).toISOString(),
    fix: 'ssh-copy-id -p 2222 deploy@build-machine-with-a-long-name.example.net',
  },
];

const SETUP_API = {
  readMachineSetups: async () => ({
    machines: [
      setupOf([
        gitlabRow({
          hosts: [
            { host: 'gitlab.com', state: 'in', from: 'this-mac', why: null },
            { host: 'git.acme.dev', state: 'in', from: 'server', why: null },
          ],
        }),
      ]),
    ],
    vendors: [],
    unrevoked: [],
  }),
  pressMachineSetup: async () => undefined,
  giveMachineSetupCode: async () => undefined,
} as unknown as React.ComponentProps<typeof Machines>['api'];

function Listed({
  list,
  remote = false,
}: {
  list: MachineView[];
  remote?: boolean;
}): React.JSX.Element {
  window.geniro = createPreloadStub({
    listMachines: () => Promise.resolve(list),
    removeMachine: () =>
      Promise.resolve({
        accessCommand: null,
        keyKept: null,
        signInsLeft: false,
        signInsStay: false,
        signInsProblem: null,
        notErased: [],
        unreturned: ['3 memory entries', '1 document'],
      }),
  });
  return (
    <div className="max-w-[720px] p-4">
      <Machines remote={remote} api={SETUP_API} />
    </div>
  );
}

const meta = {
  title: 'Settings/Machines',
  component: Listed,
} satisfies Meta<typeof Listed>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Removing the first names the GitLab it is signed in to by itself. */
export const Two: Story = { args: { list: MACHINES } };
/** One takes this Mac's version now, one could not start it. Removing either names what this Mac did not get. */
export const Updates: Story = {
  args: {
    list: [
      { ...MACHINES[0]!, status: 'updating' },
      {
        ...MACHINES[0]!,
        id: 'm-3',
        name: 'Build box',
        address: 'geniro@build-box',
        status: 'needs-update',
        version: '1.4.0',
        problem:
          'Geniro there was not updated to 1.5.0: Geniro 1.5.0 did not start, so 1.4.0 runs again.',
        fix: 'curl -fsSL https://github.com/geniro-io/geniro-app/releases/download/v1.5.0/install.sh | bash -s -- --version 1.5.0',
      },
    ],
  },
};
export const Phone: Story = { args: { list: MACHINES, remote: true } };
export const Empty: Story = { args: { list: [] } };
