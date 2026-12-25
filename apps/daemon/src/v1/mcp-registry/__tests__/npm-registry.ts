import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { writeStdioServerScript } from './stdio-mcp-server';

export const NPX_FIXTURE = 'geniro-fixture-mcp';
/** What the install step of {@link NPX_FIXTURE} asks `npx` for: it runs the script named to it, from the folder it is called in. */
const SETUP_RUNNER = 'geniro-fixture-runner';
export const SETUP_SCRIPT = 'scripts/setup.cjs';
/** The variable naming the file where the install step leaves the folder it ran in. */
export const SETUP_LOG_ENV = 'FIXTURE_SETUP_LOG';

export interface NpmRegistry {
  url: string;
  /** The paths npm asked for. */
  asked: string[];
  close(): Promise<void>;
}

interface Published {
  manifest: { name: string; version: string } & Record<string, unknown>;
  archive: string;
}

function publish(
  manifest: Published['manifest'],
  write: (folder: string) => void,
): Published {
  const root = tempDir('npm-registry-');
  const folder = join(root, 'package');
  mkdirSync(folder);
  write(folder);
  writeFileSync(join(folder, 'package.json'), JSON.stringify(manifest));
  const archive = join(root, 'package.tgz');
  execFileSync('tar', ['-czf', archive, '-C', root, 'package']);
  return { manifest, archive };
}

function publishServer(setupWithNpx: boolean): Published {
  return publish(
    {
      name: NPX_FIXTURE,
      version: '1.0.0',
      bin: { [NPX_FIXTURE]: 'stdio-mcp-server.mjs' },
      ...(setupWithNpx
        ? {
            scripts: { postinstall: `npx -y ${SETUP_RUNNER} ${SETUP_SCRIPT}` },
            hasInstallScript: true,
          }
        : {}),
    },
    (folder) => {
      const script = writeStdioServerScript(folder);
      writeFileSync(
        script,
        `#!/usr/bin/env node\n${readFileSync(script, 'utf8')}`,
      );
      chmodSync(script, 0o755);
      mkdirSync(join(folder, 'scripts'));
      writeFileSync(
        join(folder, SETUP_SCRIPT),
        `require('node:fs').writeFileSync(process.env.${SETUP_LOG_ENV}, process.cwd());\n`,
      );
    },
  );
}

function publishRunner(): Published {
  return publish(
    {
      name: SETUP_RUNNER,
      version: '1.0.0',
      bin: { [SETUP_RUNNER]: 'run.cjs' },
    },
    (folder) =>
      writeFileSync(
        join(folder, 'run.cjs'),
        "#!/usr/bin/env node\nrequire(require('node:path').resolve(process.argv[2]));\n",
        { mode: 0o755 },
      ),
  );
}

/**
 * An npm registry on loopback holding {@link NPX_FIXTURE}, the stdio fixture
 * server; with `setupWithNpx` its install step runs a script of its own through `npx`.
 */
export async function startNpmRegistry(
  options: { setupWithNpx?: boolean } = {},
): Promise<NpmRegistry> {
  const published = [
    publishServer(options.setupWithNpx === true),
    publishRunner(),
  ];
  const asked: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? '';
    asked.push(path);
    const found = published.find(({ manifest }) =>
      [`/${manifest.name}`, `/${manifest.name}.tgz`].includes(path),
    );
    if (found === undefined) {
      response.writeHead(404).end('{}');
      return;
    }
    const { manifest, archive } = found;
    if (path.endsWith('.tgz')) {
      response.end(readFileSync(archive));
      return;
    }
    response.setHeader('content-type', 'application/json');
    response.end(
      JSON.stringify({
        name: manifest.name,
        'dist-tags': { latest: manifest.version },
        time: { [manifest.version]: '2024-01-01T00:00:00.000Z' },
        versions: {
          [manifest.version]: {
            ...manifest,
            dist: { tarball: `${url}${manifest.name}.tgz` },
          },
        },
      }),
    );
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  return {
    url,
    asked,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
