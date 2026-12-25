import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import type { ScriptHook } from '../../agents/adapters/adapter.types';
import type { CodeModeBroker } from '../../agents/services/code-mode.broker';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import {
  buildExecuteServer,
  cardOf,
  EXECUTE_CALL,
  executeAnswerOf,
  executeCall,
  lendSink,
  listingOf,
  post,
  rpc,
  RUN_ID,
} from './__tests__/execute-harness';
import { SCRIPT_LIMITS, ScriptSandbox } from './script-sandbox';

const MIB = 1024 * 1024;
const OUTSIDE_MESSAGE = 'outside the folders this chat may read';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

const NOTES_LINES = [
  'line 1',
  'line 2',
  'line 3',
  'line 4 with Needle',
  'line 5',
  'line 6',
];
const NOTES = NOTES_LINES.join('\n');

const CHAT_FOLDER: Record<string, string> = {
  '.gitignore': 'build/\n*.log\n',
  'notes.txt': NOTES,
  'hits.txt': 'hit 1\nhit 2\nhit 3\nhit 4\nhit 5\n',
  'main.ts': 'export const needle = 1;\n',
  'debug.log': 'needle in a log\n',
  'build/gen.ts': '// needle in build output\n',
  '.git/config': 'needle in git config\n',
  '.git/hook.ts': '// needle in git hook\n',
  'src/index.ts': 'export * from "./util/helpers";\n// needle again\n',
  'src/util/.gitignore': 'skip.ts\n',
  'src/util/helpers.ts': 'export function help() {\n  return 0;\n}\n',
  'src/util/skip.ts': '// needle in a skipped file\n',
};

const madeDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    madeDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function makeDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  madeDirs.push(dir);
  return dir;
}

async function writeTree(dir: string, files: Record<string, string>) {
  await Promise.all(
    Object.entries(files).map(async ([rel, content]) => {
      const full = join(dir, rel);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, content);
    }),
  );
}

interface Fixture {
  root: string;
  outsideFile: string;
}

async function fixture(): Promise<Fixture> {
  const root = await makeDir('fs-bridge-root-');
  const outside = await makeDir('fs-bridge-outside-');
  const outsideFile = join(outside, 'secret.txt');
  await writeTree(outside, { 'secret.txt': 'outside secret\n' });
  await writeTree(root, CHAT_FOLDER);
  await symlink(outsideFile, join(root, 'link-out'));
  return { root, outsideFile };
}

interface ReadResult {
  path: string;
  content: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  truncated: boolean;
}

interface ListResult {
  path: string;
  entries: { name: string; type: string; size: number | null }[];
  truncated: boolean;
}

interface GlobResult {
  cwd: string;
  files: string[];
  truncated: boolean;
}

interface GrepResult {
  path: string;
  matches: { file: string; line: number; text: string }[];
  truncated: boolean;
}

function build(files: boolean) {
  const modes = new GeniroToolsModeService();
  modes.set('code', { files, shell: false });
  return buildExecuteServer(sandbox, modes);
}

function lendFilesSink(
  codeMode: CodeModeBroker,
  root: string,
  options: { decide?: (toolName: string) => boolean | null } = {},
) {
  return lendSink(codeMode, { ...options, folder: root });
}

