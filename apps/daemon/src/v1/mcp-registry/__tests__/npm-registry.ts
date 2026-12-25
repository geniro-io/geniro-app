import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { writeStdioServerScript } from './stdio-mcp-server';

export const NPX_FIXTURE = 'geniro-fixture-mcp';

export interface NpmRegistry {
  url: string;
  /** The paths npm asked for. */
  asked: string[];
  close(): Promise<void>;
}

/** An npm registry on loopback holding one package, {@link NPX_FIXTURE}: the stdio fixture server. */
export async function startNpmRegistry(): Promise<NpmRegistry> {
  const root = tempDir('npm-registry-');
  const folder = join(root, 'package');
  mkdirSync(folder);
  const script = writeStdioServerScript(folder);
  writeFileSync(script, `#!/usr/bin/env node\n${readFileSync(script, 'utf8')}`);
  chmodSync(script, 0o755);
  const manifest = {
    name: NPX_FIXTURE,
    version: '1.0.0',
    bin: { [NPX_FIXTURE]: 'stdio-mcp-server.mjs' },
  };
  writeFileSync(join(folder, 'package.json'), JSON.stringify(manifest));
  const archive = join(root, 'package.tgz');
  execFileSync('tar', ['-czf', archive, '-C', root, 'package']);
  const asked: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? '';
    asked.push(path);
    if (path.endsWith('.tgz')) {
      response.end(readFileSync(archive));
      return;
    }
    if (path !== `/${NPX_FIXTURE}`) {
      response.writeHead(404).end('{}');
      return;
    }
    response.setHeader('content-type', 'application/json');
    response.end(
      JSON.stringify({
        name: NPX_FIXTURE,
        'dist-tags': { latest: manifest.version },
        versions: {
          [manifest.version]: {
            ...manifest,
            dist: { tarball: `${url}package.tgz` },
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
