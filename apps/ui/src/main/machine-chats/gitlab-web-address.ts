import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

import { runCli } from '../cli-run';
import { askGit } from '../machine-code/code-git';
import { sshPlaceOf } from '../repository-source';

const HELPER_OF_HOST = /^credential\.https:\/\/(?<host>[^\s/]+)\.helper\s+\S/u;
const TIMEOUT_MS = 10_000;

/**
 * The HTTPS address of a repository the Mac reaches by SSH, on a GitLab this
 * machine is signed in to: git is let in there by what `glab` holds, and by
 * SSH it has no key. Null where it is signed in to no such host.
 */
export async function gitlabWebAddressOf(
  remote: string,
): Promise<string | null> {
  const place = sshPlaceOf(remote);
  if (place === null) {
    return null;
  }
  const hosts = await hostsWithHelper();
  const host =
    hosts.find((one) => one.replace(/:\d+$/u, '') === place.host) ??
    (await hostBySshName(hosts, place.host));
  return host === null ? null : `https://${host}/${place.path}.git`;
}

/** The hosts git asks a program of their own about. */
async function hostsWithHelper(): Promise<string[]> {
  const said = await askGit(
    [
      'config',
      '--global',
      '--get-regexp',
      '^credential\\.https://.*\\.helper$',
    ],
    { cwd: homedir() },
  );
  return [
    ...new Set(
      (said ?? '')
        .split('\n')
        .flatMap(
          (line) =>
            HELPER_OF_HOST.exec(line)?.groups?.host?.toLowerCase() ?? [],
        ),
    ),
  ];
}

/** A GitLab may answer SSH under another name than its pages; `glab` was told it with the sign-in. */
async function hostBySshName(
  hosts: readonly string[],
  sshName: string,
): Promise<string | null> {
  for (const host of hosts) {
    const { stdout } = await runCli(
      'glab',
      ['config', 'get', 'ssh_host', '--host', host],
      {
        cwd: homedir(),
        env: {
          ...process.env,
          PATH: [join(homedir(), '.local', 'bin'), process.env.PATH ?? ''].join(
            delimiter,
          ),
        },
        timeout: TIMEOUT_MS,
        maxBuffer: 64 * 1024,
      },
    );
    if (stdout.trim().toLowerCase() === sshName) {
      return host;
    }
  }
  return null;
}