describe('fs bridge — reading and searching files', () => {
  it('answers fs.read, fs.list, fs.glob, fs.grep and fs.describe with the contract shapes, and a read with offset and limit returns only that slice', async () => {
    const fx = await fixture();
    const realRoot = await realpath(fx.root);
    const { server, codeMode } = build(true);
    lendFilesSink(codeMode, fx.root);

    const reply = await executeCall(
      server,
      `
        const whole = await fs.read('notes.txt');
        const slice = await fs.read('notes.txt', { offset: 2, limit: 3 });
        const list = await fs.list('.');
        const glob = await fs.glob('**/*.ts');
        const grep = await fs.grep('needle', { ignoreCase: true });
        const described = await fs.describe('read');
        return { whole, slice, list, glob, grep, described };
      `,
    );

    const answer = executeAnswerOf(reply);
    expect(answer.error).toBeUndefined();
    const result = answer.result as {
      whole: ReadResult;
      slice: ReadResult;
      list: ListResult;
      glob: GlobResult;
      grep: GrepResult;
      described: string;
    };
    expect(result.whole).toEqual({
      path: join(realRoot, 'notes.txt'),
      content: NOTES,
      startLine: 1,
      endLine: 6,
      totalLines: 6,
      truncated: false,
    });
    expect(result.slice).toEqual({
      path: join(realRoot, 'notes.txt'),
      content: NOTES_LINES.slice(1, 4).join('\n'),
      startLine: 2,
      endLine: 4,
      totalLines: 6,
      truncated: true,
    });
    expect(result.list.path).toBe(realRoot);
    expect(result.list.truncated).toBe(false);
    expect(result.list.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'src', type: 'directory' }),
        { name: 'notes.txt', type: 'file', size: Buffer.byteLength(NOTES) },
        expect.objectContaining({ name: 'link-out', type: 'symlink' }),
      ]),
    );
    expect(result.glob).toEqual({
      cwd: realRoot,
      files: ['main.ts', 'src/index.ts', 'src/util/helpers.ts'],
      truncated: false,
    });
    expect(result.grep.path).toBe(realRoot);
    expect(result.grep.truncated).toBe(false);
    expect(result.grep.matches).toHaveLength(3);
    expect(result.grep.matches).toEqual(
      expect.arrayContaining([
        { file: 'main.ts', line: 1, text: 'export const needle = 1;' },
        { file: 'notes.txt', line: 4, text: 'line 4 with Needle' },
        { file: 'src/index.ts', line: 2, text: '// needle again' },
      ]),
    );
    expect(result.described).toMatch(/^fs\.read\(/);
  });
});

describe('fs bridge — the chat folders', () => {
  it('throws inside the script for a path outside the chat folders and for a symlink that escapes them, and the script goes on to a later call', async () => {
    const fx = await fixture();
    const { server, codeMode } = build(true);
    const { rows } = lendFilesSink(codeMode, fx.root);

    const reply = await executeCall(
      server,
      `
        let outsideError = null;
        try {
          await fs.read(${JSON.stringify(fx.outsideFile)});
        } catch (err) {
          outsideError = err.message;
        }
        let linkError = null;
        try {
          await fs.read('link-out');
        } catch (err) {
          linkError = err.message;
        }
        const later = await fs.read('notes.txt', { limit: 1 });
        return { outsideError, linkError, later: later.content };
      `,
    );

    const answer = executeAnswerOf(reply);
    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({
      outsideError: expect.stringContaining(OUTSIDE_MESSAGE),
      linkError: expect.stringContaining(OUTSIDE_MESSAGE),
      later: 'line 1',
    });

    const failed = rows.filter(
      (row) => row.kind === 'tool_result' && row.payload.isError === true,
    );
    expect(failed).toHaveLength(2);
    for (const result of failed) {
      const call = rows.find(
        (row) =>
          row.kind === 'tool_call' && row.payload.id === result.payload.id,
      );
      expect(call).toBeDefined();
      expect(call?.payload).toMatchObject({
        name: 'Read',
        parentCallId: EXECUTE_CALL,
      });
      expect(result.payload).toMatchObject({
        name: 'Read',
        parentCallId: EXECUTE_CALL,
        isError: true,
      });
    }
  });

  it('leaves out what the root and nested .gitignore files ignore, and never lists .git', async () => {
    const fx = await fixture();
    const { server, codeMode } = build(true);
    lendFilesSink(codeMode, fx.root);

    const reply = await executeCall(
      server,
      `
        return {
          ts: await fs.glob('**/*.ts'),
          all: await fs.glob('**/*'),
          needles: await fs.grep('needle'),
        };
      `,
    );

    const result = executeAnswerOf(reply).result as {
      ts: GlobResult;
      all: GlobResult;
      needles: GrepResult;
    };
    expect(result.ts.files).toEqual([
      'main.ts',
      'src/index.ts',
      'src/util/helpers.ts',
    ]);
    expect(result.all.files).toEqual(
      expect.arrayContaining(['main.ts', 'notes.txt', 'src/util/helpers.ts']),
    );
    const ignored = ['build/gen.ts', 'debug.log', 'src/util/skip.ts'];
    expect(result.all.files.filter((file) => ignored.includes(file))).toEqual(
      [],
    );
    expect(
      result.all.files.filter((file) => file.split('/')[0] === '.git'),
    ).toEqual([]);
    expect(
      [...new Set(result.needles.matches.map((match) => match.file))].sort(),
    ).toEqual(['main.ts', 'src/index.ts']);
  });
});

