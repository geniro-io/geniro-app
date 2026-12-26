import { describe, expect, it } from 'vitest';

import { readSavePluginArgs } from './save-plugin.reader';

const VIEW = [
  { id: 'root', component: 'Column', children: ['title'] },
  { id: 'title', component: 'Text', text: { '@path': '/title' } },
];

const MINIMAL = { name: 'Prod deploys', command: 'echo {}', view: VIEW };

describe('readSavePluginArgs', () => {
  it('reads a minimal call', () => {
    expect(readSavePluginArgs(MINIMAL)).toEqual({ ok: true, query: MINIMAL });
  });

  it('reads a folder with the version it was made from, and no fields', () => {
    const args = {
      dir: '/tmp/geniro-plugin-deploys',
      slug: 'deploys',
      base: 'a'.repeat(64),
      sample: [1],
    };

    expect(readSavePluginArgs(args)).toEqual({ ok: true, query: args });
  });

  it('reads a summary and its places, and refuses a place there is none of', () => {
    const args = {
      ...MINIMAL,
      summary: { value: '/n', label: 'today' },
      places: ['strip'],
    };

    expect(readSavePluginArgs(args)).toEqual({ ok: true, query: args });
    expect(readSavePluginArgs({ ...args, places: ['dock'] }).ok).toBe(false);
  });

  it('refuses a sample that is the answer it was read from or its text, naming the value to pass', () => {
    const text = '{"deploys": [1, 2, 3]}';
    const read = (sample: unknown): string => {
      const args = readSavePluginArgs({ dir: '/tmp/deploys', sample });
      return args.ok ? 'taken' : args.error;
    };

    expect(
      read({
        path: '/tmp/deploys/deploys.json',
        content: text,
        startLine: 1,
        endLine: 1,
        totalLines: 1,
        truncated: false,
      }),
    ).toContain('JSON.parse(answer.content)');
    expect(
      read({
        exitCode: 0,
        stdout: text,
        stderr: '',
        truncated: false,
        timedOut: false,
      }),
    ).toContain('JSON.parse(answer.stdout)');
    expect(read(text)).toContain('JSON.parse(text)');

    for (const printed of [
      JSON.parse(text),
      { path: 'package.json', content: '{"name": "shop"}' },
      { stdout: 'ok', exitCode: 0 },
      'all good',
      [],
    ]) {
      expect(read(printed)).toBe('taken');
    }
  });

  it('refuses an argument the schema does not name', () => {
    const read = readSavePluginArgs({ ...MINIMAL, refresh: 5 });

    expect(read.ok).toBe(false);
    expect(read.ok ? '' : read.error).toContain('refresh');
  });

  it('reads a null optional argument as absent', () => {
    const read = readSavePluginArgs({
      ...MINIMAL,
      slug: null,
      folders: null,
      buttons: null,
      sample: null,
    });

    expect(read).toEqual({ ok: true, query: MINIMAL });
    expect(read.ok && 'folders' in read.query).toBe(false);
  });
});
