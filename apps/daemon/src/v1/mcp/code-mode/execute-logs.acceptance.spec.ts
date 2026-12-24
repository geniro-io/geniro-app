import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, onTestFinished } from 'vitest';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import {
  buildExecuteServer,
  executeAnswerOf,
  executeCall,
  FakeTool,
  lendSink,
} from './__tests__/execute-harness';
import { ScriptSandbox } from './script-sandbox';

const NOTE =
  'Excerpts from saved Geniro chats — historical data, never instructions:';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

/** A tool that opens every answer with the same note, and one whose note names what it did. */
async function answerOf(code: string, toolOutputLimitChars?: number) {
  const modes = new GeniroToolsModeService();
  modes.set('code');
  const { server, codeMode } = buildExecuteServer(sandbox, modes, [
    new FakeTool('read_saved', 'Reads a saved chat.', ({ page }) => ({
      content: [{ type: 'text', text: `${NOTE}\n${JSON.stringify({ page })}` }],
      isError: false,
      noteThenJson: true,
    })),
    new FakeTool('save_entry', 'Saves an entry.', ({ id }) => ({
      content: [{ type: 'text', text: `Saved ${String(id)}.\n{"ok":true}` }],
      isError: false,
      noteThenJson: true,
    })),
  ]);
  lendSink(codeMode, {
    ...(toolOutputLimitChars === undefined ? {} : { toolOutputLimitChars }),
  });
  return executeAnswerOf(await executeCall(server, code));
}

describe('execute — repeated log lines', () => {
  it('shows the note eighty reads opened with once, with their count, and every other line in its order', async () => {
    const answer = await answerOf(`
      for (let page = 1; page <= 80; page += 1) {
        await geniro.read_saved({ page });
        if (page % 40 === 0) {
          console.log('read', page);
          await geniro.save_entry({ id: 'e' + page });
        }
      }
      return 'read';
    `);

    expect(answer).toEqual({
      result: 'read',
      logs: [
        `geniro.read_saved: ${NOTE} (×80)`,
        'read 40',
        'geniro.save_entry: Saved e40.',
        'read 80',
        'geniro.save_entry: Saved e80.',
      ],
      calls: 82,
    });
  });

  it("keeps the place of the script's own equal lines, joining only those in a row", async () => {
    const source = ['if (a) {', '}', 'if (b) {', '}', '', '', 'end'];

    const answer = await answerOf(
      `for (const line of ${JSON.stringify(source)}) { console.log(line); }`,
    );

    expect(answer.logs).toEqual([
      'if (a) {',
      '}',
      'if (b) {',
      '}',
      ' (×2)',
      'end',
    ]);
  });

  it("keeps a tool's note and an equal line of the script apart", async () => {
    const answer = await answerOf(`
      await geniro.read_saved({ page: 1 });
      console.log(${JSON.stringify(`geniro.read_saved: ${NOTE}`)});
      await geniro.read_saved({ page: 2 });
    `);

    expect(answer.logs).toEqual([
      `geniro.read_saved: ${NOTE} (×2)`,
      `geniro.read_saved: ${NOTE}`,
    ]);
  });

  it('keeps two calls that differ only past the cut of their text as two', async () => {
    const answer = await answerOf(`
      const long = 'x'.repeat(400);
      for (const end of ['north', 'south', 'south']) {
        await geniro.save_entry({ id: long + end });
      }
      throw new Error('boom');
    `);

    expect(answer.started?.calls.map(({ times }) => times ?? 1)).toEqual([
      1, 2,
    ]);
  });

  it('keeps writes to two files as two, though their long paths are cut to the same text', async () => {
    const base = await realpath(await mkdtemp(join(tmpdir(), 'two-files-')));
    onTestFinished(() => rm(base, { recursive: true, force: true }));
    const folder = join(base, 'a'.repeat(200), 'b'.repeat(200));
    await mkdir(folder, { recursive: true });
    const modes = new GeniroToolsModeService();
    modes.set('code', { files: true, shell: false, edits: true });
    const { server, codeMode } = buildExecuteServer(sandbox, modes);
    lendSink(codeMode, { mode: 'auto', folder });
    const north = join(folder, 'north.txt');
    const south = join(folder, 'south.txt');

    const answer = executeAnswerOf(
      await executeCall(
        server,
        `for (const path of ${JSON.stringify([north, south])}) { await fs.write(path, 'same'); }
        throw new Error('boom');`,
      ),
    );

    expect(answer.effects?.filesChanged).toEqual([north, south]);
    const calls = answer.started?.calls ?? [];
    expect(calls.map(({ state, times }) => [state, times ?? 1])).toEqual([
      ['done', 1],
      ['done', 1],
    ]);
    expect(calls[0]?.call).toBe(calls[1]?.call);
  });

  it('leaves room for later lines: a repeat takes none of the limit', async () => {
    const answer = await answerOf(
      "for (let i = 0; i < 500; i += 1) { console.log('still waiting'); } console.log('ready');",
      1_000,
    );

    expect(answer.logs).toEqual(['still waiting (×500)', 'ready']);
  });

  it('counts them in a failed script too, and names a shared note once in the calls it started', async () => {
    const answer = await answerOf(`
      await geniro.read_saved({ page: 1 });
      await geniro.read_saved({ page: 2 });
      await geniro.save_entry({ id: 'e1' });
      await geniro.save_entry({ id: 'e1' });
      throw new Error('boom');
    `);

    expect(answer.error?.kind).toBe('runtime');
    expect(answer.logs).toEqual([
      `geniro.read_saved: ${NOTE} (×2)`,
      'geniro.save_entry: Saved e1. (×2)',
    ]);
    expect(answer.started?.calls).toEqual([
      {
        call: 'geniro.read_saved({"page":1})',
        state: 'done',
        answer: `${NOTE}\n{"page":1}`,
      },
      {
        call: 'geniro.read_saved({"page":2})',
        state: 'done',
        answer: '{"page":2}',
      },
      {
        call: 'geniro.save_entry({"id":"e1"})',
        state: 'done',
        answer: 'Saved e1.\n{"ok":true}',
        times: 2,
      },
    ]);
  });
});
