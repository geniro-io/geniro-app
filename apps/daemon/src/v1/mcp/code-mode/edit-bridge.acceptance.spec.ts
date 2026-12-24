import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { heldTimer } from '../../../__tests__/frozen-clock';
import type { ScriptHook } from '../../agents/adapters/adapter.types';
import { ChatGrants } from '../../agents/services/chat-grants';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import { toolCallHandBackMs } from '../../agents/utils/tool-call-hand-back';
import type { McpGatewayService } from '../../mcp-registry/services/mcp-gateway.service';
import {
  buildExecuteServer,
  cardOf,
  EXECUTE_CALL,
  executeAnswerOf,
  executeCall,
  lendSink,
  listingOf,
  post,
  type Reply,
  type Row,
  rpc,
  RUN_ID,
  type SinkOptions,
} from './__tests__/execute-harness';
import { SCRIPT_LIMITS, ScriptSandbox } from './script-sandbox';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

const EDITS_IN_FOLDER = 'geniro:edits-in-folder';
const NOTES = 'alpha\nbeta\ngamma\n';
const DUP = 'item\nitem\n';
const OUTSIDE_TEXT = 'outside\n';
const CHAT_FILES: Record<string, string> = {
  'notes.txt': NOTES,
  'dup.txt': DUP,
  'run.sh': '#!/bin/sh\necho hi\n',
  'secret/key.txt': 'key = 1\n',
};

const made: string[] = [];
afterEach(async () => {
  await Promise.all(
    made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function makeDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  made.push(dir);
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
  outside: string;
  outsideFile: string;
}

async function fixture(): Promise<Fixture> {
  const root = await makeDir('edit-bridge-root-');
  const outside = await makeDir('edit-bridge-outside-');
  const outsideFile = join(outside, 'outside.txt');
  await writeFile(outsideFile, OUTSIDE_TEXT);
  await writeTree(root, CHAT_FILES);
  await symlink(outsideFile, join(root, 'link-file'));
  await symlink(outside, join(root, 'link-dir'));
  return { root, outside, outsideFile };
}

interface Setup extends SinkOptions {
  files?: boolean;
  edits?: boolean;
  grants?: ChatGrants;
}

function build(
  bridges: { files: boolean; edits: boolean },
  grants?: ChatGrants,
) {
  const modes = new GeniroToolsModeService();
  modes.set('code', {
    files: bridges.files,
    shell: false,
    edits: bridges.edits,
  });
  const service = {
    offeredNames: () => [],
    copiesOff: () => new Map(),
  } as unknown as McpGatewayService;
  return buildExecuteServer(
    sandbox,
    modes,
    [],
    grants === undefined ? undefined : { service, grants },
  );
}

async function scene(fx: Fixture, setup: Setup = {}) {
  const { files = false, edits = true, grants, ...sink } = setup;
  const built = build({ files, edits }, grants);
  const { rows } = lendSink(built.codeMode, {
    mode: 'auto',
    ...sink,
    folder: fx.root,
  });
  return { ...built, ...fx, rows, realRoot: await realpath(fx.root) };
}

async function cardRaisedBy(rows: Row[], run: Promise<Reply>): Promise<Row> {
  return Promise.race([
    cardOf(rows),
    run.then((reply) => {
      throw new Error(
        'the script ended with no approval card: ' +
          JSON.stringify(executeAnswerOf(reply)),
      );
    }),
  ]);
}

/** One hook command read for each tool its matcher names, as Claude Code's `Edit|Write` matcher reads it. */
function hooksOf(command: string, toolNames: string[]): ScriptHook[] {
  return toolNames.map((toolName) => ({
    command,
    timeoutMs: 5000,
    env: {},
    source: 'settings.json',
    toolName,
  }));
}

async function hookFile(dir: string, body: string): Promise<string> {
  const path = join(dir, 'hook.sh');
  await writeFile(path, '#!/bin/sh\n' + body + '\n');
  await chmod(path, 0o755);
  return path;
}

describe('edit bridge — fs.edit replaces one exact match', () => {
  it('replaces the one match and answers its path and replacements: 1', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "return await fs.edit('notes.txt', 'beta', 'BETA');",
      ),
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({
      path: join(s.realRoot, 'notes.txt'),
      replacements: 1,
    });
    expect(await readFile(join(s.root, 'notes.txt'), 'utf8')).toBe(
      'alpha\nBETA\ngamma\n',
    );
  });

  it('throws inside the script when the text is not in the file, and leaves the file as it was', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          'let message = null;',
          "try { await fs.edit('notes.txt', 'delta', 'DELTA'); } catch (e) { message = e.message; }",
          'return message;',
        ].join('\n'),
      ),
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual(
      expect.stringContaining('does not contain the text to replace'),
    );
    expect(String(answer.result)).not.toContain('may have been made already');
    expect(await readFile(join(s.root, 'notes.txt'), 'utf8')).toBe(NOTES);
  });

  it('throws with the number of matches when the text is in the file more than once, and leaves the file as it was', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          'let message = null;',
          "try { await fs.edit('dup.txt', 'item', 'ITEM'); } catch (e) { message = e.message; }",
          'return message;',
        ].join('\n'),
      ),
    );

    expect(answer.error).toBeUndefined();
    expect(String(answer.result)).toMatch(
      /contains the text to replace 2 times/,
    );
    expect(await readFile(join(s.root, 'dup.txt'), 'utf8')).toBe(DUP);
  });

  it('replaces every match with {all: true} and answers replacements: 2', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "return await fs.edit('dup.txt', 'item', 'ITEM', { all: true });",
      ),
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({
      path: join(s.realRoot, 'dup.txt'),
      replacements: 2,
    });
    expect(await readFile(join(s.root, 'dup.txt'), 'utf8')).toBe(
      'ITEM\nITEM\n',
    );
  });

  it('says the edit may have been made already when the same edit runs again after it succeeded', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          "await fs.edit('notes.txt', 'beta', 'BETA');",
          'let message = null;',
          "try { await fs.edit('notes.txt', 'beta', 'BETA'); } catch (e) { message = e.message; }",
          'return message;',
        ].join('\n'),
      ),
    );

    expect(answer.error).toBeUndefined();
    expect(String(answer.result)).toContain('may have been made already');
    expect(await readFile(join(s.root, 'notes.txt'), 'utf8')).toBe(
      'alpha\nBETA\ngamma\n',
    );
  });
});

