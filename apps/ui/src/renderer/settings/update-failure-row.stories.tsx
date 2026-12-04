import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import type { UpdateFailure } from '../../shared/contracts';
import { SettingsPanel } from '../components/settings-panel';
import { UpdateFailureRow } from './update-failure-row';

const FAILURE: UpdateFailure = {
  step: 'download',
  reason: 'offline',
  error: 'fetch failed: getaddrinfo ENOTFOUND objects.githubusercontent.com',
  code: 'ENOTFOUND',
  path: null,
  at: '2026-12-04T10:15:00.000Z',
  fromVersion: '1.392.0',
  toVersion: '1.393.0',
  neededBytes: null,
  freeBytes: null,
};

const meta = {
  title: 'Settings/UpdateFailureRow',
  component: UpdateFailureRow,
  args: {
    failure: FAILURE,
    environment: {
      os: 'macOS 26.1',
      arch: 'arm64',
      installPath: '/Applications/Geniro.app',
      logPath:
        '/Users/me/Library/Application Support/Geniro/logs/update.log',
    },
    onRetry: fn(),
    onOpenLog: fn(),
  },
  decorators: [
    (story) => (
      <div className="max-w-[680px]">
        <SettingsPanel>{story()}</SettingsPanel>
      </div>
    ),
  ],
} satisfies Meta<typeof UpdateFailureRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Offline: Story = {};

export const DiskFull: Story = {
  args: {
    failure: {
      ...FAILURE,
      reason: 'disk-full',
      error:
        'the update needs 1932735283 bytes on the volume of /Users/me/Library/Application Support/Geniro/updates, and 524288000 are free',
      code: 'ENOSPC',
      neededBytes: 1_932_735_283,
      freeBytes: 524_288_000,
    },
  },
};

export const PutInPlaceFailed: Story = {
  args: {
    failure: {
      ...FAILURE,
      step: 'apply',
      reason: 'no-permission',
      error: "EPERM: operation not permitted, rename '/Applications/Geniro.app'",
      code: 'EPERM',
      path: '/Applications/Geniro.app',
    },
  },
};

export const Busy: Story = { args: { busy: true } };

export const PairedDevice: Story = { args: { remote: true } };