describe('fs bridge — approval', () => {
  it('runs reads, listings and searches without a card, even where the chat would ask about a Geniro tool', async () => {
    const fx = await fixture();
    const { server, codeMode, approvals } = build(true);
    const { rows } = lendFilesSink(codeMode, fx.root, {
      decide: () => null,
    });

    const reply = await executeCall(
      server,
      `
        const read = await fs.read('notes.txt', { limit: 1 });
        const listed = await fs.list('.');
        const globbed = await fs.glob('**/*.ts');
        const matched = await fs.grep('needle', { ignoreCase: true });
        return {
          read: read.content,
          listed: listed.entries.length > 0,
          globbed: globbed.files.length,
          matched: matched.matches.length,
        };
      `,
    );

    const answer = executeAnswerOf(reply);
    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({
      read: 'line 1',
      listed: true,
      globbed: 3,
      matched: 3,
    });
    expect(rows.some((row) => row.kind === 'approval_request')).toBe(false);
    expect(approvals.listByRun(RUN_ID)).toEqual([]);
  });
});

describe('fs bridge — limits', () => {
  it('ends a script that reads more than the read budget with a thrown error naming the limit', async () => {
    const fx = await fixture();
    const bigFiles = Math.floor(SCRIPT_LIMITS.readBytes / MIB) + 2;
    const chunk = 'x'.repeat(MIB);
    await Promise.all(
      [...Array(bigFiles).keys()].map((i) =>
        writeFile(join(fx.root, `big-${i}.txt`), chunk),
      ),
    );
    const { server, codeMode } = build(true);
    lendFilesSink(codeMode, fx.root);

    const reply = await executeCall(
      server,
      `
        let read = 0;
        try {
          for (let i = 0; i < ${bigFiles}; i += 1) {
            await fs.read('big-' + i + '.txt');
            read += 1;
          }
          return { read, error: null };
        } catch (err) {
          return { read, error: err.message };
        }
      `,
    );

    expect(executeAnswerOf(reply).error).toBeUndefined();
    const result = executeAnswerOf(reply).result as {
      read: number;
      error: string | null;
    };
    expect(result.error).toContain(
      `passed their limit of ${SCRIPT_LIMITS.readBytes / MIB} MB read (readBytes)`,
    );
    expect(result.read).toBeLessThan(bigFiles);
  }, 60_000);

  it('reads a window of a file larger than the budget, refuses a window past it in a way the script catches, and reads on', async () => {
    const fx = await fixture();
    const line = `${'b'.repeat(1023)}\n`;
    const lines = Math.ceil((SCRIPT_LIMITS.readBytes + MIB) / line.length);
    await writeFile(join(fx.root, 'huge.log'), line.repeat(lines));
    const { server, codeMode } = build(true);
    lendFilesSink(codeMode, fx.root);

    const reply = await executeCall(
      server,
      `
        const head = await fs.read('huge.log', { offset: 1, limit: 3 });
        let refused = null;
        try {
          await fs.read('huge.log', { limit: ${lines} });
        } catch (err) {
          refused = err.message;
        }
        const after = await fs.read('notes.txt', { limit: 1 });
        return { head: head.content.length, total: head.totalLines, refused, after: after.content };
      `,
    );

    const answer = executeAnswerOf(reply);
    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({
      head: 3 * 1023 + 2,
      total: lines,
      refused: expect.stringContaining(
        `passed their limit of ${SCRIPT_LIMITS.readBytes / MIB} MB read (readBytes)`,
      ) as unknown,
      after: 'line 1',
    });
  }, 60_000);

  it('cuts a grep at maxResults and says it was truncated', async () => {
    const fx = await fixture();
    const { server, codeMode } = build(true);
    lendFilesSink(codeMode, fx.root);

    const all = await executeCall(server, "return await fs.grep('hit');");
    const allResult = executeAnswerOf(all).result as GrepResult;
    expect(allResult.matches).toHaveLength(5);
    expect(allResult.truncated).toBe(false);

    const capped = await executeCall(
      server,
      "return await fs.grep('hit', { maxResults: 2 });",
    );
    expect(executeAnswerOf(capped).error).toBeUndefined();
    const cappedResult = executeAnswerOf(capped).result as GrepResult;
    expect(cappedResult.matches).toHaveLength(2);
    expect(cappedResult.truncated).toBe(true);
  });
});