describe('edit bridge — a script that fails after acting', () => {
  it('lists only its acting calls, each with what it came to', async () => {
    const fx = await fixture();
    const s = await scene(fx, { files: true, mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "await fs.read('notes.txt'); await fs.write('new.txt', 'x\\n'); await fs.edit('notes.txt', 'missing', 'y');",
      ),
    );

    expect(answer.error?.kind).toBe('tool');
    expect(
      answer.started?.calls.map(({ call, state }) => [call, state]),
    ).toEqual([
      ['fs.write("new.txt","x\\n")', 'done'],
      ['fs.edit("notes.txt","missing","y")', 'failed'],
    ]);
  });

  it('lists a write that failed inside geniro as unknown', async () => {
    const fx = await fixture();
    await mkdir(join(fx.root, 'locked'));
    await chmod(join(fx.root, 'locked'), 0o500);
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(s.server, "await fs.write('locked/new.txt', 'x');"),
    );

    expect(answer.error?.message).toBe('fs.write failed inside Geniro');
    expect(answer.started?.calls.map(({ state }) => state)).toEqual([
      'unknown',
    ]);
  });
});

describe('edit bridge — fs.write writes a whole file', () => {
  it('creates a missing file, making the folders it needs inside the chat folder', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "return await fs.write('docs/new/readme.md', 'hello\\n');",
      ),
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({
      path: join(s.realRoot, 'docs/new/readme.md'),
      created: true,
      bytes: 6,
    });
    expect(await readFile(join(s.root, 'docs/new/readme.md'), 'utf8')).toBe(
      'hello\n',
    );
  });

  it('overwrites an existing file and keeps its mode', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });
    const target = join(s.root, 'run.sh');
    await chmod(target, 0o755);

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "return await fs.write('run.sh', 'echo bye\\n');",
      ),
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({
      path: join(s.realRoot, 'run.sh'),
      created: false,
      bytes: 9,
    });
    expect(await readFile(target, 'utf8')).toBe('echo bye\n');
    expect((await stat(target)).mode & 0o777).toBe(0o755);
  });
});

describe('edit bridge — the chat folders', () => {
  it('refuses a path outside the chat folder, a file link and a folder link that lead out, and the script goes on', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          'const failures = {};',
          'try { await fs.write(' +
            JSON.stringify(join(s.outside, 'new.txt')) +
            ", 'x'); } catch (e) { failures.outside = e.message; }",
          "try { await fs.edit('link-file', 'outside', 'changed'); } catch (e) { failures.linkFile = e.message; }",
          "try { await fs.write('link-dir/new.txt', 'x'); } catch (e) { failures.linkDir = e.message; }",
          "const later = await fs.write('later.txt', 'ok');",
          'return { failures, laterCreated: later.created };',
        ].join('\n'),
      ),
    );

    expect(answer.error).toBeUndefined();
    const result = answer.result as {
      failures: Record<string, string>;
      laterCreated: boolean;
    };
    expect(Object.keys(result.failures).sort()).toEqual([
      'linkDir',
      'linkFile',
      'outside',
    ]);
    for (const message of Object.values(result.failures)) {
      expect(message).toContain('outside the folders this chat may write');
    }
    expect(result.laterCreated).toBe(true);
    expect(await readFile(s.outsideFile, 'utf8')).toBe(OUTSIDE_TEXT);
    await expect(stat(join(s.outside, 'new.txt'))).rejects.toThrow();
  });
});

