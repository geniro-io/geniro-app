import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

import { z } from 'zod';

import { runCli } from '../cli-run';
import { askGit } from '../machine-code/code-git';
import { sshPlaceOf } from '../repository-source';

const GLAB_FOR_HOST =
  /^credential\.https:\/\/(?<host>[^\s/]+)\.helper\s.*\bglab\b/u;
const TIMEOUT_MS = 15_000;
const ANSWER_MAX_BYTES = 4 * 1024 * 1024;

const projectSchema = z.object({
  ssh_url_to_repo: z.string(),
  http_url_to_repo: z.string(),
});

/**
 * The HTTPS address of a repository the Mac reaches by SSH, on a GitLab this
 * machine is signed in to: git is let in there by what `glab` holds, and by
 * SSH it has no key. Two servers may stand behind one name, each with a project
 * of that path, so the GitLab itself has to name the SSH address of the Mac as
 * this project's. Null where none of them does, or more than one.
 */
export async function gitlabWebAddressOf(
  remote: string,
): Promise<string | null> {
  const place = sshPlaceOf(remote);
  if (place === null) {
    return null;
  }
  const named = await Promise.all(
    (await hostsOfGlab()).map((host) => webAddressAt(host, place)),
  );
  const [address, ...others] = named.filter((one) => one !== null);
  return address === undefined || others.length > 0 ? null : address;
}

/** The hosts git asks `glab` about. */
async function hostsOfGlab(): Promise<string[]> {
  const said = await askGit(
    [
      'config',
      '--global',
      '--get-regexp',
      '^credential\\.https://.*\\.helper$',
    ],
    { cwd: homedir() },
  );
  const hosts = (said ?? '')
    .split('\n')
    .flatMap(
      (line) => GLAB_FOR_HOST.exec(line)?.groups?.host?.toLowerCase() ?? [],
    );
  return [...new Set(hosts)];
}

async function webAddressAt(
  host: string,
  { address, path }: { address: string; path: string },
): Promise<string | null> {
  const { stdout } = await runCli(
    'glab',
    ['api', `projects/${encodeURIComponent(path)}`],
    {
      cwd: homedir(),
      env: {
        ...process.env,
        // `--hostname` takes no port.
        GITLAB_HOST: host,
        // A token of the service itself is of one host, and which one it does not say.
        GITLAB_TOKEN: '',
        GITLAB_ACCESS_TOKEN: '',
        OAUTH_TOKEN: '',
        GLAB_CHECK_UPDATE: 'false',
        PATH: [join(homedir(), '.local', 'bin'), process.env.PATH ?? ''].join(
          delimiter,
        ),
      },
      timeout: TIMEOUT_MS,
      maxBuffer: ANSWER_MAX_BYTES,
    },
  );
  const project = projectSchema.safeParse(parsed(stdout));
  return project.success &&
    sshPlaceOf(project.data.ssh_url_to_repo)?.address === address &&
    project.data.http_url_to_repo.startsWith(`https://${host}/`)
    ? project.data.http_url_to_repo
    : null;
}

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}
