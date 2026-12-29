#!/usr/bin/env node
/**
 * A chat led by the `geniro` command from a machine that has no Geniro of its
 * own, over real `ssh`, to a server installed by install.sh. Only the model is
 * played (`fake-model.mjs`).
 *
 *   node scripts/build-server.mjs --arch arm64
 *   node scripts/remote-stand/program-flow.mjs release/server/geniro-server-<version>-linux-arm64.tar.gz [--keep]
 *
 * It puts up two stands of its own and takes them down, unless told to keep them.
 */
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';

import { playModel, until, withStands } from './own-stands.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { keep: { type: 'boolean', default: false } },
});
const [archive] = positionals;
if (archive === undefined) {
  throw new Error('use: program-flow.mjs <geniro-server-….tar.gz> [--keep]');
}

const COMMAND =
  'echo ran >> ~/began; while [ ! -e ~/go ]; do sleep 1; done; echo finished';
const QUESTION = {
  questions: [
    {
      question: 'Which clock?',
      header: 'Clock',
      multiSelect: false,
      options: [
        { label: 'UTC', description: 'The same everywhere' },
        { label: 'Local', description: 'As the wall clock' },
      ],
    },
  ],
};
const ASKED = [
  `@@ AskUserQuestion ${JSON.stringify(QUESTION)}`,
  `@@ Bash ${JSON.stringify({ command: COMMAND })}`,
  '@@ say All of it is done.',
].join('\n');
const WRITES = `@@ Write ${JSON.stringify({ file_path: '/home/geniro/work/new.txt', content: 'x' })}`;

const step = (text) => console.log(`- ${text}`);
const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;
const lines = (text) =>
  text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));