describe('edit bridge — the run mode', () => {
  it('edits in auto without a card', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "return await fs.edit('notes.txt', 'gamma', 'GAMMA');",
      ),
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({
      path: join(s.realRoot, 'notes.txt'),
      replacements: 1,
    });
    expect(await readFile(join(s.root, 'notes.txt'), 'utf8')).toBe(
      'alpha\nbeta\nGAMMA\n',
    );
    expect(s.rows.some((row) => row.kind === 'approval_request')).toBe(false);
  });

  it('refuses an edit and a write while the chat plans, and changes nothing', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'plan' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          'const messages = {};',
          "try { await fs.edit('notes.txt', 'beta', 'BETA'); } catch (e) { messages.edit = e.message; }",
          "try { await fs.write('new.txt', 'x'); } catch (e) { messages.write = e.message; }",
          'return messages;',
        ].join('\n'),
      ),
    );

    expect(answer.result).toEqual({
      edit: expect.stringContaining('not allowed while this chat plans'),
      write: expect.stringContaining('not allowed while this chat plans'),
    });
    expect(await readFile(join(s.root, 'notes.txt'), 'utf8')).toBe(NOTES);
    await expect(stat(join(s.root, 'new.txt'))).rejects.toThrow();
  });

  it('refuses an edit and a write in a read-only chat, and changes nothing', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto', readOnly: true });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          'const messages = {};',
          "try { await fs.edit('notes.txt', 'beta', 'BETA'); } catch (e) { messages.edit = e.message; }",
          "try { await fs.write('new.txt', 'x'); } catch (e) { messages.write = e.message; }",
          'return messages;',
        ].join('\n'),
      ),
    );

    expect(answer.result).toEqual({
      edit: expect.stringContaining('not allowed while this chat only reads'),
      write: expect.stringContaining('not allowed while this chat only reads'),
    });
    expect(await readFile(join(s.root, 'notes.txt'), 'utf8')).toBe(NOTES);
    await expect(stat(join(s.root, 'new.txt'))).rejects.toThrow();
  });

  it('puts an edit on an Edit card that offers a grant for the folder, and after the grant edits there run without a card', async () => {
    const fx = await fixture();
    const grants = new ChatGrants();
    const s = await scene(fx, { mode: 'ask', grants });

    const first = executeCall(
      s.server,
      "return await fs.edit('notes.txt', 'alpha', 'ALPHA');",
    );
    const card = await cardRaisedBy(s.rows, first);
    expect(card.payload).toMatchObject({
      toolName: 'Edit',
      input: {
        file_path: expect.stringContaining('notes.txt'),
        old_string: 'alpha',
        new_string: 'ALPHA',
      },
      options: [
        expect.objectContaining({
          id: EDITS_IN_FOLDER,
          allow: true,
          label: expect.stringMatching(/^Allow edits in .+ in this chat$/),
        }),
      ],
    });
    expect(
      s.approvals.resolve(
        RUN_ID,
        String(card.payload.id),
        true,
        undefined,
        EDITS_IN_FOLDER,
      ),
    ).toBe(true);
    expect(executeAnswerOf(await first).result).toEqual({
      path: join(s.realRoot, 'notes.txt'),
      replacements: 1,
    });

    const second = executeAnswerOf(
      await executeCall(
        s.server,
        "return await fs.edit('dup.txt', 'item', 'ITEM', { all: true });",
      ),
    );
    expect(second.result).toEqual({
      path: join(s.realRoot, 'dup.txt'),
      replacements: 2,
    });
    expect(
      s.rows.filter((row) => row.kind === 'approval_request'),
    ).toHaveLength(1);
  });

  it('puts a write on a Write card', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'ask' });

    const run = executeCall(
      s.server,
      "return await fs.write('docs/new.md', 'hi\\n');",
    );
    const card = await cardRaisedBy(s.rows, run);
    expect(card.payload).toMatchObject({
      toolName: 'Write',
      input: { file_path: expect.stringContaining('new.md'), content: 'hi\n' },
    });
    expect(s.approvals.resolve(RUN_ID, String(card.payload.id), true)).toBe(
      true,
    );
    expect(executeAnswerOf(await run).result).toEqual({
      path: join(s.realRoot, 'docs/new.md'),
      created: true,
      bytes: 3,
    });
    expect(await readFile(join(s.root, 'docs/new.md'), 'utf8')).toBe('hi\n');
  });

  it('edits and writes in the chat folder without a card in acceptEdits', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'acceptEdits' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          "const edited = await fs.edit('notes.txt', 'beta', 'BETA');",
          "const written = await fs.write('docs/a.md', 'a\\n');",
          'return { edited: edited.replacements, created: written.created };',
        ].join('\n'),
      ),
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({ edited: 1, created: true });
    expect(s.rows.some((row) => row.kind === 'approval_request')).toBe(false);
  });
});

