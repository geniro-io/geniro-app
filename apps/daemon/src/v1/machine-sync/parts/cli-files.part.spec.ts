import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { ClaudeOwnFiles } from '../../agents/adapters/claude/claude-own-files';
import { CodexOwnFiles } from '../../agents/adapters/codex/codex-own-files';
import { CursorOwnFiles } from '../../agents/adapters/cursor-acp/cursor-own-files';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { inStep, look, MACHINE } from '../__tests__/mac-and-server';
import { OwnLedger } from '../utils/own-ledger';
import { CliFilesPart } from './cli-files.part';

const HOME = randomUUID();
const MB = 1024 * 1024;

type Json = Record<string, unknown>;

function readJson(path: string): Json {
  return existsSync(path)
    ? (JSON.parse(readFileSync(path, 'utf8')) as Json)
    : {};
}

function writeAt(path: string, text: string | Buffer, mode?: number): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, mode === undefined ? {} : { mode });
}

/** `claude plugin …` as it changes a profile's files. */
function fakeClaude(profile: string) {
  const calls: string[] = [];
  const fails = new Set<string>();
  const known = join(profile, 'plugins', 'known_marketplaces.json');
  const installed = join(profile, 'plugins', 'installed_plugins.json');
  const run = async (args: string[]): Promise<string> => {
    const [, verb, second, third] = args.map(String);
    calls.push(args.filter((arg) => arg !== '--json').join(' '));
    const markets = readJson(known);
    const plugins = (readJson(installed).plugins ?? {}) as Json;
    if (verb === 'marketplace' && second === 'add') {
      markets[third!.split('/').at(-1)!] = { source: {} };
    } else if (verb === 'marketplace') {
      delete markets[third!];
    } else if (verb === 'install') {
      if (fails.has(second!)) {
        return '{"error":"no access to it"}';
      }
      plugins[second!] = [{ scope: 'user' }];
    } else {
      delete plugins[second!];
    }
    writeAt(known, JSON.stringify(markets));
    writeAt(installed, JSON.stringify({ plugins }));
    return '{}';
  };
  return { run, calls, fails };
}

/** Codex's config as its own `config/read` and `config/value/write` see it. */
function fakeCodex(codexHome: string) {
  let config: Record<string, unknown> = {};
  const set = (next: Record<string, unknown>): void => {
    config = next;
    writeAt(join(codexHome, 'config.toml'), JSON.stringify(next));
  };
  const ask = async (method: string, params: unknown) => {
    if (method === 'config/read') {
      return {
        ok: true as const,
        result: { layers: [{ name: { type: 'user' }, config }] },
      };
    }
    const { keyPath, value } = params as { keyPath: string; value: unknown };
    const { [keyPath]: _, ...rest } = config;
    set(value === null ? rest : { ...rest, [keyPath]: value });
    return { ok: true as const, result: {} };
  };
  return { ask, set, read: () => config };
}

function computer() {
  const home = tempDir('own-home-');
  const ledger = tempDir('own-ledger-');
  const at = (path: string) => join(home, path);
  const claude = fakeClaude(at('.claude'));
  const codex = fakeCodex(at('.codex'));
  const owns = [
    new ClaudeOwnFiles(at('.claude'), home, claude.run),
    new CodexOwnFiles(at('.codex'), at('.agents'), codex.ask),
    new CursorOwnFiles(at('.cursor'), at('.agents')),
  ];
  const adapters = {
    all: () =>
      new Map(owns.map((own, index) => [index, { ownFiles: () => own }])),
  } as unknown as AgentAdapterRegistry;
  const start = () => new CliFilesPart(adapters, ledger, home);
  return {
    home,
    claude,
    codex,
    start,
    part: start(),
    at,
    put: (path: string, text: string | Buffer, mode?: number) =>
      writeAt(at(path), text, mode),
    text: (path: string) =>
      existsSync(at(path)) ? readFileSync(at(path), 'utf8') : null,
    remove: (path: string) => rmSync(at(path), { recursive: true }),
    settings: () => readJson(at('.claude/settings.json')),
    modeOf: (path: string) => statSync(at(path)).mode & 0o777,
  };
}
type Computer = ReturnType<typeof computer>;

const answerOf = async (mac: Computer, server: Computer) =>
  mac.part.answer(await server.part.read(HOME), MACHINE);

