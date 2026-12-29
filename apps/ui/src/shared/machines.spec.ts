import { expect, it } from 'vitest';

import { serverInstallCommand } from './machines';

const INSTALLER = 'https://raw.githubusercontent.com/geniro-io/geniro-app';

it.each(['1.4.0', '1.5.0-beta.2'])(
  'puts on a server the version this app is (%s), with the script of that version',
  (version) => {
    expect(serverInstallCommand(version)).toBe(
      `curl -fsSL ${INSTALLER}/v${version}/scripts/install.sh | GENIRO_VERSION=v${version} bash`,
    );
  },
);

it('names no command for a build nobody released', () => {
  expect(serverInstallCommand('0.1.0')).toBeNull();
});