describe("edit bridge — the CLI's own permission rules", () => {
  it('refuses an edit and a write a deny rule covers even in auto, and edits what it does not cover', async () => {
    const fx = await fixture();
    const s = await scene(fx, {
      mode: 'auto',
      rules: {
        allow: [],
        ask: [],
        deny: [{ kind: 'edit', base: fx.root, pattern: 'secret/**' }],
      },
    });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          'const messages = {};',
          "try { await fs.edit('secret/key.txt', 'key = 1', 'key = 2'); } catch (e) { messages.edit = e.message; }",
          "try { await fs.write('secret/new.txt', 'x'); } catch (e) { messages.write = e.message; }",
          "messages.notes = (await fs.edit('notes.txt', 'alpha', 'ALPHA')).replacements;",
          'return messages;',
        ].join('\n'),
      ),
    );

    expect(answer.result).toEqual({
      edit: expect.stringMatching(
        /editing .+ is denied by your CLI's permission rules/,
      ),
      write: expect.stringMatching(
        /writing .+ is denied by your CLI's permission rules/,
      ),
      notes: 1,
    });
    expect(await readFile(join(s.root, 'secret/key.txt'), 'utf8')).toBe(
      'key = 1\n',
    );
    await expect(stat(join(s.root, 'secret/new.txt'))).rejects.toThrow();
  });

  it('puts an edit that an ask rule covers on an Edit card even in auto', async () => {
    const fx = await fixture();
    const s = await scene(fx, {
      mode: 'auto',
      rules: {
        allow: [],
        ask: [{ kind: 'edit', base: fx.root, pattern: 'notes.txt' }],
        deny: [],
      },
    });

    const run = executeCall(
      s.server,
      "return await fs.edit('notes.txt', 'alpha', 'ALPHA');",
    );
    const card = await cardRaisedBy(s.rows, run);
    expect(card.payload).toMatchObject({ toolName: 'Edit' });
    expect(s.approvals.resolve(RUN_ID, String(card.payload.id), true)).toBe(
      true,
    );
    expect(executeAnswerOf(await run).result).toEqual({
      path: join(s.realRoot, 'notes.txt'),
      replacements: 1,
    });
  });

  it('edits without a card what an allow rule covers, where the chat would ask', async () => {
    const fx = await fixture();
    const s = await scene(fx, {
      mode: 'ask',
      rules: {
        allow: [{ kind: 'edit', base: fx.root, pattern: 'notes.txt' }],
        ask: [],
        deny: [],
      },
    });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "return await fs.edit('notes.txt', 'alpha', 'ALPHA');",
      ),
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({
      path: join(s.realRoot, 'notes.txt'),
      replacements: 1,
    });
    expect(
      s.rows.filter((row) => row.kind === 'approval_request'),
    ).toHaveLength(0);
  });

  it('refuses an edit and a write of a file a deny rule covers for reading, as the CLI refuses both', async () => {
    const fx = await fixture();
    const s = await scene(fx, {
      mode: 'auto',
      rules: {
        allow: [],
        ask: [],
        deny: [{ kind: 'read', base: fx.root, pattern: 'notes.txt' }],
      },
    });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          'let refused = null;',
          "try { await fs.edit('notes.txt', 'alpha', 'ALPHA'); } catch (e) { refused = e.message; }",
          'let written = null;',
          "try { await fs.write('notes.txt', 'rewritten\\n'); } catch (e) { written = e.message; }",
          'return { refused, written };',
        ].join('\n'),
      ),
    );

    expect(answer.result).toEqual({
      refused: expect.stringMatching(
        /editing .+ is denied by your CLI's permission rules/,
      ),
      written: expect.stringMatching(
        /writing .+ is denied by your CLI's permission rules/,
      ),
    });
    expect(await readFile(join(s.root, 'notes.txt'), 'utf8')).toBe(NOTES);
  });
});

describe('edit bridge — PreToolUse hooks', () => {
  it('refuses an edit that a hook refuses for Edit, with the hook words, and a write the hook does not match goes on', async () => {
    const fx = await fixture();
    const hookDir = await makeDir('edit-bridge-hook-');
    const hook = await hookFile(
      hookDir,
      [
        'input=$(cat)',
        'if printf \'%s\' "$input" | grep -Eq \'"tool_name": ?"Edit"\'; then',
        "  echo 'no edits from this hook' 1>&2",
        '  exit 2',
        'fi',
        'exit 0',
      ].join('\n'),
    );
    const s = await scene(fx, {
      mode: 'auto',
      hooks: hooksOf(hook, ['Edit', 'Write']),
    });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          'let refused = null;',
          "try { await fs.edit('notes.txt', 'alpha', 'ALPHA'); } catch (e) { refused = e.message; }",
          "const written = await fs.write('hook-ok.txt', 'ok\\n');",
          'return { refused, created: written.created };',
        ].join('\n'),
      ),
    );

    expect(answer.result).toEqual({
      refused: expect.stringContaining('no edits from this hook'),
      created: true,
    });
    expect(await readFile(join(s.root, 'notes.txt'), 'utf8')).toBe(NOTES);
  });

  it('puts an edit on a card when a hook answers ask in auto, and the hook reads the edit on stdin', async () => {
    const fx = await fixture();
    const hookDir = await makeDir('edit-bridge-hook-');
    const seen = join(hookDir, 'seen.json');
    const hook = await hookFile(
      hookDir,
      "cat > '" +
        seen +
        '\'; echo \'{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask"}}\'',
    );
    const s = await scene(fx, { mode: 'auto', hooks: hooksOf(hook, ['Edit']) });

    const run = executeCall(
      s.server,
      "return await fs.edit('notes.txt', 'beta', 'BETA');",
    );
    const card = await cardRaisedBy(s.rows, run);
    expect(card.payload).toMatchObject({ toolName: 'Edit' });
    expect(s.approvals.resolve(RUN_ID, String(card.payload.id), true)).toBe(
      true,
    );
    expect(executeAnswerOf(await run).result).toEqual({
      path: join(s.realRoot, 'notes.txt'),
      replacements: 1,
    });
    expect(JSON.parse(await readFile(seen, 'utf8'))).toMatchObject({
      hook_event_name: 'PreToolUse',
      tool_name: 'Edit',
      tool_input: {
        file_path: expect.stringContaining('notes.txt'),
        old_string: 'beta',
        new_string: 'BETA',
      },
    });
  });

  it('refuses a write that a hook refuses for Write, and an edit goes on', async () => {
    const fx = await fixture();
    const hookDir = await makeDir('edit-bridge-hook-');
    const hook = await hookFile(
      hookDir,
      [
        'input=$(cat)',
        'if printf \'%s\' "$input" | grep -Eq \'"tool_name": ?"Write"\'; then',
        "  echo 'no writes from this hook' 1>&2",
        '  exit 2',
        'fi',
        'exit 0',
      ].join('\n'),
    );
    const s = await scene(fx, {
      mode: 'auto',
      hooks: hooksOf(hook, ['Edit', 'Write']),
    });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          'let refused = null;',
          "try { await fs.write('hook-no.txt', 'x'); } catch (e) { refused = e.message; }",
          "const edited = await fs.edit('notes.txt', 'gamma', 'GAMMA');",
          'return { refused, edited: edited.replacements };',
        ].join('\n'),
      ),
    );

    expect(answer.result).toEqual({
      refused: expect.stringContaining('no writes from this hook'),
      edited: 1,
    });
    await expect(stat(join(s.root, 'hook-no.txt'))).rejects.toThrow();
  });
});

