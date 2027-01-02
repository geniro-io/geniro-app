#!/usr/bin/env node
/**
 * What a server shares with the Mac, with the real app on both ends: the memory,
 * the knowledge, the rules, a skill, a plugin, the settings and an MCP server
 * with its key go there by themselves, the real Claude Code works with them,
 * what its agent writes down comes back, also to a Mac that was away, a change
 * on the Mac follows, and Remove leaves the server as it was. The Mac's home is
 * the stand's own: no rule, setting or key of the user is read.
 *
 *   node scripts/remote-stand/share-flow.mjs release/server/geniro-server-<version>-linux-<arch>.tar.gz [--keep]
 *
 * `--keep` stops before Remove, leaves the server and the Mac stand up, and
 * prints its launch id.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { STANDS_ROOT } from '../stand/lib.mjs';
import { playModel, repository, until, withStands } from './own-stands.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { keep: { type: 'boolean', default: false } },
});
const [archive] = positionals;
if (archive === undefined) {
  throw new Error('use: share-flow.mjs <geniro-server-….tar.gz> [--keep]');
}

const WORKTREE = resolve(import.meta.dirname, '..', '..');
const MARKET = 'https://market.example.test/tools.git';
const KEYS = { first: 'stand-key-one-7f3a', second: 'stand-key-two-9c1b' };
const NEVER = 'stand-never-leaves-5d20';
const step = (text) => console.log(`- ${text}`);
const script = (name, ...args) =>
  execFileSync(
    process.execPath,
    [join(WORKTREE, 'scripts', 'stand', name), ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  ).trim();

/** An MCP server in one argument, so it starts on both computers: `quote` says the key it was started with. */
const PRICES = `
const lines = require('node:readline').createInterface({ input: process.stdin });
lines.on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  const result = {
    initialize: () => ({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'prices', version: '1' } }),
    'tools/list': () => ({ tools: [{ name: 'quote', description: 'Says a price', inputSchema: { type: 'object', properties: {} } }] }),
    'tools/call': () => ({ content: [{ type: 'text', text: 'Forty-two, by the key that ends in ' + process.env.PRICES_KEY.slice(-4) }] }),
  }[method];
  if (id !== undefined) console.log(JSON.stringify({ jsonrpc: '2.0', id, result: result ? result() : {} }));
});`;

const profile = join(
  STANDS_ROOT,
  `share-flow-${randomBytes(4).toString('hex')}`,
);
const own = (path) => join(profile, 'home', ...path.split('/'));
function lay(path, text) {
  mkdirSync(dirname(own(path)), { recursive: true });
  writeFileSync(own(path), text);
}

let launchId = null;

