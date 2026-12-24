import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import {
  buildExecuteServer,
  cardOf,
  executeAnswerOf,
  executeCall,
  lendSink,
  RUN_ID,
  type SinkOptions,
} from './__tests__/execute-harness';
import { ScriptSandbox } from './script-sandbox';

const OWN_SESSION = '943495fd-e35f-4cf4-95a2-85a63f3c7f25';
const OTHER_SESSION = '0e1a5c77-6a0f-4b43-8f0e-2f7d6f1f9a11';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

const made: string[] = [];
afterEach(async () => {
  await Promise.all(
    made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

/** A temporary folder laid out as Claude Code's: two sessions of one project, and a chat folder beside it. */
async function sessions() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'scratchpad-')));
  made.push(base);
  const folder = join(base, 'project');
  const cliTemp = join(base, 'claude-501');
  const scratchpadOf = (session: string): string =>
    join(cliTemp, '-project', session, 'scratchpad');
  const own = scratchpadOf(OWN_SESSION);
  const other = scratchpadOf(OTHER_SESSION);
  const outside = join(base, 'outside');
  await Promise.all(
    [folder, own, other, outside].map((dir) => mkdir(dir, { recursive: true })),
  );
  await writeFile(join(folder, 'readme.md'), 'the project');
  await writeFile(join(own, 'notes.md'), 'own needle');
  await writeFile(join(other, 'notes.md'), 'other needle');
  await writeFile(join(outside, 'secret.md'), 'outside secret');
  return { base, folder, cliTemp, own, other, outside };
}

function agent(options: SinkOptions) {
  const modes = new GeniroToolsModeService();
  modes.set('code', { files: true, shell: false, edits: true });
  const { server, codeMode, approvals } = buildExecuteServer(sandbox, modes);
  const { rows } = lendSink(codeMode, { mode: 'auto', ...options });
  return {
    approvals,
    rows,
    run: async (code: string) =>
      executeAnswerOf(await executeCall(server, code)),
  };
}

const q = (value: string): string => JSON.stringify(value);

/** What a call threw, as the script reads it. */
const refusalOf = (call: string): string =>
  `try { await ${call}; return 'went through'; } catch (error) { return error.message; }`;