describe('edit bridge — the transcript', () => {
  it('writes an Edit row pair per edit with the call input, and replace_all only for {all: true}', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });

    const reply = await executeCall(
      s.server,
      [
        "await fs.edit('notes.txt', 'alpha', 'ALPHA');",
        "await fs.edit('dup.txt', 'item', 'ITEM', { all: true });",
        "return 'done';",
      ].join('\n'),
    );

    expect(executeAnswerOf(reply)).toMatchObject({ result: 'done' });
    expect(s.rows.map((row) => row.kind)).toEqual([
      'tool_call',
      'tool_result',
      'tool_call',
      'tool_result',
    ]);
    const calls = s.rows.filter((row) => row.kind === 'tool_call');
    const results = s.rows.filter((row) => row.kind === 'tool_result');
    expect(calls.map((row) => row.payload.name)).toEqual(['Edit', 'Edit']);
    expect(calls[0]?.payload.input).toEqual({
      file_path: expect.stringContaining('notes.txt'),
      old_string: 'alpha',
      new_string: 'ALPHA',
    });
    expect(calls[1]?.payload.input).toEqual({
      file_path: expect.stringContaining('dup.txt'),
      old_string: 'item',
      new_string: 'ITEM',
      replace_all: true,
    });
    expect(results.map((row) => row.payload.id)).toEqual(
      calls.map((row) => row.payload.id),
    );
    expect(results.map((row) => row.payload.name)).toEqual(['Edit', 'Edit']);
    expect(
      s.rows.every((row) => row.payload.parentCallId === EXECUTE_CALL),
    ).toBe(true);
    expect(results.every((row) => row.payload.isError === false)).toBe(true);
  });

  it('writes a Write row pair whose input is the path and the content', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });

    const reply = await executeCall(
      s.server,
      "await fs.write('new.txt', 'hi\\n'); return 'done';",
    );

    expect(executeAnswerOf(reply)).toMatchObject({ result: 'done' });
    const call = s.rows.find((row) => row.kind === 'tool_call');
    const result = s.rows.find((row) => row.kind === 'tool_result');
    expect(call?.payload).toMatchObject({
      name: 'Write',
      input: { file_path: expect.stringContaining('new.txt'), content: 'hi\n' },
      parentCallId: EXECUTE_CALL,
    });
    expect(result?.payload).toMatchObject({
      name: 'Write',
      isError: false,
      parentCallId: EXECUTE_CALL,
    });
  });
});

/** A linked worktree of `main`, laid out as git keeps one: `.git/worktrees/<name>` and the worktree's own `.git` file. */
async function linkedWorktree(main: string): Promise<string> {
  const worktree = await realpath(await makeDir('edit-bridge-worktree-'));
  const realMain = await realpath(main);
  const gitdir = join(realMain, '.git', 'worktrees', 'wt');
  await mkdir(gitdir, { recursive: true });
  await writeFile(join(gitdir, 'gitdir'), join(worktree, '.git') + '\n');
  await writeFile(join(gitdir, 'commondir'), '../..\n');
  await writeFile(join(worktree, '.git'), `gitdir: ${gitdir}\n`);
  await writeFile(join(worktree, 'wt.txt'), 'worktree\n');
  return worktree;
}

/** The card a script's call raised, answered Deny. */
async function denyCard(
  s: {
    rows: Row[];
    approvals: {
      resolve(runId: string, requestId: string, allow: boolean): boolean;
    };
  },
  run: Promise<Reply>,
): Promise<Row> {
  const card = await cardRaisedBy(s.rows, run);
  s.approvals.resolve(RUN_ID, String(card.payload.id), false);
  return card;
}

