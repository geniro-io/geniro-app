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

const projectsSchema = z.array(
  z.object({ ssh_url_to_repo: z.string(), http_url_to_repo: z.string() }),
);

/**
 * The HTTPS address of a repository the Mac reaches by SSH, on a GitLab this
 * machine is signed in to: git is let in there by what `glab` holds, and by
 * SSH it has no key. A GitLab names one SSH login, host and port in every
 * project, so any project of its user says which that is. The name of this one
 * is told to none of them. Null where no GitLab answers at the SSH address of
 * the Mac, or more than one does.
 */
export async function gitlabWebAddressOf(
  remote: string,
): Promise<string | null> {
  const place = sshPlaceOf(remote);
  if (place === null) {
    return null;
  }
  const named = await Promise.all(
    (await hostsOfGlab()).map((host) => webRootOf(host, place.server)),
  );
  const [root, ...others] = named.filter((one) => one !== null);
  return root === undefined || others.length > 0
    ? null
    : `${root}/${place.path}.git`;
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

/** Where the projects of this GitLab are over HTTPS, when it is the one that answers at `server` by SSH. */
async function webRootOf(host: string, server: string): Promise<string | null> {
  const { stdout } = await runCli(
    'glab',
    ['api', 'projects?membership=true&simple=true&per_page=1'],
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
  const any = projectsSchema.safeParse(parsed(stdout)).data?.[0];
  const there = sshPlaceOf(any?.ssh_url_to_repo ?? '');
  const web = any?.http_url_to_repo ?? '';
  const end = `/${there?.path}.git`;
  return there?.server === server &&
    web.startsWith(`https://${host}/`) &&
    web.endsWith(end)
    ? web.slice(0, -end.length)
    : null;
}

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}