describe('fs bridge — the transcript', () => {
  it('writes each fs call as a Read, LS, Glob or Grep row pair that names the execute call it belongs to', async () => {
    const fx = await fixture();
    const { server, codeMode } = build(true);
    const { rows } = lendFilesSink(codeMode, fx.root);

    const reply = await executeCall(
      server,
      `
        await fs.read('notes.txt', { offset: 2, limit: 2 });
        await fs.list('.');
        await fs.glob('**/*.ts');
        await fs.grep('needle', { ignoreCase: true });
        return 'done';
      `,
    );

    expect(executeAnswerOf(reply)).toMatchObject({ result: 'done' });
    const calls = rows.filter((row) => row.kind === 'tool_call');
    const results = rows.filter((row) => row.kind === 'tool_result');
    expect(rows.map((row) => row.kind)).toEqual(
      [...Array(4)].flatMap(() => ['tool_call', 'tool_result']),
    );
    expect(calls.map((row) => row.payload.name)).toEqual([
      'Read',
      'LS',
      'Glob',
      'Grep',
    ]);
    expect(results.map((row) => row.payload.name)).toEqual(
      calls.map((row) => row.payload.name),
    );
    expect(results.map((row) => row.payload.id)).toEqual(
      calls.map((row) => row.payload.id),
    );
    expect(calls[0]?.payload.input).toMatchObject({
      file_path: expect.stringContaining('notes.txt'),
      offset: 2,
      limit: 2,
    });
    expect(calls[1]?.payload.input).toHaveProperty('path');
    expect(calls[2]?.payload.input).toMatchObject({ pattern: '**/*.ts' });
    expect(calls[2]?.payload.input).toHaveProperty('path');
    expect(calls[3]?.payload.input).toMatchObject({
      pattern: 'needle',
      '-i': true,
    });
    expect(rows.every((row) => row.payload.parentCallId === EXECUTE_CALL)).toBe(
      true,
    );
    expect(results.every((row) => row.payload.isError === false)).toBe(true);
  });
});

describe('fs bridge — the flag', () => {
  it('defines no fs in a script and lists no fs line while the bridge is off, and lists its four functions when it is on', async () => {
    const fx = await fixture();
    const off = build(false);
    lendFilesSink(off.codeMode, fx.root);

    const typeOf = await executeCall(off.server, 'return typeof fs;');
    expect(executeAnswerOf(typeOf).result).toBe('undefined');
    const offExecute = listingOf(
      await post(off.server, rpc('tools/list', {})),
    ).find((tool) => tool.name === 'execute');
    expect(offExecute?.description).not.toMatch(/^fs\./m);

    const on = build(true);
    const onExecute = listingOf(
      await post(on.server, rpc('tools/list', {})),
    ).find((tool) => tool.name === 'execute');
    for (const name of ['read', 'list', 'glob', 'grep']) {
      expect(onExecute?.description).toMatch(
        new RegExp(`^fs\\.${name}\\(`, 'm'),
      );
    }
  });
});

