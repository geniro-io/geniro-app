#!/usr/bin/env node
/**
 * `glab`, played for both ends of a sign-in to GitLab, and as much of GitLab as
 * it asks:
 *
 *   glab auth login --hostname <h> --stdin | --device    | logout | status --all --output json
 *   glab config get <key> --host <h>                     | set ssh_host
 *   glab api --method POST user/personal_access_tokens | DELETE personal_access_tokens/<id> | POST …/oauth/revoke
 *
 * Its logins stand in `~/.config/glab-cli/config.yml`, as the real one's do. The
 * Mac stand names a folder of its own instead (`FAKE_GLAB_HOME`, set by
 * `fake-vendors.mjs`). GitLab's tokens are `gitlab.json` beside it. A device
 * sign-in waits for `gitlab-typed` in the home folder. One host makes no token
 * for anybody: `git.stand.test`.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const HOME =
  process.env.FAKE_GLAB_HOME ?? join(homedir(), '.config', 'glab-cli');
const CONFIG = join(HOME, 'config.yml');
const GITLAB = join(HOME, 'gitlab.json');
const MAKES_NO_TOKEN = 'git.stand.test';
const [group, verb, ...rest] = process.argv.slice(2);
const args = [verb, ...rest];
const flag = (name) => args[args.indexOf(name) + 1];

const readJson = (file, none) =>
  existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : none;
/** JSON is YAML. */
const logins = readJson(CONFIG, {});
const gitlab = readJson(GITLAB, { made: 0, tokens: [], ended: [] });

function save(file, value) {
  mkdirSync(HOME, { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 });
}

function refuse(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

async function auth() {
  const host = flag('--hostname');
  switch (verb) {
    case 'status':
      process.stdout.write(
        JSON.stringify({
          hosts: Object.entries(logins).map(([name, { token }]) => ({
            host: name,
            state: 'success',
            user: 'stand',
            token_source: token === undefined ? 'none' : 'config',
          })),
        }),
      );
      return;
    case 'logout':
      delete logins[host];
      save(CONFIG, logins);
      return;
    case 'login':
      if (args.includes('--stdin')) {
        logins[host] = { token: readFileSync(0, 'utf8').trim() };
      } else {
        process.stderr.write(
          `! One-time code: STND-CODE\nOpen ${`https://${host}/oauth/device`} and type it\n`,
        );
        const typed = join(homedir(), 'gitlab-typed');
        while (!existsSync(typed)) {
          await sleep(300);
        }
        rmSync(typed);
        logins[host] = {
          token: 'stand-gitlab-session-of-a-server',
          is_oauth2: 'true',
          oauth2_issuing_client_id: 'stand-client',
        };
      }
      save(CONFIG, logins);
      if (args.includes('--setup-git-credential-helper')) {
        execFileSync('git', [
          'config',
          '--global',
          `credential.https://${host}.helper`,
          '!glab auth git-credential',
        ]);
      }
      return;
    default:
      refuse(`this glab is played by a script and does not know: auth ${verb}`);
  }
}

function config() {
  const host = flag('--host');
  if (verb === 'set') {
    logins[host] = { ...logins[host], [rest[0]]: rest[1] };
    save(CONFIG, logins);
    return;
  }
  process.stdout.write(`${logins[host]?.[rest[0]] ?? ''}\n`);
}

function api() {
  const host = process.env.GITLAB_HOST;
  const path = args.at(-1);
  const answer = (status, body) => {
    process.stdout.write(
      `HTTP/2.0 ${status} Played\r\nContent-Type: application/json\r\n\r\n${body === null ? '' : JSON.stringify(body)}`,
    );
    process.exitCode = status < 300 ? 0 : 1;
  };
  const sent = args.includes('--input')
    ? JSON.parse(readFileSync(0, 'utf8'))
    : null;
  if (logins[host] === undefined) {
    answer(401, { message: '401 Unauthorized' });
  } else if (path === 'user/personal_access_tokens') {
    if (host === MAKES_NO_TOKEN) {
      answer(400, { error: 'scopes is missing' });
      return;
    }
    gitlab.made += 1;
    const made = {
      id: gitlab.made,
      name: sent.name,
      token: `stand-gitlab-made-${gitlab.made}`,
      expires_at: sent.expires_at,
    };
    gitlab.tokens.push({ id: made.id, name: made.name });
    save(GITLAB, gitlab);
    answer(201, made);
  } else if (flag('--method') === 'DELETE') {
    const id = Number(path.split('/').at(-1));
    const known = gitlab.tokens.some((one) => one.id === id);
    gitlab.tokens = gitlab.tokens.filter((one) => one.id !== id);
    save(GITLAB, gitlab);
    answer(known ? 204 : 404, null);
  } else if (path === `https://${host}/oauth/revoke`) {
    gitlab.ended.push(host);
    save(GITLAB, gitlab);
    answer(200, {});
  } else {
    answer(404, { message: '404 Not Found' });
  }
}

if (group === '--version') {
  process.stdout.write('glab 1.141.0 (stand)\n');
} else if (group === 'auth') {
  await auth();
} else if (group === 'config') {
  config();
} else if (group === 'api') {
  api();
} else {
  refuse(
    `this glab is played by a script and does not know: ${[group, verb].join(' ')}`,
  );
}