describe('edit bridge — a change is decided where it lands', () => {
  it('puts a write through a link into .git/hooks on a card in acceptEdits, naming the hook file and offering no grant', async () => {
    const fx = await fixture();
    await mkdir(join(fx.root, '.git', 'hooks'), { recursive: true });
    await symlink(join(fx.root, '.git', 'hooks'), join(fx.root, 'docs'));
    const s = await scene(fx, { mode: 'acceptEdits' });

    const run = executeCall(
      s.server,
      "return await fs.write('docs/pre-commit', '#!/bin/sh\\n');",
    );
    const card = await denyCard(s, run);

    expect(card.payload).toMatchObject({
      toolName: 'Write',
      input: { file_path: join(s.realRoot, '.git', 'hooks', 'pre-commit') },
    });
    expect(card.payload).not.toHaveProperty('options');
    expect(executeAnswerOf(await run).error?.message).toMatch(/denied/);
    await expect(
      stat(join(s.root, '.git', 'hooks', 'pre-commit')),
    ).rejects.toThrow(/ENOENT/);
  });

  it('puts a write of .GIT/config on a card in acceptEdits, as names are compared without letter case', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'acceptEdits' });

    const run = executeCall(
      s.server,
      "return await fs.write('.GIT/config', '[core]\\n\\thooksPath = /tmp\\n');",
    );
    const card = await denyCard(s, run);

    expect(card.payload).toMatchObject({
      toolName: 'Write',
      input: { file_path: join(s.realRoot, '.GIT', 'config') },
    });
    expect(card.payload).not.toHaveProperty('options');
    await expect(stat(join(s.root, '.GIT'))).rejects.toThrow(/ENOENT/);
  });

  it('puts a write of .Claude/settings.json on a card after the folder was granted', async () => {
    const fx = await fixture();
    const grants = new ChatGrants();
    const s = await scene(fx, { mode: 'ask', grants });
    grants.grant(RUN_ID, 'Edit', EDITS_IN_FOLDER, {
      class: 'edit',
      path: join(s.realRoot, 'notes.txt'),
      asked: join(s.realRoot, 'notes.txt'),
      write: false,
      folder: s.realRoot,
    });

    const granted = executeAnswerOf(
      await executeCall(
        s.server,
        "return (await fs.edit('notes.txt', 'alpha', 'ALPHA')).replacements;",
      ),
    );
    expect(granted.result).toBe(1);

    const run = executeCall(
      s.server,
      "return await fs.write('.Claude/settings.json', '{\"hooks\":{}}');",
    );
    const card = await denyCard(s, run);

    expect(card.payload).toMatchObject({
      toolName: 'Write',
      input: { file_path: join(s.realRoot, '.Claude', 'settings.json') },
    });
    await expect(stat(join(s.root, '.Claude'))).rejects.toThrow(/ENOENT/);
  });

  it("puts a write of a linked worktree's .git file on a card in acceptEdits", async () => {
    const fx = await fixture();
    const worktree = await linkedWorktree(fx.root);
    const s = await scene({ ...fx, root: worktree }, { mode: 'acceptEdits' });

    const run = executeCall(
      s.server,
      "return await fs.write('.git', 'gitdir: /tmp/elsewhere\\n');",
    );
    const card = await denyCard(s, run);

    expect(card.payload).toMatchObject({
      toolName: 'Write',
      input: { file_path: join(worktree, '.git') },
    });
    expect(await readFile(join(worktree, '.git'), 'utf8')).toMatch(
      /^gitdir: .*worktrees\/wt\n$/,
    );
  });

  it("puts a write through a link into another worktree on a card in acceptEdits, as a change outside the chat's folder", async () => {
    const fx = await fixture();
    const worktree = await linkedWorktree(fx.root);
    await symlink(worktree, join(fx.root, 'other'));
    const s = await scene(fx, { mode: 'acceptEdits' });

    const run = executeCall(
      s.server,
      "return await fs.write('other/a.txt', 'x');",
    );
    const card = await cardRaisedBy(s.rows, run);

    expect(card.payload).toMatchObject({
      toolName: 'Write',
      input: { file_path: join(worktree, 'a.txt') },
    });
    expect(card.payload).not.toHaveProperty('options');
    s.approvals.resolve(RUN_ID, String(card.payload.id), true);
    expect(executeAnswerOf(await run).result).toEqual({
      path: join(worktree, 'a.txt'),
      created: true,
      bytes: 1,
    });
  });

  it('puts an edit that an ask rule covers on a card when the script reaches the folder under another name', async () => {
    const fx = await fixture();
    await writeTree(fx.root, { 'docs/a.md': 'a\n' });
    await symlink(join(fx.root, 'docs'), join(fx.root, 'papers'));
    const s = await scene(fx, {
      mode: 'auto',
      rules: {
        allow: [],
        ask: [{ kind: 'edit', base: fx.root, pattern: 'docs/**' }],
        deny: [],
      },
    });

    const run = executeCall(
      s.server,
      "return await fs.edit('papers/a.md', 'a', 'b');",
    );
    const card = await denyCard(s, run);

    expect(card.payload).toMatchObject({
      toolName: 'Edit',
      input: { file_path: join(s.realRoot, 'docs', 'a.md') },
    });
    expect(await readFile(join(s.root, 'docs/a.md'), 'utf8')).toBe('a\n');
  });

  it('refuses an edit and a write through a link into a denied folder in auto, as refusals that never ran', async () => {
    const fx = await fixture();
    await symlink(
      join(fx.root, 'secret', 'key.txt'),
      join(fx.root, 'alias.txt'),
    );
    const s = await scene(fx, {
      mode: 'auto',
      rules: {
        allow: [],
        ask: [],
        deny: [{ kind: 'edit', base: fx.root, pattern: 'secret/**' }],
      },
    });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          'const messages = {};',
          "try { await fs.edit('alias.txt', 'key = 1', 'key = 2'); } catch (e) { messages.edit = e.message; }",
          "try { await fs.write('alias.txt', 'key = 3'); } catch (e) { messages.write = e.message; }",
          'return messages;',
        ].join('\n'),
      ),
    );

    expect(answer.result).toEqual({
      edit: expect.stringMatching(/is denied by your CLI's permission rules/),
      write: expect.stringMatching(/is denied by your CLI's permission rules/),
    });
    expect(answer.effects).toEqual({
      filesChanged: [],
      commands: 0,
      mcpCalls: 0,
      refused: [
        expect.stringMatching(/^fs\.edit\("alias\.txt"/),
        expect.stringMatching(/^fs\.write\("alias\.txt"/),
      ],
    });
    expect(await readFile(join(s.root, 'secret', 'key.txt'), 'utf8')).toBe(
      'key = 1\n',
    );
  });

  it('tells a hook the path the change lands on, so a hook guarding a folder holds through a link', async () => {
    const fx = await fixture();
    await symlink(
      join(fx.root, 'secret', 'key.txt'),
      join(fx.root, 'alias.txt'),
    );
    const hook = await hookFile(
      fx.outside,
      'input=$(cat); case "$input" in *"/secret/"*) echo "secret is off limits" 1>&2; exit 2;; esac',
    );
    const s = await scene(fx, {
      mode: 'auto',
      hooks: hooksOf(hook, ['Edit', 'Write']),
    });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "try { await fs.edit('alias.txt', 'key = 1', 'key = 2'); } catch (e) { return e.message; }",
      ),
    );

    expect(answer.result).toBe('secret is off limits');
    expect(await readFile(join(s.root, 'secret', 'key.txt'), 'utf8')).toBe(
      'key = 1\n',
    );
  });

  it('writes nothing when the path leads somewhere else after the card was answered', async () => {
    const fx = await fixture();
    await mkdir(join(fx.root, 'docs'));
    const s = await scene(fx, { mode: 'ask' });

    const run = executeCall(
      s.server,
      "return await fs.write('docs/a.md', 'x');",
    );
    const card = await cardRaisedBy(s.rows, run);
    await rm(join(fx.root, 'docs'), { recursive: true });
    await symlink(join(fx.root, 'secret'), join(fx.root, 'docs'));
    s.approvals.resolve(RUN_ID, String(card.payload.id), true);

    expect(executeAnswerOf(await run).error?.message).toContain(
      'leads somewhere else than when the change was decided',
    );
    await expect(stat(join(fx.root, 'secret', 'a.md'))).rejects.toThrow(
      /ENOENT/,
    );
  });
});