describe("fs — the CLI session's own scratchpad", () => {
  it('reads, writes, edits, lists and searches it by its full path', async () => {
    const { folder, own } = await sessions();
    const { run } = agent({ folder, scratchpad: () => own });

    const answer = await run(`
      const pad = ${q(own)};
      const read = (await fs.read(pad + '/notes.md')).content;
      await fs.write(pad + '/deep/draft.md', 'first draft');
      await fs.edit(pad + '/deep/draft.md', 'first', 'second');
      return {
        read,
        listed: (await fs.list(pad)).entries.map((entry) => entry.name),
        globbed: (await fs.glob('**/*.md', { cwd: pad })).files,
        grepped: (await fs.grep('needle', { path: pad })).matches.map((match) => match.file),
      };
    `);

    expect(answer.result).toEqual({
      read: 'own needle',
      listed: ['deep', 'notes.md'],
      globbed: ['deep/draft.md', 'notes.md'],
      grepped: ['notes.md'],
    });
    expect(answer.effects?.filesChanged).toEqual([join(own, 'deep/draft.md')]);
    expect(await readFile(join(own, 'deep/draft.md'), 'utf8')).toBe(
      'second draft',
    );
  });

  it.each(['read', 'write', 'list'])(
    "refuses fs.%s in another session's, saying whose it is and which is its own",
    async (name) => {
      const { folder, own, other } = await sessions();
      const { run } = agent({ folder, scratchpad: () => own });
      const calls: Record<string, string> = {
        read: `fs.read(${q(join(other, 'notes.md'))})`,
        write: `fs.write(${q(join(other, 'notes.md'))}, 'taken over')`,
        list: `fs.list(${q(other)})`,
      };

      const { result } = await run(refusalOf(calls[name] ?? ''));

      expect(result).toContain("another session's scratchpad");
      expect(result).toContain(own);
      expect(await readFile(join(other, 'notes.md'), 'utf8')).toBe(
        'other needle',
      );
    },
  );

  it("opens nothing above it: not its session's folder, its project's or the CLI's whole temporary folder", async () => {
    const { folder, own, cliTemp } = await sessions();
    const { run } = agent({ folder, scratchpad: () => own });

    for (const path of [
      cliTemp,
      join(cliTemp, '-project'),
      join(own, '..'),
      join(own, '..', 'tasks'),
      `${own}-copy`,
    ]) {
      expect((await run(refusalOf(`fs.list(${q(path)})`))).result).toContain(
        'outside the folders this chat may read',
      );
    }
  });

  it('refuses a link that leads out of it, for a read and for a write', async () => {
    const { folder, own, outside } = await sessions();
    await symlink(outside, join(own, 'way-out'));
    const { run } = agent({ folder, scratchpad: () => own });
    const path = join(own, 'way-out/secret.md');

    expect((await run(refusalOf(`fs.read(${q(path)})`))).result).toContain(
      'outside the folders this chat may read',
    );
    expect(
      (await run(refusalOf(`fs.write(${q(path)}, 'changed')`))).result,
    ).toContain('outside the folders this chat may write');
    expect(await readFile(join(outside, 'secret.md'), 'utf8')).toBe(
      'outside secret',
    );
  });

  it('is not reached through a link in the chat folder, which a rule on its path would not see', async () => {
    const { folder, own } = await sessions();
    await symlink(own, join(folder, 'pad'));
    const { run } = agent({ folder, scratchpad: () => own });

    expect((await run(refusalOf("fs.read('pad/notes.md')"))).result).toContain(
      'outside the folders this chat may read',
    );
  });

  it('opens nothing once a link stands where the scratchpad was', async () => {
    const { folder, own, outside } = await sessions();
    await rm(own, { recursive: true });
    await symlink(outside, own);
    const { run } = agent({ folder, scratchpad: () => own });

    expect(
      (await run(refusalOf(`fs.read(${q(join(own, 'secret.md'))})`))).result,
    ).toContain('outside the folders this chat may read');
  });

  it("opens nothing where a file, or another user's folder, stands at its path", async () => {
    const { folder, own } = await sessions();
    const list = refusalOf(`fs.list(${q(own)})`);
    const { run } = agent({ folder, scratchpad: () => own });
    const getuid = vi.spyOn(process, 'getuid').mockReturnValue(4_294_967);
    const another = (await run(list)).result;
    getuid.mockRestore();
    await rm(own, { recursive: true });
    await writeFile(own, 'a file');

    expect(another).toContain('outside the folders this chat may read');
    expect((await run(refusalOf(`fs.read(${q(own)})`))).result).toContain(
      'outside the folders this chat may read',
    );
  });

  it('writes nothing when a folder in it became a link out while the card waited', async () => {
    const { folder, own, outside } = await sessions();
    await mkdir(join(own, 'drafts'));
    const { run, rows, approvals } = agent({
      folder,
      scratchpad: () => own,
      mode: 'ask',
    });

    const answering = run(
      refusalOf(`fs.write(${q(join(own, 'drafts/secret.md'))}, 'changed')`),
    );
    const card = await cardOf(rows);
    await rename(join(own, 'drafts'), join(own, 'moved'));
    await symlink(outside, join(own, 'drafts'));
    approvals.resolve(RUN_ID, String(card.payload.id), true);

    expect((await answering).result).toContain('outside the folders');
    expect(await readFile(join(outside, 'secret.md'), 'utf8')).toBe(
      'outside secret',
    );
  });

  it.each(['ask', 'acceptEdits'] as const)(
    'puts a write in it on a card in %s, as any write outside the chat folder',
    async (mode) => {
      const { folder, own } = await sessions();
      const { run, rows, approvals } = agent({
        folder,
        scratchpad: () => own,
        mode,
      });
      const path = join(own, 'new.md');

      const answering = run(refusalOf(`fs.write(${q(path)}, 'text')`));
      const card = await cardOf(rows);
      expect(card.payload.input).toMatchObject({ file_path: path });
      approvals.resolve(RUN_ID, String(card.payload.id), false);

      expect((await answering).result).toBe('the user denied fs.write');
      await expect(readFile(path, 'utf8')).rejects.toThrow('ENOENT');
    },
  );

  it('refuses a write in it while the chat plans', async () => {
    const { folder, own } = await sessions();
    const { run } = agent({ folder, scratchpad: () => own, mode: 'plan' });

    expect(
      (await run(refusalOf(`fs.write(${q(join(own, 'new.md'))}, 'text')`)))
        .result,
    ).toContain('is not allowed while this chat plans');
  });

  it("holds it to the CLI's own deny and ask rules", async () => {
    const { folder, own } = await sessions();
    await writeFile(join(own, 'key.pem'), 'private');
    const { run, rows, approvals } = agent({
      folder,
      scratchpad: () => own,
      rules: {
        allow: [],
        ask: [{ kind: 'read', base: own, pattern: 'notes.md' }],
        deny: [{ kind: 'read', base: own, pattern: '*.pem' }],
      },
    });

    expect(
      (await run(refusalOf(`fs.read(${q(join(own, 'key.pem'))})`))).result,
    ).toContain("denied by your CLI's permission rules");
    expect(
      (
        await run(
          `return (await fs.list(${q(own)})).entries.map((entry) => entry.name);`,
        )
      ).result,
    ).toEqual(['notes.md']);

    const answering = run(refusalOf(`fs.read(${q(join(own, 'notes.md'))})`));
    const card = await cardOf(rows);
    approvals.resolve(RUN_ID, String(card.payload.id), false);
    expect((await answering).result).toBe('the user denied fs.read');
  });

  it('follows the session the CLI is in now: the one it left is refused', async () => {
    const { folder, own, other } = await sessions();
    let current = other;
    const { run } = agent({ folder, scratchpad: () => current });
    current = own;

    expect(
      (
        await run(
          `return (await fs.read(${q(join(own, 'notes.md'))})).content;`,
        )
      ).result,
    ).toBe('own needle');
    expect(
      (await run(refusalOf(`fs.read(${q(join(other, 'notes.md'))})`))).result,
    ).toContain("another session's scratchpad");
  });

  it('refuses every scratchpad to an agent whose CLI names none', async () => {
    const { folder, own } = await sessions();
    const { run } = agent({ folder });

    expect(
      (await run(refusalOf(`fs.read(${q(join(own, 'notes.md'))})`))).result,
    ).toContain('outside the folders this chat may read');
  });

  it("still reads a chat folder that lies in another session's scratchpad", async () => {
    const { own, other } = await sessions();
    const { run } = agent({ folder: other, scratchpad: () => own });

    expect(
      (
        await run(
          `return (await fs.read(${q(join(other, 'notes.md'))})).content;`,
        )
      ).result,
    ).toBe('other needle');
  });
});