const sync = (mac: Computer, server: Computer, home = HOME) =>
  inStep(mac.part, server.part, home);

/** Waits for the plugin commands a request left behind it. */
const installsDone = (server: Computer) => server.part.reconcileAll();

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the CLI files a server gets', () => {
  it('lays the rules and skills of the Mac, once', async () => {
    const mac = computer();
    const server = computer();
    mac.put('.claude/CLAUDE.md', 'be brief');
    mac.put('.claude/rules/a.md', 'a');
    mac.put('.claude/skills/x/SKILL.md', 'x');
    mac.put('.claude/skills/x/run.sh', '#!/bin/sh', 0o755);
    mac.put('.claude/projects/p/s.jsonl', 'a transcript');
    mac.put('.codex/AGENTS.md', 'codex');
    mac.put('.codex/skills/.system/vendor/SKILL.md', 'vendor');
    mac.put('.agents/skills/y/SKILL.md', 'y');
    mac.put('.cursor/rules/c.mdc', 'c');

    expect((await answerOf(mac, server)).holds).toBe(
      '2 instruction files, 2 rules, 2 skills',
    );
    const first = await look(mac.part, server.part, HOME);
    await first.give();
    await first.give();

    expect(server.text('.claude/CLAUDE.md')).toBe('be brief');
    expect(server.text('.agents/skills/y/SKILL.md')).toBe('y');
    expect(server.text('.cursor/rules/c.mdc')).toBe('c');
    expect(server.modeOf('.claude/skills/x/run.sh')).toBe(0o700);
    expect(server.modeOf('.agents/skills/y/SKILL.md')).toBe(0o600);
    expect(server.text('.claude/projects/p/s.jsonl')).toBeNull();
    expect(server.text('.codex/skills/.system/vendor/SKILL.md')).toBeNull();
    expect((await look(mac.part, server.part, HOME)).gives).toEqual([]);
    await server.part.erase(HOME);
    expect(server.text('.claude/CLAUDE.md')).toBeNull();
  });

  it("puts the server's own file back once the Mac is removed or deletes its file", async () => {
    const mac = computer();
    const server = computer();
    server.put('.claude/CLAUDE.md', "the server's own");
    mac.put('.claude/CLAUDE.md', "the Mac's");
    mac.put('.claude/skills/x/SKILL.md', 'x');

    await sync(mac, server);
    expect(server.text('.claude/CLAUDE.md')).toBe("the Mac's");
    await server.part.erase(HOME);
    expect(server.text('.claude/CLAUDE.md')).toBe("the server's own");
    expect(existsSync(server.at('.claude/skills'))).toBe(false);

    await sync(mac, server);
    mac.remove('.claude/CLAUDE.md');
    mac.remove('.claude/skills/x');
    await sync(mac, server);
    expect(server.text('.claude/CLAUDE.md')).toBe("the server's own");
    expect(existsSync(server.at('.claude/skills'))).toBe(false);
  });

  it.each([0o600, 0o640, 0o755])(
    'puts it back with the rights it had: %o',
    async (mode) => {
      const mac = computer();
      const server = computer();
      server.put('.claude/CLAUDE.md', "the server's own");
      chmodSync(server.at('.claude/CLAUDE.md'), mode);
      mac.put('.claude/CLAUDE.md', "the Mac's");
      await sync(mac, server);
      expect(server.modeOf('.claude/CLAUDE.md')).toBe(0o600);
      await server.part.erase(HOME);
      expect(server.modeOf('.claude/CLAUDE.md')).toBe(mode);
    },
  );

  it('names what it could not put back, and puts it back when asked again', async () => {
    const mac = computer();
    const server = computer();
    server.put('.claude/rules/a.md', "the server's own");
    mac.put('.claude/rules/a.md', "the Mac's");
    await sync(mac, server);

    chmodSync(server.at('.claude/rules'), 0o500);
    await expect(server.part.erase(HOME)).resolves.toEqual([
      server.at('.claude/rules/a.md'),
    ]);
    expect(server.text('.claude/rules/a.md')).toBe("the Mac's");

    chmodSync(server.at('.claude/rules'), 0o700);
    await expect(server.part.erase(HOME)).resolves.toEqual([]);
    expect(server.text('.claude/rules/a.md')).toBe("the server's own");
  });

  it.each([null, '{}'])(
    'leaves the settings file as it was before the Mac: %s',
    async (before) => {
      const mac = computer();
      const server = computer();
      if (before !== null) {
        server.put('.claude/settings.json', before);
      }
      mac.put('.claude/settings.json', '{"language":"ru"}');
      await sync(mac, server);
      expect(server.settings()).toEqual({ language: 'ru' });
      await expect(server.part.erase(HOME)).resolves.toEqual([]);
      expect(server.text('.claude/settings.json')?.trim() ?? null).toBe(before);
    },
  );

  it('leaves a file changed on the server until the Mac changes its own, and keeps that version', async () => {
    const mac = computer();
    const server = computer();
    mac.put('.claude/CLAUDE.md', 'v1');
    await sync(mac, server);
    server.put('.claude/CLAUDE.md', 'changed there');

    const answer = await answerOf(mac, server);
    expect(answer.gives).toEqual([]);
    expect(answer.stayed.join(' ')).toMatch(
      /Changed on the server.*~\/\.claude\/CLAUDE\.md/,
    );

    mac.put('.claude/CLAUDE.md', 'v2');
    await sync(mac, server);
    expect(server.text('.claude/CLAUDE.md')).toBe('v2');
    await server.part.erase(HOME);
    expect(server.text('.claude/CLAUDE.md')).toBe('changed there');
  });

  it('never lets two Macs write over each other, and hands the path on once its owner is gone', async () => {
    const first = computer();
    const second = computer();
    const server = computer();
    const other = randomUUID();
    first.put('.claude/CLAUDE.md', 'A');
    second.put('.claude/CLAUDE.md', 'B');
    first.put('.claude/settings.json', '{"language":"ru"}');
    second.put('.claude/settings.json', '{"language":"de"}');
    // The second Mac looked before the first one gave anything.
    const late = await look(second.part, server.part, other);
    await sync(first, server);
    await late.give();
    expect(server.text('.claude/CLAUDE.md')).toBe('A');
    expect(server.settings().language).toBe('ru');

    for (let round = 0; round < 3; round += 1) {
      await sync(first, server);
      await sync(second, server, other);
    }
    expect(server.text('.claude/CLAUDE.md')).toBe('A');
    expect(server.settings().language).toBe('ru');
    const answer = await second.part.answer(
      await server.part.read(other),
      MACHINE,
    );
    expect(answer.gives).toEqual([]);
    expect(answer.stayed.join(' ')).toMatch(/Another Mac.*CLAUDE\.md/);
    expect(answer.stayed.join(' ')).toMatch(/language.*another Mac/);
    expect(answer.holds).toBeNull();

    await server.part.erase(HOME);
    await sync(second, server, other);
    expect(server.text('.claude/CLAUDE.md')).toBe('B');
    expect(server.settings().language).toBe('de');
  });

  it('keeps a file two Macs give alike until neither does', async () => {
    const first = computer();
    const second = computer();
    const server = computer();
    const other = randomUUID();
    first.put('.claude/CLAUDE.md', 'same');
    second.put('.claude/CLAUDE.md', 'same');
    await sync(first, server);
    await sync(second, server, other);

    await server.part.erase(HOME);
    expect(server.text('.claude/CLAUDE.md')).toBe('same');
    await server.part.erase(other);
    expect(server.text('.claude/CLAUDE.md')).toBeNull();
  });

  it('keeps secrets, outsized files and links that lead away on the Mac, and names them', async () => {
    const mac = computer();
    const server = computer();
    const skill = '.claude/skills/s';
    const elsewhere = tempDir('own-elsewhere-');
    writeAt(join(elsewhere, 'notes.md'), 'outside the home');
    mac.put(`${skill}/SKILL.md`, 's');
    mac.put(`${skill}/.env`, 'KEY=1');
    mac.put(`${skill}/id_work`, 'a key');
    mac.put(`${skill}/auth.json`, '{}');
    mac.put(`${skill}/node_modules/m.js`, 'm');
    mac.put(`${skill}/big.bin`, Buffer.alloc(MB + 1));
    mac.put('.ssh/config', 'Host x');
    mac.put('.claude/.credentials.json', 'token');
    mac.put('.claude/skills/token/SKILL.md', 'about tokens');
    mac.put('.agents/skills/z/.env', 'KEY=2');
    symlinkSync(elsewhere, mac.at(`${skill}/outside`));
    symlinkSync(mac.home, mac.at(`${skill}/home`));
    symlinkSync(mac.at('.ssh/config'), mac.at(`${skill}/plain-name`));

    const answer = await answerOf(mac, server);
    await sync(mac, server);

    expect(readdirSync(server.at(skill))).toEqual(['SKILL.md']);
    const stayed = answer.stayed.join(' ');
    for (const name of ['.env', 'id_work', 'node_modules', 'big.bin']) {
      expect(stayed).toContain(name);
    }
    expect(stayed).toContain('outside your home folder');
    // Four secrets of the skill and one of the folder two CLIs share.
    expect(stayed).toMatch(/May hold secrets[^.]*\.[^:]*? and 2 more\./);
    expect(server.text('.claude/skills/token/SKILL.md')).toBe('about tokens');
  });

  it('stops at the total size and leaves what it laid before on the server', async () => {
    const mac = computer();
    const server = computer();
    mac.put('.claude/rules/z.md', 'kept');
    await sync(mac, server);
    for (let index = 10; index < 31; index += 1) {
      mac.put(`.claude/rules/${index}.md`, Buffer.alloc(MB, 'a'));
    }

    const answer = await answerOf(mac, server);
    await sync(mac, server);

    expect(answer.stayed.join(' ')).toContain('20 MB');
    expect(readdirSync(server.at('.claude/rules')).length).toBeLessThan(22);
    expect(server.text('.claude/rules/z.md')).toBe('kept');
  });

  it('writes no path from the wire outside its own folders or through a link', async () => {
    const server = computer();
    const outside = tempDir('own-outside-');
    server.put('.claude/CLAUDE.md', 'x');
    symlinkSync(outside, server.at('.claude/skills'));
    const paths = [
      'claude/rules/../settings.json',
      'claude/rules/../../planted.md',
      'claude/../.ssh/authorized_keys',
      'claude/rules/../../.ssh/authorized_keys',
      'claude/.credentials.json',
      'claude/rules/.env',
      'claude/projects/p.jsonl',
      'codex/auth.json',
      'codex/config.toml',
      'codex/skills/.system/z/SKILL.md',
      'nowhere/CLAUDE.md',
      'claude/skills/x/SKILL.md',
    ];

    await server.part.take(HOME, {
      gone: [],
      settings: [],
      plugins: [],
      files: paths.map((path) => ({ path, data: 'eA==', exec: false })),
    });

    expect(readdirSync(outside)).toEqual([]);
    expect(server.text('.claude/settings.json')).toBeNull();
    expect(server.text('planted.md')).toBeNull();
    expect(existsSync(server.at('.ssh'))).toBe(false);
    expect(server.text('.claude/.credentials.json')).toBeNull();
    expect(server.text('.claude/projects/p.jsonl')).toBeNull();
    expect(server.text('.codex/auth.json')).toBeNull();
    const there = await server.part.read(HOME);
    expect(there.refused.map(({ path }) => path).sort()).toEqual(
      [...paths].sort(),
    );
    expect(there.files).toEqual([]);
  });

  it('merges the safe settings key by key and takes out only what it set', async () => {
    const mac = computer();
    const server = computer();
    const own = {
      env: { KEEP: '1' },
      model: "the server's",
      permissions: { allow: ['Bash(ls)'], defaultMode: 'plan' },
    };
    server.put('.claude/settings.json', JSON.stringify(own));
    mac.put(
      '.claude/settings.json',
      JSON.stringify({
        model: 'opus',
        language: 'ru',
        env: { SECRET: 'sk-1' },
        hooks: { Stop: [] },
        statusLine: { command: 'x' },
        apiKeyHelper: 'cat key',
        permissions: {
          allow: [
            'Bash(ls)',
            'Bash(git status)',
            'Read(//Users/me/x/**)',
            `Bash(curl -H "Authorization: Bearer ghp_${'a1B2'.repeat(9)}" api.test)`,
          ],
          deny: ['Bash(rm:*)', `Edit(${mac.home}/x)`],
          additionalDirectories: ['/Users/me'],
          defaultMode: 'bypassPermissions',
        },
      }),
    );

    const first = await look(mac.part, server.part, HOME);
    expect(JSON.stringify(first.gives)).not.toMatch(
      /sk-1|ghp_|hooks|statusLine|apiKeyHelper|additionalDirectories|bypass|Users/,
    );
    await first.give();

    expect(server.settings()).toEqual({
      env: { KEEP: '1' },
      model: 'opus',
      language: 'ru',
      permissions: {
        allow: ['Bash(ls)', 'Bash(git status)'],
        deny: ['Bash(rm:*)'],
        defaultMode: 'plan',
      },
    });
    expect((await look(mac.part, server.part, HOME)).gives).toEqual([]);
    await server.part.erase(HOME);
    expect(server.settings()).toEqual(own);
  });

  it('writes Codex settings through Codex, an allowlist alone, and leaves the provider of the sign-in', async () => {
    const mac = computer();
    const server = computer();
    const provider = { geniro_chatgpt: { name: 'ChatGPT plan' } };
    server.codex.set({ model: 'old', model_providers: provider });
    mac.codex.set({
      model: 'new',
      personality: 'pragmatic',
      notify: ['say'],
      sandbox_mode: 'danger-full-access',
      mcp_servers: { x: { command: 'x' } },
    });

    await sync(mac, server);
    expect(server.codex.read()).toEqual({
      model: 'new',
      personality: 'pragmatic',
      model_providers: provider,
    });
    await server.part.erase(HOME);
    expect(server.codex.read()).toEqual({
      model: 'old',
      model_providers: provider,
    });

    mac.codex.set({ model: 'llama', model_provider: 'ollama' });
    await sync(mac, server);
    expect(server.codex.read().model).toBe('old');
  });

  it("installs the Mac's plugins, names a failure without repeating it at once, and takes out its own only", async () => {
    const mac = computer();
    const server = computer();
    mac.put(
      '.claude/settings.json',
      JSON.stringify({
        enabledPlugins: {
          'good@market': true,
          'bad@market': true,
          'here@folder': true,
          'off@market': false,
        },
      }),
    );
    mac.put(
      '.claude/plugins/installed_plugins.json',
      JSON.stringify({
        plugins: Object.fromEntries(
          // A folder's plugin runs without an install of it.
          ['good@market', 'bad@market', 'off@market'].map((plugin) => [
            plugin,
            [{ scope: 'user' }],
          ]),
        ),
      }),
    );
    mac.put(
      '.claude/plugins/known_marketplaces.json',
      JSON.stringify({
        market: { source: { source: 'github', repo: 'org/market' } },
        folder: { source: { source: 'directory', path: '/x' } },
      }),
    );
    server.put(
      '.claude/plugins/installed_plugins.json',
      JSON.stringify({ plugins: { 'own@old': [{ scope: 'user' }] } }),
    );
    server.claude.fails.add('bad@market');

    await sync(mac, server);
    await installsDone(server);
    expect(server.claude.calls).toEqual([
      'plugin marketplace add org/market',
      'plugin install bad@market',
      'plugin install good@market',
    ]);
    const answer = await answerOf(mac, server);
    expect(answer.holds).toContain('1 plugin');
    const stayed = answer.stayed.join(' ');
    expect(stayed).toContain('here@folder stayed');
    expect(stayed).toContain('bad@market was not installed');
    expect(stayed).toContain('no access to it');
    expect(answer.again).toBeNull();

    await server.part.read(HOME);
    await installsDone(server);
    expect(server.claude.calls).toHaveLength(3);
    const later = Date.now() + 61 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    await server.part.read(HOME);
    await installsDone(server);
    expect(server.claude.calls.slice(3)).toEqual(['plugin install bad@market']);

    server.claude.calls.length = 0;
    await server.part.erase(HOME);
    await installsDone(server);
    expect(server.claude.calls).toEqual([
      'plugin uninstall good@market',
      'plugin marketplace remove market',
    ]);
  });

  it('takes out after a restart the plugin whose removal a stop cut off, though no Mac asks any more', async () => {
    const mac = computer();
    const server = computer();
    mac.put(
      '.claude/settings.json',
      JSON.stringify({ enabledPlugins: { 'good@market': true } }),
    );
    mac.put(
      '.claude/plugins/installed_plugins.json',
      JSON.stringify({ plugins: { 'good@market': [{ scope: 'user' }] } }),
    );
    mac.put(
      '.claude/plugins/known_marketplaces.json',
      JSON.stringify({
        market: { source: { source: 'github', repo: 'org/market' } },
      }),
    );
    const { gives, again } = await answerOf(mac, server);
    expect(again).toBeGreaterThan(Date.now());
    for (const given of gives) {
      await server.part.take(HOME, given);
    }
    await installsDone(server);

    vi.spyOn(server.part, 'reconcileAll').mockResolvedValue();
    await server.part.erase(HOME);
    server.claude.calls.length = 0;
    const restarted = server.start();
    restarted.onApplicationBootstrap();
    await restarted.reconcileAll();
    expect(server.claude.calls).toEqual([
      'plugin uninstall good@market',
      'plugin marketplace remove market',
    ]);
  });

  it('takes out a plugin whose installing a stop cut off', async () => {
    const mac = computer();
    const server = computer();
    mac.put(
      '.claude/settings.json',
      JSON.stringify({ enabledPlugins: { 'good@market': true } }),
    );
    mac.put(
      '.claude/plugins/installed_plugins.json',
      JSON.stringify({ plugins: { 'good@market': [{ scope: 'user' }] } }),
    );
    mac.put(
      '.claude/plugins/known_marketplaces.json',
      JSON.stringify({
        market: { source: { source: 'github', repo: 'org/market' } },
      }),
    );
    const save = OwnLedger.prototype.save;
    const dying = vi
      .spyOn(OwnLedger.prototype, 'save')
      .mockImplementation(async function (this: OwnLedger, doc) {
        if (server.claude.calls.includes('plugin install good@market')) {
          throw new Error('died');
        }
        return save.call(this, doc);
      });
    for (const given of (await answerOf(mac, server)).gives) {
      await server.part.take(HOME, given);
    }
    await installsDone(server);
    dying.mockRestore();

    const restarted = server.start();
    server.claude.calls.length = 0;
    await restarted.erase(HOME);
    await restarted.reconcileAll();
    expect(server.claude.calls).toContain('plugin uninstall good@market');
  });

  it.each([
    'https://me:pw@host/x.git',
    'https://host/x.git?token=secret',
    'https://host/x.git#secret',
  ])('sends no marketplace address that carries a key: %s', async (url) => {
    const mac = computer();
    mac.put(
      '.claude/settings.json',
      JSON.stringify({ enabledPlugins: { 'good@market': true } }),
    );
    mac.put(
      '.claude/plugins/installed_plugins.json',
      JSON.stringify({ plugins: { 'good@market': [{ scope: 'user' }] } }),
    );
    mac.put(
      '.claude/plugins/known_marketplaces.json',
      JSON.stringify({ market: { source: { source: 'git', url } } }),
    );
    const answer = await answerOf(mac, computer());
    expect(answer.gives).toEqual([]);
    expect(answer.stayed.join(' ')).toContain('good@market stayed');
  });

  it('gives a command no name it would read as an option', async () => {
    const server = computer();

    await server.part.take(HOME, {
      gone: [],
      files: [],
      settings: [],
      plugins: [
        {
          id: 'claude',
          mark: 'm',
          marketplaces: [
            { name: 'm', source: '--sparse' },
            { name: '-x', source: 'org/repo' },
            { name: 'n', source: '/etc' },
            { name: 'o', source: 'https://me:pw@host/x.git' },
          ],
          plugins: ['--help@m', 'a@-x', 'b c@m'],
        },
      ],
    });
    await installsDone(server);

    expect(server.claude.calls).toEqual([]);
  });

  it.each(['before the file was written', 'after the file was written'])(
    "loses nothing of the server's when it dies %s",
    async (when) => {
      const mac = computer();
      const server = computer();
      server.put('.claude/CLAUDE.md', "the server's own");
      mac.put('.claude/CLAUDE.md', "the Mac's");
      const save = OwnLedger.prototype.save;
      let saves = 0;
      const dying = vi
        .spyOn(OwnLedger.prototype, 'save')
        .mockImplementation(async function (this: OwnLedger, doc) {
          saves += 1;
          if (saves === 1) {
            await save.call(this, doc);
            if (when === 'before the file was written') {
              throw new Error('died');
            }
            return;
          }
          throw new Error('died');
        });

      await expect(sync(mac, server)).rejects.toThrow('died');
      dying.mockRestore();
      expect(server.text('.claude/CLAUDE.md')).toBe(
        when === 'before the file was written'
          ? "the server's own"
          : "the Mac's",
      );

      const restarted = server.start();
      await inStep(mac.part, restarted, HOME);
      expect(server.text('.claude/CLAUDE.md')).toBe("the Mac's");
      await restarted.erase(HOME);
      expect(server.text('.claude/CLAUDE.md')).toBe("the server's own");
    },
  );
});