async function scenario([server, client]) {
  await playModel(server.there);
  const geniroThere = (words) => server.there(`geniro ${words}`);
  await until('Geniro on the server', () =>
    geniroThere('status --json').then(
      (status) => JSON.parse(status).problem === null,
      () => false,
    ),
  );
  const { sessionToken } = JSON.parse(
    await geniroThere(`pair --json --device flow --access ${randomUUID()}`),
  );
  await server.there(
    `read -r owner; curl -sf -o /dev/null -H "cookie: geniro_remote=$owner" -H 'content-type: application/json' -d '{"name":"Work","folder":"/home/geniro/work"}' http://127.0.0.1:47617/v1/projects`,
    `${sessionToken}\n`,
  );

  step('a machine without Geniro, with its own ssh key and the command alone');
  const host = await server.there("hostname -I | cut -d' ' -f1");
  assert.equal(
    await client.there(
      'command -v geniro; ls ~/.config/geniro 2>/dev/null; true',
    ),
    '',
  );
  const login = await client.there(
    "ssh-keygen -q -t ed25519 -N '' -f ~/.ssh/id_ed25519; cat ~/.ssh/id_ed25519.pub",
  );
  await server.there(`echo ${quoted(login)} >> ~/.ssh/authorized_keys`);
  await client.there(
    `ssh -o StrictHostKeyChecking=accept-new geniro@${host} true`,
  );
  await client.there(
    `tar -xzf - && mv ${basename(archive, '.tar.gz')} unpacked`,
    readFileSync(archive),
  );

  /** The command as the person there types it: what it printed, what it noted, how it ended. */
  const geniro = async (words, { stdin, before = '' } = {}) => {
    const [out, code, note] = (
      await client.there(
        `${before} ~/unpacked/bin/geniro ${words} >~/out 2>~/note; code=$?; cat ~/out; printf '\\0%s\\0' $code; cat ~/note`,
        stdin,
      )
    ).split('\0');
    return { code: Number(code), out, note };
  };

  step('it signs in with a key read from stdin, kept in a file of its own');
  const key = await geniroThere('keys create Flow --right run');
  assert.equal(
    (await geniro(`login --ssh geniro@${host}`, { stdin: 'geniro_other' }))
      .code,
    4,
  );
  const signedIn = await geniro(`login --ssh geniro@${host}`, { stdin: key });
  assert.equal(signedIn.code, 0, signedIn.note);
  assert.equal(
    await client.there('stat -c %a ~/.config/geniro/credentials.json'),
    '600',
  );

  step('it starts a chat and answers what the agent asks');
  const started = await geniro(`chat ${quoted(ASKED)} --agent claude`);
  assert.equal(started.code, 3, started.note);
  const [, chat, question] =
    /geniro answer (\S+) (\S+) "…"/.exec(started.note) ?? [];
  assert.ok(chat !== undefined, started.note);
  assert.equal((await geniro(`answer ${chat} ${question} UTC`)).code, 0);
  const wanted = await geniro(`watch ${chat} --json`);
  assert.equal(wanted.code, 3, wanted.note);
  const [, command] = /geniro answer \S+ (\S+) --allow/.exec(wanted.note) ?? [];
  assert.equal((await geniro(`answer ${chat} ${command} --allow`)).code, 0);
  await until(
    'the command to begin',
    async () =>
      (await server.there('cat ~/began 2>/dev/null || true')) === 'ran',
  );

  step('it is left, watches again, and its ssh is cut on the way');
  const seen = lines(wanted.out);
  const left = await geniro(`watch ${chat} --json --after ${seen.at(-1).seq}`, {
    before: 'timeout --foreground -s INT 5',
  });
  assert.match(left.note, new RegExp(`geniro watch ${chat} --after \\d+`));
  const between = lines(left.out);
  const last = [...seen, ...between].at(-1).seq;
  const watching = geniro(`watch ${chat} --json --after ${last}`);
  await until('its ssh', () => client.there("pgrep -f '^ssh .*-W' || true"));
  await client.there("pkill -f '^ssh .*-W'");
  await server.there('touch ~/go');
  const ended = await watching;
  assert.equal(ended.code, 0, ended.note);

  step('it was told every row of the journal once, and nothing ran twice');
  const told = [...seen, ...between, ...lines(ended.out)];
  assert.deepEqual(
    told,
    lines((await geniro(`read ${chat} --json`)).out).map(
      ({ at: _at, ...event }) => event,
    ),
  );
  const kept = JSON.parse(
    await server.there(
      `sqlite3 -readonly -json ~/.local/share/geniro/geniro.db "select seq, role, json_extract(payload, '$.text') as text from items where run_id = '${chat}' and kind = 'message' order by seq"`,
    ),
  );
  assert.deepEqual(
    told
      .filter(({ event }) => event === 'message')
      .map(({ seq, data }) => ({ seq, role: data.role, text: data.text })),
    kept,
  );
  assert.deepEqual(
    kept.map(({ text }) => text),
    [ASKED, 'All of it is done.'],
  );
  assert.equal(await server.there('cat ~/began'), 'ran');

  step('a change of a file waits for the person in Geniro, and Stop ends it');
  const writing = await geniro(`send ${chat} ${quoted(WRITES)}`);
  assert.equal(writing.code, 3, writing.note);
  assert.doesNotMatch(writing.note, /geniro answer/);
  assert.match((await geniro(`stop ${chat}`)).out, /Stopped/);
  assert.equal(await server.there('ls ~/work'), '');

  step('a revoked key opens nothing, and the server kept no copy of it');
  await geniroThere('keys revoke Flow');
  assert.equal((await geniro('list')).code, 4);
  const whereKept = (machine) =>
    machine.there(
      'read -r key; grep -rlF "$key" ~/.local/share/geniro ~/.config/geniro 2>/dev/null || true',
      `${key}\n`,
    );
  assert.match(await whereKept(client), /^\S+credentials\.json$/);
  assert.equal(await whereKept(server), '');
}

step('a server with Geniro installed on it, and a second machine');
await withStands(
  [{ archive, memory: '3g' }, { memory: '1g' }],
  values.keep,
  scenario,
);
