#!/usr/bin/env node
/**
 * A server that sets itself up, with the real app on both ends. Two servers are
 * added to one Mac: the first asks for two sign-ins in the browser and a code for
 * GitHub, the second for none, and the real Claude Code and Codex answer on both by what the Mac
 * gave. Every vendor is played (`fake-vendors.mjs`, `fake-openai.mjs`): no
 * account, Keychain or `gh` of the user is read.
 *
 *   node scripts/remote-stand/setup-flow.mjs release/server/geniro-server-<version>-linux-<arch>.tar.gz [--keep]
 *
 * `--keep` leaves the servers and the Mac stand up, and prints its launch id.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import { STANDS_ROOT } from '../stand/lib.mjs';
import { markOf, playMac, playServer } from './fake-vendors.mjs';
import { repository, until, withStands } from './own-stands.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { keep: { type: 'boolean', default: false } },
});
const [archive] = positionals;
if (archive === undefined) {
  throw new Error('use: setup-flow.mjs <geniro-server-….tar.gz> [--keep]');
}

const WORKTREE = resolve(import.meta.dirname, '..', '..');
const step = (text) => console.log(`- ${text}`);
const script = (name, ...args) =>
  execFileSync(
    process.execPath,
    [join(WORKTREE, 'scripts', 'stand', name), ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  ).trim();

const started = [];
const said = mkdtempSync(join(tmpdir(), 'geniro-setup-flow-'));

/** A program of ours that lives as long as the stands, and the file with its words. */
function background(command, args, env = {}) {
  const file = join(said, String(started.length));
  const out = openSync(file, 'w');
  started.push(
    spawn(command, args, {
      detached: true,
      stdio: ['ignore', out, 'inherit'],
      env: { ...process.env, ...env },
    }),
  );
  closeSync(out);
  return file;
}

const lineOf = (file) =>
  until(
    'a program to speak',
    () => /^(.*)\n/.exec(readFileSync(file, 'utf8'))?.[1],
  );

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

async function openAi() {
  const port = await freePort();
  await lineOf(
    background(
      process.execPath,
      [join(import.meta.dirname, 'fake-model.mjs')],
      { FAKE_MODEL_PORT: String(port) },
    ),
  );
  const origin = await lineOf(
    background(process.execPath, [
      join(import.meta.dirname, 'fake-openai.mjs'),
      `http://127.0.0.1:${port}`,
    ]),
  );
  return {
    origin,
    played: async (change = '') =>
      (await fetch(`${origin}/played?${change}`)).json(),
  };
}

let launchId = null;

function newProfile({ cliPaths }) {
  const profile = join(
    STANDS_ROOT,
    `setup-flow-${randomBytes(4).toString('hex')}`,
  );
  mkdirSync(profile, { recursive: true });
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({ cliPaths }));
  return profile;
}