describe('edit bridge — changes of one file in one script', () => {
  it('makes two edits of one file started together one after the other, keeping both', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          'const done = await Promise.all([',
          "  fs.edit('notes.txt', 'alpha', 'ALPHA'),",
          "  fs.edit('notes.txt', 'gamma', 'GAMMA'),",
          ']);',
          'return done.map((d) => d.replacements);',
        ].join('\n'),
      ),
    );

    expect(answer.result).toEqual([1, 1]);
    expect(await readFile(join(s.root, 'notes.txt'), 'utf8')).toBe(
      'ALPHA\nbeta\nGAMMA\n',
    );
  });
});

describe('edit bridge — what a change refuses', () => {
  it('refuses to edit a file that is not UTF-8 text, and leaves it as it was', async () => {
    const fx = await fixture();
    const latin = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]);
    await writeFile(join(fx.root, 'latin.txt'), latin);
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "try { await fs.edit('latin.txt', 'caf', 'CAF'); } catch (e) { return e.message; }",
      ),
    );

    expect(answer.result).toBe('latin.txt is not a UTF-8 text file');
    expect(await readFile(join(s.root, 'latin.txt'))).toEqual(latin);
  });

  it('refuses a write through a link to a file that does not exist', async () => {
    const fx = await fixture();
    await symlink(join(fx.root, 'missing.txt'), join(fx.root, 'dangling'));
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "try { await fs.write('dangling', 'x'); } catch (e) { return e.message; }",
      ),
    );

    expect(answer.result).toBe(
      'dangling is a link to a file that does not exist',
    );
    await expect(stat(join(fx.root, 'missing.txt'))).rejects.toThrow(/ENOENT/);
  });

  it('refuses to edit a file larger than a script may rewrite', async () => {
    const fx = await fixture();
    await writeFile(
      join(fx.root, 'big.txt'),
      'a'.repeat(SCRIPT_LIMITS.writeBytes + 1),
    );
    const s = await scene(fx, { mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "try { await fs.edit('big.txt', 'aaa', 'b'); } catch (e) { return e.message; }",
      ),
    );

    expect(answer.result).toMatch(
      /^big\.txt is larger than a script may rewrite/,
    );
  });

  it('refuses a write past what one script may write, keeping the writes before it', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'auto' });
    const third = Math.floor(SCRIPT_LIMITS.writeBytes / 3) + 1;

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          `const body = 'x'.repeat(${third});`,
          "await fs.write('one.txt', body);",
          "await fs.write('two.txt', body);",
          "try { await fs.write('three.txt', body); } catch (e) { return e.message; }",
        ].join('\n'),
      ),
    );

    expect(answer.result).toMatch(/passed their limit of .+ MB written/);
    expect((await stat(join(fx.root, 'two.txt'))).size).toBe(third);
    await expect(stat(join(fx.root, 'three.txt'))).rejects.toThrow(/ENOENT/);
  });
});