describe("fs bridge — the CLI's own permission rules", () => {
  it('refuses a read a deny rule covers, leaves the file out of listings and searches, and puts a read an ask rule covers on a card', async () => {
    const fx = await fixture();
    await mkdir(join(fx.root, 'private'), { recursive: true });
    await writeFile(
      join(fx.root, 'private', 'secret.txt'),
      'needle in secret\n',
    );
    await writeFile(join(fx.root, 'asked.txt'), 'asked\n');
    const { server, codeMode, approvals } = build(true);
    const { rows } = lendSink(codeMode, {
      folder: fx.root,
      rules: {
        deny: [{ kind: 'read', base: fx.root, pattern: 'secret.txt' }],
        ask: [{ kind: 'read', base: fx.root, pattern: '/asked.txt' }],
        allow: [],
      },
    });

    const reply = await executeCall(
      server,
      `
        let refused = null;
        try { await fs.read('private/secret.txt'); } catch (e) { refused = e.message; }
        const listed = (await fs.list('private')).entries.map((e) => e.name);
        const found = (await fs.grep('needle')).matches.map((m) => m.file);
        const globbed = (await fs.glob('**/*.txt')).files;
        return { refused, listed, found, globbed };
      `,
    );
    const result = executeAnswerOf(reply).result as {
      refused: string | null;
      listed: string[];
      found: string[];
      globbed: string[];
    };
    expect(result.refused).toMatch(/denied by your CLI's permission rules/);
    expect(result.listed).toEqual([]);
    expect(result.found).not.toContain('private/secret.txt');
    expect(result.globbed).not.toContain('private/secret.txt');
    expect(result.globbed).toContain('asked.txt');

    const asked = executeCall(
      server,
      "return (await fs.read('asked.txt')).content;",
    );
    const card = await cardOf(rows);
    expect(card.payload).toMatchObject({ toolName: 'Read' });
    expect(approvals.resolve(RUN_ID, String(card.payload.id), true)).toBe(true);
    expect(executeAnswerOf(await asked).result).toBe('asked');
  });

  it('puts a read on a card through a link to a file an ask rule covers', async () => {
    const fx = await fixture();
    const root = await realpath(fx.root);
    await writeFile(join(root, 'asked.txt'), 'asked\n');
    await symlink(join(root, 'asked.txt'), join(root, 'alias.txt'));
    const { server, codeMode, approvals } = build(true);
    const { rows } = lendSink(codeMode, {
      folder: root,
      mode: 'auto',
      rules: {
        deny: [],
        ask: [{ kind: 'read', base: root, pattern: '/asked.txt' }],
        allow: [],
      },
    });

    const asked = executeCall(server, "return await fs.read('alias.txt');");
    const card = await cardOf(rows);
    expect(approvals.resolve(RUN_ID, String(card.payload.id), false)).toBe(
      true,
    );
    expect(executeAnswerOf(await asked).error?.message).toMatch(/denied/);
  });
});

describe("fs bridge — the CLI's hooks before fs.read", () => {
  interface Guarded {
    root: string;
    server: ReturnType<typeof build>['server'];
    approvals: ReturnType<typeof build>['approvals'];
    rows: ReturnType<typeof lendSink>['rows'];
    hookDir: string;
  }

  /** A chat whose CLI runs `body` before its own Read, a shell script reading the call on stdin. */
  async function guardedBy(
    body: (dirs: { root: string; hookDir: string }) => string,
  ): Promise<Guarded> {
    const fx = await fixture();
    const root = await realpath(fx.root);
    const hookDir = await makeDir('fs-bridge-hook-');
    await writeTree(root, {
      'private/secret.txt': 'needle in secret\n',
      'open.txt': 'open\n',
    });
    await symlink(join(root, 'private/secret.txt'), join(root, 'alias.txt'));
    const command = join(hookDir, 'hook.sh');
    await writeFile(command, `#!/bin/sh\n${body({ root, hookDir })}\n`);
    await chmod(command, 0o755);
    const hook: ScriptHook = {
      command,
      timeoutMs: 60_000,
      env: {},
      source: 'settings.json',
      toolName: 'Read',
    };
    const { server, codeMode, approvals } = build(true);
    const { rows } = lendSink(codeMode, {
      folder: root,
      mode: 'auto',
      hooks: [hook],
    });
    return { root, server, approvals, rows, hookDir };
  }

  const refusing = (text: string) => () =>
    `case "$(cat)" in *"${text}"*) echo "no reading that" 1>&2; exit 2;; esac`;

  const readEach = (paths: string[]): string => `
    const out = {};
    for (const path of ${JSON.stringify(paths)}) {
      try { out[path] = (await fs.read(path)).content; } catch (e) { out[path] = 'refused: ' + e.message; }
    }
    return out;`;

  it('refuses a read the hook refuses, with its words and through a link too, and reads the rest', async () => {
    const { server } = await guardedBy(refusing('/private/secret'));

    const answer = executeAnswerOf(
      await executeCall(
        server,
        readEach(['private/secret.txt', 'alias.txt', 'open.txt']),
      ),
    );

    expect(answer.result).toEqual({
      'private/secret.txt': 'refused: no reading that',
      'alias.txt': 'refused: no reading that',
      'open.txt': 'open',
    });
  });

  it('refuses a read by the name the script wrote, wherever its link leads', async () => {
    const { server } = await guardedBy(refusing('/alias.txt'));

    const answer = executeAnswerOf(
      await executeCall(server, readEach(['alias.txt'])),
    );

    expect(answer.result).toEqual({ 'alias.txt': 'refused: no reading that' });
  });

  it('tells the hook the call as Read makes it, and asks the user where the hook asks', async () => {
    const { server, approvals, rows, root, hookDir } = await guardedBy(
      ({ hookDir: dir }) =>
        `cat > '${dir}/seen.json'; echo '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask"}}'`,
    );

    const asked = executeCall(
      server,
      "return (await fs.read('notes.txt', { offset: 2, limit: 1 })).content;",
    );
    const card = await cardOf(rows);
    expect(card.payload).toMatchObject({ toolName: 'Read' });
    expect(approvals.resolve(RUN_ID, String(card.payload.id), true)).toBe(true);
    expect(executeAnswerOf(await asked).result).toBe('line 2');
    expect(
      JSON.parse(await readFile(join(hookDir, 'seen.json'), 'utf8')),
    ).toMatchObject({
      hook_event_name: 'PreToolUse',
      tool_name: 'Read',
      cwd: root,
      tool_input: { file_path: join(root, 'notes.txt'), offset: 2, limit: 1 },
    });
  });

  it('hands nothing back when the path leads somewhere else once the hook let it through', async () => {
    const { server, root } = await guardedBy(
      ({ root: dir }) =>
        `cat > /dev/null; ln -sfn '${dir}/private/secret.txt' '${dir}/moving.txt'`,
    );
    await symlink(join(root, 'open.txt'), join(root, 'moving.txt'));

    const answer = executeAnswerOf(
      await executeCall(server, readEach(['moving.txt'])),
    );

    expect(answer.result).toEqual({
      'moving.txt': expect.stringMatching(/^refused: .*somewhere else/),
    });
  });

  it('puts no more than eight reads before the hooks at once', async () => {
    const { server, hookDir } = await guardedBy(
      ({ hookDir: dir }) =>
        `cat > /dev/null; mkdir "${dir}/on-$$"; ls -d "${dir}"/on-* | wc -l >> "${dir}/counts"; sleep 0.1; rmdir "${dir}/on-$$"`,
    );

    const answer = executeAnswerOf(
      await executeCall(
        server,
        "return (await Promise.all(Array.from({ length: 24 }, () => fs.read('open.txt')))).length;",
      ),
    );

    expect(answer.result).toBe(24);
    const counts = (await readFile(join(hookDir, 'counts'), 'utf8'))
      .trim()
      .split('\n')
      .map(Number);
    expect(counts).toHaveLength(24);
    expect(Math.max(...counts)).toBeLessThanOrEqual(8);
  }, 30_000);
});

describe('fs bridge — settings that cannot be read', () => {
  it('refuses fs.read, as a command and a change are refused, while a listing and a search still answer', async () => {
    const fx = await fixture();
    const { server, codeMode } = build(true);
    lendSink(codeMode, {
      folder: fx.root,
      mode: 'auto',
      rules: () => {
        throw new Error('settings.local.json is not valid JSON');
      },
    });

    const answer = executeAnswerOf(
      await executeCall(
        server,
        `
          let read;
          try { read = (await fs.read('notes.txt')).content; } catch (e) { read = 'refused: ' + e.message; }
          return {
            read,
            listed: (await fs.list('src')).entries.length > 0,
            globbed: (await fs.glob('*.ts')).files,
            matched: (await fs.grep('Needle')).matches.length,
          };`,
      ),
    );

    expect(answer.result).toEqual({
      read: expect.stringMatching(/^refused: .*is not valid JSON/),
      listed: true,
      globbed: ['main.ts'],
      matched: 1,
    });
  });
});