function macApp(mac, profile) {
  process.env.GENIRO_STAND_VENDORS = mac.folder;
  ({ launchId } = JSON.parse(
    script(
      'boot.mjs',
      WORKTREE,
      '--built',
      '--remote-access',
      '--profile',
      profile,
    ),
  ));
  const page = (code) => JSON.parse(script('cdp.mjs', launchId, 'eval', code));
  const { host, port, token } = page('window.geniro.getDaemonHandle()');
  const ask = async (method, path, body, more = {}) => {
    const response = await fetch(`http://${host}:${port}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...more,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? null : JSON.parse(text),
    };
  };
  const rows = async (machine) => {
    const { machines } = (await ask('GET', '/v1/machine-setup')).body;
    const found = machines.find(({ machineId }) => machineId === machine);
    return {
      running: found?.running ?? true,
      ...Object.fromEntries((found?.rows ?? []).map((row) => [row.id, row])),
    };
  };
  return {
    profile,
    page,
    ask,
    rows,
    press: async (machine, row, kind, host) => {
      const { status, body } = await ask(
        'POST',
        `/v1/machine-setup/${machine}/press`,
        { row, kind, ...(host === undefined ? {} : { host }) },
      );
      assert.equal(status, 204, JSON.stringify(body));
    },
    /** Waits for the rows to stand as `wanted` names them. */
    stands: async (machine, wanted) => {
      let last = null;
      try {
        return await until(JSON.stringify(wanted), async () => {
          last = await rows(machine);
          return (
            Object.entries(wanted).every(
              ([id, state]) => last[id]?.state === state,
            ) && last
          );
        });
      } catch (error) {
        console.log(JSON.stringify(last, null, 2));
        throw error;
      }
    },
    add: async (server) => {
      const added = page(
        `window.geniro.addMachine(${JSON.stringify({ line: await server.line(), address: null })})`,
      );
      assert.ok(added.ok, added.problem);
      return added.machine.id;
    },
    remove: (id) => page(`window.geniro.removeMachine(${JSON.stringify(id)})`),
  };
}

async function scenario(servers) {
  const vendor = await openAi();
  const folder = join(
    realpathSync(mkdtempSync(join(tmpdir(), 'geniro-vendors-'))),
    'vendors',
  );
  const mac = { folder, ...playMac(folder, vendor.origin) };
  const { port } = new URL(vendor.origin);
  const { folder: shelf, serveTo } = repository();
  for (const { there, address, path } of servers) {
    await serveTo(there);
    await playServer(there, 'http://127.0.0.1:8099');
    background(join(path, 'ssh'), [
      '-N',
      '-o',
      'ExitOnForwardFailure=yes',
      '-R',
      `${port}:127.0.0.1:${port}`,
      address,
    ]);
    await until(
      'OpenAI to be reached from there',
      async () =>
        (await there(
          `node -e "fetch('${vendor.origin}/played').then(() => console.log('yes'), () => console.log('no'))"`,
        )) === 'yes',
    );
  }
  const [first, second] = servers;
  const profile = newProfile(mac);
  let app = macApp(mac, profile);
  if (values.keep) {
    console.log(`the Mac stand: ${launchId}, its vendors: ${folder}`);
  }
  const chatOn = async (machine, agentKind) => {
    const runId = randomUUID();
    const made = await app.ask('POST', '/v1/chats', {
      runId,
      agentKind,
      cwd: shelf,
      approval: 'auto',
      location: `machine:${machine}`,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return made.body.id;
  };
  /** One turn of an agent there, and what it answered. */
  const turn = async (machine, agentKind, text) => {
    const runId = await chatOn(machine, agentKind);
    const said = await app.ask('POST', `/v1/chats/${runId}/messages`, {
      text,
      clientMessageId: randomUUID(),
    });
    assert.equal(said.status, 201, JSON.stringify(said.body));
    const ended = await until('the turn to end', async () => {
      const [row] = (await app.ask('GET', `/v1/chats?runId=${runId}`)).body;
      return ['completed', 'failed'].includes(row?.status) && row;
    });
    const items = JSON.stringify(
      (await app.ask('GET', `/v1/chats/${runId}/items`)).body.items,
    );
    assert.equal(ended.status, 'completed', items.slice(-1500));
    return items;
  };
  /** Which tokens Claude started with there since this was last asked, each once. */
  const turnsThere = async ({ there }) =>
    (await there('cat ~/claude-turns; rm ~/claude-turns'))
      .split('\n')
      .filter((mark, at, all) => all.indexOf(mark) === at);

  // Shorter than Geniro renews ahead, so every ask of codex is a renewal.
  await vendor.played('lifetime=300');

  step('the first server: two sign-ins in the browser, asked for by name');
  const one = await app.add(first);
  const asked = await app.stands(one, {
    agents: 'done',
    github: 'optional',
    gitlab: 'needs-you',
    claude: 'needs-you',
    codex: 'needs-you',
  });
  assert.deepEqual(
    asked.claude.actions.map(({ label }) => label),
    ['Sign in to Claude', 'This server only'],
  );
  assert.deepEqual(
    asked.codex.actions.map(({ label }) => label),
    ['Continue with ChatGPT', 'This server only'],
  );
  assert.match(await first.there('cat ~/installs'), /cursor-agent/);
  assert.match(await first.there('cat ~/installs'), /grok/);
  assert.equal(asked['cursor-agent'].state, 'needs-you');
  console.log(`    Cursor: ${asked['cursor-agent'].note}`);
  assert.equal(asked.grok.state, 'optional', JSON.stringify(asked.grok));
  assert.equal(mac.askedClaude(), 0);

  step(
    'GitHub asks for one code for every server, and the Mac keeps its login',
  );
  assert.equal(mac.askedGithub(), 0);
  await app.press(one, 'github', 'grant');
  const typing = await until('the code of GitHub', async () => {
    const { signIn } = (await app.rows(one)).github;
    return signIn.standing === 'code' && signIn.code;
  });
  assert.deepEqual(typing, {
    host: 'github.com',
    code: 'STAN-DHUB',
    url: 'https://github.com/login/device',
    minutes: 15,
  });
  mac.typeGithubCode();
  await app.stands(one, { github: 'done' });

  step(
    'GitLab: a token of the server’s own with no press, and a code where none is made',
  );
  const glabBefore = mac.glabConfig();
  const hostsOf = ({ gitlab }) =>
    Object.fromEntries(
      gitlab.signIn.hosts.map(({ host, state }) => [host, state]),
    );
  assert.deepEqual(
    hostsOf(asked),
    { 'git.stand.test': 'code', 'gitlab.com': 'in' },
    JSON.stringify(asked.gitlab),
  );
  assert.equal(mac.gitlabTokens().length, 1);
  await app.press(one, 'gitlab', 'sign-in', 'git.stand.test');
  const onServer = await until('the code of GitLab', async () => {
    const { signIn } = (await app.rows(one)).gitlab;
    return signIn.standing === 'code' && signIn.code;
  });
  assert.equal(onServer.url, 'https://git.stand.test/oauth/device');
  await first.there('touch ~/gitlab-typed');
  assert.deepEqual(hostsOf(await app.stands(one, { gitlab: 'done' })), {
    'git.stand.test': 'in',
    'gitlab.com': 'in',
  });
  assert.equal(
    await first.there(
      'git config --global --get credential.https://gitlab.com.helper',
    ),
    '!glab auth git-credential',
  );

  step(
    'no git name on the Mac either: it says so, and takes it once it is there',
  );
  assert.equal(asked.owner.state, 'needs-you');
  execFileSync('git', [
    'config',
    '--file',
    join(app.profile, 'home', '.gitconfig'),
    'user.name',
    'Stand Owner',
  ]);
  execFileSync('git', [
    'config',
    '--file',
    join(app.profile, 'home', '.gitconfig'),
    'user.email',
    'owner@example.test',
  ]);
  await until('the name to arrive', async () => {
    if ((await app.rows(one)).owner.state === 'needs-you') {
      await app.press(one, 'owner', 'retry');
      await sleep(3000);
    }
    return (await app.rows(one)).owner.state === 'done';
  });
  assert.equal(
    await first.there('git config --global user.email'),
    'owner@example.test',
  );

  step('a sign-in given up says so and is asked again');
  writeFileSync(join(folder, 'claude-declines'), '');
  await app.press(one, 'claude', 'grant');
  const declined = await until('the refusal', async () => {
    const { claude } = await app.rows(one);
    return (
      claude.state !== 'working' &&
      /before it was finished/.test(claude.note) &&
      claude
    );
  });
  console.log(`    ${declined.note}`);
  rmSync(join(folder, 'claude-declines'));

  step(
    'two presses, a first ChatGPT code refused among them, and every agent signed in on the Mac works there',
  );
  await app.press(one, 'claude', 'grant');
  await vendor.played('refuse=1');
  await app.press(one, 'codex', 'grant');
  await app.stands(one, {
    agents: 'done',
    owner: 'done',
    github: 'done',
    claude: 'done',
    codex: 'done',
  });
  const spoken = {
    claude: mac.askedClaude(),
    pages: (await vendor.played()).pages,
  };
  assert.equal((await vendor.played()).registered, 1);
  assert.match(
    await turn(one, 'claude', '@@ say Claude is here.'),
    /Claude is here/,
  );
  assert.deepEqual(await turnsThere(first), [markOf(mac.tokens.claude())]);
  assert.match(
    await turn(one, 'codex', '@@ say Codex is here.'),
    /Codex is here/,
  );
  assert.ok(
    (await vendor.played()).answers > 0,
    'codex answered past the plan',
  );
  assert.equal(
    await first.there('cat ~/.config/gh/hosts.yml | grep -c stand-github'),
    '1',
  );
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  assert.match(
    await turn(
      one,
      'claude',
      `@@ Bash ${JSON.stringify({ command: 'echo zone=$TZ' })}`,
    ),
    new RegExp(`zone=${zone.replace('/', '.')}`),
  );

  step(
    'the second server: no page opens there by itself, and an installer that failed stops no other step',
  );
  await second.there('touch ~/installers-down');
  const two = await app.add(second);
  const failed = await app.stands(two, {
    agents: 'failed',
    github: 'done',
    claude: 'done',
    codex: 'needs-you',
  });
  console.log(`    ${failed.agents.note}`);
  assert.equal((await vendor.played()).pages, spoken.pages);
  await second.there('rm ~/installers-down');
  await app.press(two, 'agents', 'retry');
  await app.press(two, 'codex', 'grant');
  await app.stands(two, {
    agents: 'done',
    owner: 'done',
    github: 'done',
    claude: 'done',
    codex: 'done',
  });
  assert.equal(mac.askedClaude(), spoken.claude);
  assert.equal(mac.askedGithub(), 1, 'GitHub asked for a second code');
  assert.equal(mac.gitlabTokens().length, 2);
  assert.equal(mac.glabConfig(), glabBefore);
  const both = await vendor.played();
  assert.equal(both.registered, 1, 'Geniro was registered a second time');
  assert.equal(both.sessions, 2, 'the servers share one ChatGPT session');
  assert.match(await turn(two, 'claude', '@@ say Two too.'), /Two too/);
  assert.deepEqual(await turnsThere(second), [markOf(mac.tokens.claude())]);
  assert.match(await turn(two, 'codex', '@@ say And Codex.'), /And Codex/);

  step('no token stands where it should not');
  for (const { there } of servers) {
    const taken = await there(
      'sudo bash -s',
      `grep -rlE '${mac.tokens.ofMac.join('|')}' /home/geniro /tmp /var/log 2>/dev/null\ntrue`,
    );
    assert.equal(taken, '', `a login of the Mac stands on a server: ${taken}`);
  }
  const secrets = [
    mac.tokens.github,
    'stand-gitlab-made-',
    'stand-gitlab-session-',
    mac.tokens.claude(),
    'stand-openai-access-',
    'stand-openai-refresh-',
  ];
  for (const { there } of servers) {
    // By stdin: sudo writes the command it runs into the journal.
    const where = await there(
      'sudo bash -s',
      `grep -rlE '${secrets.join('|')}' /home/geniro /tmp /var/log 2>/dev/null | sort
journalctl --no-pager | grep -cE '${secrets.join('|')}'
cat /proc/[0-9]*/cmdline 2>/dev/null | tr '\\0' ' ' | sed 's/grep -[a-zA-Z]* [^ ]*//g' | grep -cE '${secrets.join('|')}'
true`,
    );
    console.log(where.replace(/^/gm, '    '));
    const [files, counts] = [
      where.split('\n').slice(0, -2),
      where.split('\n').slice(-2),
    ];
    assert.deepEqual(files, [
      '/home/geniro/.config/gh/hosts.yml',
      '/home/geniro/.config/glab-cli/config.yml',
    ]);
    assert.deepEqual(counts, ['0', '0']);
    assert.equal(
      await there(
        'stat -c %a ~/.local/share/geniro/secrets.json ~/.config/gh/hosts.yml ~/.config/glab-cli/config.yml | sort -u',
      ),
      '600',
    );
  }
  const onMac = execFileSync(
    '/bin/sh',
    ['-c', `grep -rlE '${secrets.join('|')}' '${app.profile}' || true`],
    { encoding: 'utf8' },
  ).trim();
  assert.equal(onMac, '', `a token stands in the Mac's profile: ${onMac}`);
  const taken = await app.ask('PUT', '/v1/machine-intake/logins/claude', {
    grant: {},
  });
  assert.ok(taken.status >= 400, 'a Mac takes a sign-in');

  step(
    'a sign-in of its own, through the browser of this Mac: the token leaves that server alone',
  );
  await app.press(two, 'claude', 'sign-in');
  await until('its own sign-in', async () =>
    /Signed in on this server/.test((await app.rows(two)).claude.note ?? ''),
  );
  assert.match(await turn(two, 'claude', '@@ say By myself.'), /By myself/);
  assert.deepEqual(await turnsThere(second), ['none']);
  assert.match(
    await turn(one, 'claude', '@@ say Still by the token.'),
    /Still by the token/,
  );
  assert.deepEqual(await turnsThere(first), [markOf(mac.tokens.claude())]);

  step('a page with no way back is finished in the browser alone');
  await app.press(two, 'cursor-agent', 'sign-in');
  await until('its page to be opened', () =>
    mac.pages().some((page) => page.endsWith('/cursor-agent')),
  );
  await second.there('touch ~/cursor-agent-approved');
  await app.stands(two, { 'cursor-agent': 'done' });

  step(
    'a paired phone signs in the agent of a chat there, with no page opened on this Mac',
  );
  const opened = mac.pages().length;
  const phone = { 'x-geniro-via': 'remote' };
  const setup = `/v1/machine-setup/${two}/press`;
  for (const [row, kind] of [
    ['grok', 'sign-in'],
    ['agents', 'retry'],
  ]) {
    assert.equal(
      (await app.ask('POST', setup, { row, kind }, phone)).status,
      403,
    );
  }
  const signIns = `/v1/chats/${await chatOn(two, 'grok')}/sign-ins`;
  const begin = (agent) => app.ask('POST', signIns, { agent }, phone);
  assert.equal((await begin('claude')).status, 404);
  assert.equal((await begin('grok')).status, 204);
  await until('the page for the phone', async () =>
    /\/grok\?/.test((await app.rows(two)).grok.page ?? ''),
  );
  await second.there('touch ~/grok-approved');
  await app.stands(two, { grok: 'done' });
  assert.equal(mac.pages().length, opened);

  step('with the Mac away, the server renews its own ChatGPT session');
  script('stop.mjs', WORKTREE, '--launch', launchId);
  launchId = null;
  const { renewals } = await vendor.played();
  const helper = await first.there(
    `node=$(readlink -f /opt/geniro/current)/node/bin/node; token=$($node "$(find -L /opt/geniro/current -name codex-session-token.js | head -1)" ~/.local/share/geniro) && $node -e "fetch('${vendor.origin}/v1/models', { headers: { authorization: 'Bearer ' + process.argv[1] } }).then(({ status }) => console.log(status))" "$token"`,
  );
  assert.equal(helper, '200');
  assert.equal((await vendor.played()).renewals, renewals + 1);
  assert.equal(
    (await vendor.played()).refused,
    0,
    'a token was used twice or after its end',
  );

  step('the Mac is back: nothing is asked again');
  app = macApp(mac, profile);
  await app.stands(one, {
    agents: 'done',
    owner: 'done',
    github: 'done',
    claude: 'done',
    codex: 'done',
  });
  assert.equal(mac.askedClaude(), spoken.claude);
  assert.equal(mac.askedGithub(), 1);
  assert.equal(mac.gitlabTokens().length, 2);
  assert.equal((await vendor.played()).sessions, 2);

  if (values.keep) {
    return;
  }
  step('Remove takes back what was given, and the ChatGPT session with it');
  console.log(`    ${JSON.stringify(app.remove(one))}`);
  assert.equal(
    await first.there('cat ~/.config/gh/hosts.yml 2>/dev/null || echo gone'),
    'gone',
  );
  assert.deepEqual(
    JSON.parse(await first.there('cat ~/.local/share/geniro/secrets.json'))[
      'geniro.held-login'
    ],
    {},
  );
  assert.equal((await vendor.played()).revoked, 1);
  assert.deepEqual(
    Object.keys(
      JSON.parse(await first.there('cat ~/.config/glab-cli/config.yml')),
    ),
    ['git.stand.test'],
    'a sign-in made on the server itself is its own, and stays',
  );
  await until(
    'its GitLab token to be revoked',
    () => mac.gitlabTokens().length === 1,
  );
  await app.stands(two, { claude: 'done', codex: 'done' });

  step('the token of a server that answers nobody is revoked all the same');
  await second.there('sudo systemctl stop geniro');
  console.log(`    ${JSON.stringify(app.remove(two))}`);
  await until(
    'its GitLab token to be revoked',
    () => mac.gitlabTokens().length === 0,
  );
  assert.deepEqual(
    (await app.ask('GET', '/v1/machine-setup')).body.unrevoked,
    [],
  );
  assert.equal(mac.glabConfig(), glabBefore);
}

try {
  step('two machines with Geniro, and this app on a stand beside them');
  await withStands(
    [
      { archive, memory: '2g' },
      { archive, memory: '2g' },
    ],
    values.keep,
    scenario,
  );
} finally {
  if (launchId !== null && !values.keep) {
    script('stop.mjs', WORKTREE, '--launch', launchId);
  }
  for (const child of started) {
    if (values.keep) {
      child.unref();
    } else {
      child.kill();
    }
  }
  if (values.keep) {
    console.log(
      `the Mac stand: ${launchId}, what plays the vendors: ${started.map(({ pid }) => pid).join(' ')}`,
    );
  }
}