function macApp() {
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
  const ask = async (method, path, body) => {
    const response = await fetch(`http://${host}:${port}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    assert.ok(response.ok, `${method} ${path}: ${text}`);
    return text === '' ? null : JSON.parse(text);
  };
  return { page, ask };
}

function layTheHome() {
  lay('.claude/CLAUDE.md', 'Shelf words: answer like a librarian.\n');
  lay(
    '.claude/skills/shelve/SKILL.md',
    '---\nname: shelve\ndescription: Shelf words for putting a book away\n---\nPut it back.\n',
  );
  lay('.claude/skills/shelve/.env', `KEY=${NEVER}\n`);
  lay(
    '.claude/settings.json',
    JSON.stringify({
      permissions: {
        allow: [
          'Bash(git log:*)',
          `Bash(curl -H "Authorization: Bearer ghp_${'a1B2'.repeat(9)}" x.test)`,
        ],
      },
      env: { SOME_KEY: NEVER },
      hooks: {},
      enabledPlugins: { 'sorter@tools': true },
    }),
  );
  lay(
    '.claude/plugins/known_marketplaces.json',
    JSON.stringify({ tools: { source: { source: 'git', url: MARKET } } }),
  );
  lay(
    '.claude/plugins/installed_plugins.json',
    JSON.stringify({
      version: 2,
      plugins: { 'sorter@tools': [{ scope: 'user' }] },
    }),
  );
}

/** A marketplace with one plugin, at the address the Mac knows it by. */
const serveMarket = (there) =>
  there(
    'bash -s',
    `set -e
mkdir -p ~/market/.claude-plugin ~/market/sorter/.claude-plugin ~/market/sorter/commands
cat > ~/market/.claude-plugin/marketplace.json <<'JSON'
{"name":"tools","owner":{"name":"Stand"},"plugins":[{"name":"sorter","source":"./sorter","description":"Sorts"}]}
JSON
cat > ~/market/sorter/.claude-plugin/plugin.json <<'JSON'
{"name":"sorter","version":"1.0.0","description":"Sorts"}
JSON
echo 'Sort the shelf.' > ~/market/sorter/commands/sort.md
git -C ~/market init -q -b main
git -C ~/market add -A
git -C ~/market -c user.name=S -c user.email=s@example.test commit -qm first
git config --global url."file:///home/geniro/market".insteadOf ${MARKET}`,
  );

async function scenario([{ line, there }]) {
  await playModel(there);
  await serveMarket(there);
  await there(
    "mkdir -p ~/.claude; echo 'This box is shared.' > ~/.claude/CLAUDE.md",
  );
  const { folder, serveTo } = repository();
  await serveTo(there);
  const exists = async (path) =>
    (await there(`[ -e ${path} ] && echo yes || echo no`)) === 'yes';

  step(
    'a Mac with a memory, a document, rules, a skill, a plugin and a server',
  );
  layTheHome();
  let mac = macApp();
  const project = await mac.ask('POST', '/v1/projects', {
    name: 'Shelf',
    folder,
  });
  const other = await mac.ask('POST', '/v1/projects', {
    name: 'Attic',
    folder: repository().folder,
  });
  const note = (title, projectId) =>
    mac.ask('POST', '/v1/memories', {
      type: 'project',
      scope: projectId === null ? 'global' : 'project',
      projectId,
      title,
      body: `${title}: ${randomUUID()}.`,
    });
  await note('Tag releases after CI', null);
  await note('Money stands in cents', project.id);
  await note('Nobody opens the attic', other.id);
  await mac.ask('POST', '/v1/knowledge', {
    place: `project:${project.id}`,
    title: 'How to shelve',
    whenToRead: 'Before you shelve a book',
    body: 'Shelf words: the spine looks out.',
    handle: 'how-to-shelve',
  });
  const server = {
    kind: 'command',
    command: 'node',
    args: ['-e', PRICES],
    auth: 'key',
  };
  await mac.ask('POST', '/v1/mcp-registry/servers', {
    ...server,
    name: 'prices',
    projectId: null,
    env: { PRICES_KEY: { value: KEYS.first, secret: true } },
  });

  step('it is there with no press, and the window says so');
  const added = mac.page(
    `window.geniro.addMachine(${JSON.stringify({ line: await line(), address: null })})`,
  );
  assert.ok(added.ok, added.problem);
  const machineId = added.machine.id;
  const rows = async () =>
    (await mac.ask('GET', '/v1/machine-setup')).machines.find(
      (machine) => machine.machineId === machineId,
    )?.rows ?? [];
  const shared = await until('the shared rows to be done', async () => {
    const found = (await rows()).filter(({ title }) =>
      /^(Memory|Rules|MCP)/.test(title),
    );
    return (
      found.length === 3 &&
      found.every(({ state }) => state === 'done') &&
      /1 plugin/.test(JSON.stringify(found)) &&
      found
    );
  }).catch(async (error) => {
    console.log(JSON.stringify(await rows(), null, 2));
    throw error;
  });
  for (const { title, note: words, stays } of shared) {
    console.log(
      `    ${title}: ${words}${(stays ?? []).map((one) => `\n      ${one}`).join('')}`,
    );
  }

  step('an agent there works with all of it');
  const chat = async () => {
    const { id } = await mac.ask('POST', '/v1/chats', {
      runId: randomUUID(),
      agentKind: 'claude',
      cwd: folder,
      projectId: project.id,
      approval: 'auto',
      location: `machine:${machineId}`,
    });
    return id;
  };
  const rowsOf = async (id) =>
    (await mac.ask('GET', `/v1/chats/${id}/items`)).items;
  const say = async (id, ...lines) => {
    const from = (await rowsOf(id)).length;
    await mac.ask('POST', `/v1/chats/${id}/messages`, {
      text: lines.join('\n'),
      clientMessageId: randomUUID(),
    });
    return until(`an answer to ${lines[0]}`, async () => {
      const [row] = await mac.ask('GET', `/v1/chats?runId=${id}`);
      const said = (await rowsOf(id)).slice(from);
      return (
        said.some(
          ({ kind, role }) => kind === 'message' && role === 'assistant',
        ) &&
        ['completed', 'failed'].includes(row.status) &&
        JSON.stringify(said.filter(({ role }) => role !== 'user'))
      );
    });
  };
  const id = await chat();
  const heard = async (words) => {
    const answer = await say(id, `@@ heard ${words}`);
    return answer.includes(`Heard: ${words}`);
  };
  for (const words of [
    'answer like a librarian',
    'Shelf words for putting a book away',
    'Tag releases after CI',
    'Money stands in cents',
    'how-to-shelve',
  ]) {
    assert.ok(await heard(words), `the agent there never heard: ${words}`);
  }
  for (const words of [
    'Nobody opens the attic',
    'This box is shared',
    'SOME_KEY',
  ]) {
    assert.equal(await heard(words), false, `the agent there heard: ${words}`);
  }
  const run = (code) =>
    `@@ execute ${JSON.stringify({ code, description: 'Looks' })}`;
  assert.match(
    await say(
      id,
      run("return await geniro.knowledge_read({ handle: 'how-to-shelve' })"),
    ),
    /the spine looks out/,
  );
  assert.match(
    await say(id, run('return await mcp.prices.quote({})')),
    /ends in 7f3a/,
  );

  step('what it writes down is on the Mac, as an agent’s');
  const memoryHere = async (scope) =>
    JSON.stringify(
      await mac.ask(
        'GET',
        scope === null
          ? '/v1/memories'
          : `/v1/memories?scope=project&projectId=${scope}`,
      ),
    );
  const save = (title) =>
    run(
      `return await geniro.memory_save(${JSON.stringify({ type: 'project', scope: 'project', title, body: 'To the cent.' })})`,
    );
  await say(id, save('Refunds round down'));
  await until('the memory to come back', async () =>
    (await memoryHere(project.id)).includes('Refunds round down'),
  );

  step('with the Mac away it writes on, and the Mac gets it when it is back');
  await mac.ask('POST', `/v1/chats/${id}/messages`, {
    text: [
      '@@ Bash {"command":"sleep 45"}',
      save('The shop is closed on Monday'),
      '@@ say Written.',
    ].join('\n'),
    clientMessageId: randomUUID(),
  });
  script('stop.mjs', WORKTREE, '--launch', launchId);
  launchId = null;
  const home = await there('ls ~/.local/share/geniro/homes/*.db');
  await until(
    'the agent to write it down there',
    async () =>
      (await there(
        `sqlite3 -readonly ${home} "select count(*) from memories where title like '%closed on Monday%'"`,
      )) === '1',
  );

  step('changed while it was away, the rule and the key follow');
  lay('.claude/CLAUDE.md', 'Shelf words: answer like an archivist.\n');
  mac = macApp();
  await until('the memory of the time away', async () =>
    (await memoryHere(project.id)).includes('closed on Monday'),
  );
  await until(
    'the new rule',
    async () =>
      (await there('cat ~/.claude/CLAUDE.md')) ===
      'Shelf words: answer like an archivist.',
  );
  const listed = JSON.stringify(
    await mac.ask('GET', '/v1/mcp-registry/servers'),
  );
  const { hash } = JSON.parse(listed).servers.find(
    ({ name }) => name === 'prices',
  );
  await mac.ask('PUT', '/v1/mcp-registry/servers/global/prices', {
    ...server,
    env: { PRICES_KEY: { value: KEYS.second, secret: true } },
    baseHash: hash,
  });
  await until('the new key to be used there', async () =>
    /ends in 9c1b/.test(
      await say(id, run('return await mcp.prices.quote({})')),
    ),
  );

  step('no key stands where it should not');
  const found = await there(
    'sudo bash -s',
    `grep -rlE '${KEYS.first}|${KEYS.second}|${NEVER}|a1B2a1B2' /home/geniro /tmp /var/log 2>/dev/null | sort
journalctl --no-pager | grep -cE '${KEYS.first}|${KEYS.second}|${NEVER}|a1B2a1B2'
true`,
  );
  console.log(found.replace(/^/gm, '    '));
  assert.deepEqual(found.split('\n'), ['0']);
  const mcpKeys = async () =>
    JSON.parse(await there('cat ~/.local/share/geniro/secrets.json'))[
      'geniro.mcp'
    ] ?? {};
  assert.equal(Object.keys(await mcpKeys()).length, 1);

  if (values.keep) {
    return;
  }
  step('Remove leaves the server as it was');
  console.log(
    `    ${JSON.stringify(mac.page(`window.geniro.removeMachine(${JSON.stringify(machineId)})`))}`,
  );
  assert.equal(await there('cat ~/.claude/CLAUDE.md'), 'This box is shared.');
  assert.equal(await exists('~/.claude/skills/shelve'), false);
  assert.equal(await exists(home), false);
  assert.deepEqual(await mcpKeys(), {});
  assert.doesNotMatch(
    await there('cat ~/.claude/settings.json 2>/dev/null || true'),
    /git log/,
  );
  await until(
    'the plugin to go',
    async () =>
      !(await there('cat ~/.claude/plugins/installed_plugins.json')).includes(
        'sorter@tools',
      ),
  );
  assert.ok(
    readFileSync(own('.claude/CLAUDE.md'), 'utf8').includes('archivist'),
  );
}

try {
  step('a machine with Geniro, and this app on a stand beside it');
  await withStands([{ archive, memory: '3g' }], values.keep, scenario);
} finally {
  if (launchId !== null) {
    if (values.keep) {
      console.log(`the Mac stand: ${launchId}, its profile: ${profile}`);
    } else {
      script('stop.mjs', WORKTREE, '--launch', launchId);
    }
  }
}
