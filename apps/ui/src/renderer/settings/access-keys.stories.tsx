import type { Meta, StoryObj } from '@storybook/react-vite';

import type { AccessKeyInfo, AccessKeysState } from '../../shared/access-keys';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { AccessKeys } from './access-keys';

const ago = (minutes: number): string =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const KEYS: AccessKeyInfo[] = [
  {
    id: 'k-1',
    name: 'Nightly script',
    right: 'run',
    createdAt: ago(9000),
    lastUsedAt: ago(12),
  },
  {
    id: 'k-2',
    name: 'The dashboard on the wall of the kitchen, which only reads',
    right: 'read',
    createdAt: ago(90),
    lastUsedAt: null,
  },
];
const LISTENING: AccessKeysState = {
  keys: KEYS,
  url: 'http://127.0.0.1:52814',
  problem: null,
  commandFolder: '/Applications/Geniro.app/Contents/Resources/cli/bin',
};

function Shown({
  read,
  guest = false,
}: {
  read: () => Promise<AccessKeysState>;
  guest?: boolean;
}): React.JSX.Element {
  window.geniro = createPreloadStub({
    getAccessKeys: read,
    createAccessKey: () =>
      Promise.resolve({
        secret: 'geniro_example-only-not-a-key-0123456789abcdefghijkl',
        state: LISTENING,
      }),
  });
  return (
    <div className="max-w-[720px] p-4">
      <AccessKeys guest={guest} />
    </div>
  );
}

const meta = {
  title: 'Settings/Access keys',
  component: Shown,
} satisfies Meta<typeof Shown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Two: Story = { args: { read: () => Promise.resolve(LISTENING) } };
export const Phone: Story = {
  args: { read: () => Promise.resolve(LISTENING), guest: true },
};
export const Empty: Story = {
  args: { read: () => Promise.resolve({ ...LISTENING, keys: [], url: null }) },
};
export const PortTaken: Story = {
  args: {
    read: () =>
      Promise.resolve({
        ...LISTENING,
        url: null,
        problem:
          'Another program took port 52814, which your programs know. Close it and turn Remote work off and on again.',
      }),
  },
};
export const NotRead: Story = {
  args: { read: () => Promise.reject(new Error('Geniro is starting.')) },
};