describe('edit bridge — effects of a script', () => {
  it('answers the files it changed and the call it refused, and keeps the changes of a script that then fails', async () => {
    const fx = await fixture();
    const s = await scene(fx, {
      mode: 'auto',
      rules: {
        allow: [],
        ask: [],
        deny: [{ kind: 'edit', base: fx.root, pattern: 'secret/**' }],
      },
    });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        [
          "await fs.edit('notes.txt', 'alpha', 'ALPHA');",
          "await fs.write('docs/out.md', 'out\\n');",
          "await fs.edit('secret/key.txt', 'key = 1', 'key = 2');",
          "return 'never';",
        ].join('\n'),
      ),
    );

    expect(answer.error?.message).toMatch(
      /denied by your CLI's permission rules/,
    );
    expect(answer.result).toBeUndefined();
    expect(answer.effects).toEqual({
      filesChanged: [
        join(s.realRoot, 'notes.txt'),
        join(s.realRoot, 'docs/out.md'),
      ],
      commands: 0,
      mcpCalls: 0,
      refused: [expect.stringMatching(/^fs\.edit\(.*secret\/key\.txt/)],
    });
  });

  it('lists an edit the user denied on its card as refused', async () => {
    const fx = await fixture();
    const s = await scene(fx, { mode: 'ask' });

    const run = executeCall(
      s.server,
      "try { await fs.edit('notes.txt', 'alpha', 'ALPHA'); } catch (e) { return e.message; }",
    );
    await denyCard(s, run);
    const answer = executeAnswerOf(await run);

    expect(answer.result).toBe('the user denied fs.edit');
    expect(answer.effects).toEqual({
      filesChanged: [],
      commands: 0,
      mcpCalls: 0,
      refused: [expect.stringMatching(/^fs\.edit\("notes\.txt"/)],
    });
  });

  it('answers the files it already changed when it hands back while a card waits', async () => {
    const fx = await fixture();
    const s = await scene(fx, {
      mode: 'ask',
      toolCallDeadlineMs: 2000,
      rules: {
        allow: [{ kind: 'edit', base: fx.root, pattern: 'notes.txt' }],
        ask: [],
        deny: [],
      },
    });

    const handBack = heldTimer(toolCallHandBackMs(2000));
    const run = executeCall(
      s.server,
      "await fs.edit('notes.txt', 'alpha', 'ALPHA'); await fs.edit('dup.txt', 'item', 'ITEM', { all: true }); return 'done';",
    );
    await cardRaisedBy(s.rows, run);
    handBack();
    const answer = executeAnswerOf(await run);

    expect(answer.error?.kind).toBe('waiting');
    expect(answer.effects).toEqual({
      filesChanged: [join(s.realRoot, 'notes.txt')],
      commands: 0,
      mcpCalls: 0,
      refused: [],
    });
  });

  it('answers no effects for a script that only reads', async () => {
    const fx = await fixture();
    const s = await scene(fx, { files: true, mode: 'auto' });

    const answer = executeAnswerOf(
      await executeCall(
        s.server,
        "return (await fs.read('notes.txt', { limit: 1 })).content;",
      ),
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toBe('alpha');
    expect(answer).not.toHaveProperty('effects');
  });
});

describe('edit bridge — the flag', () => {
  it('offers no fs.edit or fs.write while the bridge is off, and lists both when it is on', async () => {
    const fx = await fixture();

    const off = await scene(fx, { files: true, edits: false, mode: 'auto' });
    const offAnswer = executeAnswerOf(
      await executeCall(
        off.server,
        [
          'let editMessage = null;',
          "try { await fs.edit('notes.txt', 'alpha', 'ALPHA'); } catch (e) { editMessage = e.message; }",
          'let writeMessage = null;',
          "try { await fs.write('new.txt', 'x'); } catch (e) { writeMessage = e.message; }",
          'return { editMessage, writeMessage };',
        ].join('\n'),
      ),
    );
    expect(offAnswer.result).toEqual({
      editMessage: expect.stringContaining(
        'fs.edit is not offered to this agent',
      ),
      writeMessage: expect.stringContaining(
        'fs.write is not offered to this agent',
      ),
    });
    expect(await readFile(join(off.root, 'notes.txt'), 'utf8')).toBe(NOTES);
    await expect(stat(join(off.root, 'new.txt'))).rejects.toThrow();
    const offExecute = listingOf(
      await post(off.server, rpc('tools/list', {})),
    ).find((tool) => tool.name === 'execute');
    expect(offExecute?.description).not.toMatch(/^fs\.edit\(/m);
    expect(offExecute?.description).not.toMatch(/^fs\.write\(/m);

    const on = await scene(fx, { files: false, edits: true, mode: 'auto' });
    const onExecute = listingOf(
      await post(on.server, rpc('tools/list', {})),
    ).find((tool) => tool.name === 'execute');
    expect(onExecute?.description).toMatch(/^fs\.edit\(/m);
    expect(onExecute?.description).toMatch(/^fs\.write\(/m);
    expect(onExecute?.description).not.toMatch(/^fs\.read\(/m);
  });
});
