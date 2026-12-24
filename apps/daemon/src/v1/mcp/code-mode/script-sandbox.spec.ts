import { afterAll, describe, expect, it } from 'vitest';

import { readAnalyzedValueSetup } from './analyzed-value';
import {
  SCRIPT_LIMITS,
  type ScriptCallAnswer,
  type ScriptLimits,
  type ScriptNamespace,
  type ScriptRun,
  ScriptSandbox,
  stuckScriptMessage,
} from './script-sandbox';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

const GENIRO: ScriptNamespace = {
  name: 'geniro',
  functions: ['echo'],
  describes: { echo: 'geniro.echo(input)' },
};

function run(
  code: string,
  overrides: Partial<
    Pick<ScriptRun, 'namespaces' | 'signal' | 'answerBy' | 'onWake'> & {
      limits: Partial<ScriptLimits>;
      onCall: (name: string, input: unknown) => Promise<ScriptCallAnswer>;
    }
  > = {},
) {
  const logs: string[] = [];
  const calls: { name: string; input: unknown }[] = [];
  const described: string[] = [];
  const onCall =
    overrides.onCall ??
    ((name: string, input: unknown): Promise<ScriptCallAnswer> => {
      calls.push({ name, input });
      return Promise.resolve({ ok: true, value: { echoed: input } });
    });
  const outcome = sandbox.run({
    code,
    namespaces: overrides.namespaces ?? [GENIRO],
    limits: { ...SCRIPT_LIMITS, ...overrides.limits },
    onCall: (_namespace, name, args) => onCall(name, args[0]),
    onLog: (level, text) => logs.push(`${level}: ${text}`),
    onDescribe: (namespace, name) => described.push(`${namespace}.${name}`),
    signal: overrides.signal ?? new AbortController().signal,
    answerBy: overrides.answerBy ?? null,
    onWake: overrides.onWake ?? (() => null),
  });
  return { outcome, logs, calls, described };
}

describe('ScriptSandbox', () => {
  it('returns what the script returns and the lines it logged', async () => {
    const { outcome, logs, calls } = run(
      "console.log('a', 1); const r = await geniro.echo({ x: 2 }); return r.echoed.x + 1;",
    );
    expect(await outcome).toEqual({ ok: true, value: 3 });
    expect(logs).toEqual(['log: a 1']);
    expect(calls).toEqual([{ name: 'echo', input: { x: 2 } }]);
  });

  it('runs calls made together at once', async () => {
    const order: string[] = [];
    let bothStarted!: () => void;
    const together = new Promise<void>((resolve) => {
      bothStarted = resolve;
    });
    const { outcome } = run(
      'const [a, b] = await Promise.all([geniro.echo({ n: 1 }), geniro.echo({ n: 2 })]); return [a.echoed.n, b.echoed.n];',
      {
        onCall: async (_name, input) => {
          order.push(`start ${JSON.stringify(input)}`);
          if (order.length === 2) {
            bothStarted();
          }
          await together;
          order.push(`end ${JSON.stringify(input)}`);
          return { ok: true, value: { echoed: input } };
        },
      },
    );
    expect(await outcome).toEqual({ ok: true, value: [1, 2] });
    expect(order.slice(0, 2)).toEqual(['start {"n":1}', 'start {"n":2}']);
  });

  it('gives the script no network, modules, process or timers', async () => {
    const { outcome } = run(
      'return [typeof fetch, typeof require, typeof process, typeof setTimeout, typeof XMLHttpRequest];',
    );
    expect(await outcome).toEqual({
      ok: true,
      value: ['undefined', 'undefined', 'undefined', 'undefined', 'undefined'],
    });
    const imported = run("return await import('node:fs');");
    expect(await imported.outcome).toMatchObject({ ok: false });
  });

  it('stops a busy loop at the run-time limit', async () => {
    const { outcome } = run('while (true) {}', { limits: { runMs: 200 } });
    expect(await outcome).toMatchObject({
      ok: false,
      error: { kind: 'timeout' },
    });
  });

  it('does not count time a call is pending toward the run-time limit', async () => {
    const { outcome } = run("await geniro.echo({}); return 'done';", {
      limits: { runMs: 150 },
      onCall: async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 400);
        });
        return { ok: true, value: null };
      },
    });
    expect(await outcome).toEqual({ ok: true, value: 'done' });
  });

  it('stops a script past the memory limit', async () => {
    const { outcome } = run(
      "const parts = []; for (let i = 0; i < 1e7; i++) parts.push('x'.repeat(64) + i); return parts.length;",
      { limits: { memoryBytes: 8 * 1024 * 1024 } },
    );
    expect(await outcome).toMatchObject({
      ok: false,
      error: { kind: 'memory' },
    });
  });

  it('takes no call the script had already made when it was stopped', async () => {
    const stop = new AbortController();
    const taken: unknown[] = [];
    const { outcome } = run(
      'await Promise.all([1, 2, 3].map((n) => geniro.echo({ n })));',
      {
        signal: stop.signal,
        onCall: (_name, input) => {
          taken.push(input);
          stop.abort();
          return Promise.resolve({ ok: true, value: null });
        },
      },
    );

    expect(await outcome).toMatchObject({
      ok: false,
      error: { kind: 'cancelled' },
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(taken).toEqual([{ n: 1 }]);
  });

  it('fails the call past the call limit', async () => {
    const { outcome, calls } = run(
      'for (let i = 0; i < 4; i++) { await geniro.echo({ i }); } return 1;',
      { limits: { maxCalls: 3 } },
    );
    expect(await outcome).toMatchObject({
      ok: false,
      error: { kind: 'calls' },
    });
    expect(calls).toHaveLength(3);
  });

  it('runs a script written with TypeScript annotations', async () => {
    const { outcome } = run(
      "type Task = { id: string };\nconst ids = (tasks: Task[]): string[] => tasks.map((t: Task) => t.id);\nreturn ids([{ id: 'a' }, { id: 'b' }]);",
    );
    expect(await outcome).toEqual({ ok: true, value: ['a', 'b'] });
  });

  it('throws a refused call inside the script, where it can be caught', async () => {
    const refused = (): Promise<ScriptCallAnswer> =>
      Promise.resolve({
        ok: false,
        error: { kind: 'denied', message: 'the user denied geniro.echo' },
      });
    const caught = run(
      'try { await geniro.echo({}); return "no"; } catch (e) { return [e.name, e.kind, e.message]; }',
      { onCall: refused },
    );
    expect(await caught.outcome).toEqual({
      ok: true,
      value: ['GeniroToolError', 'denied', 'the user denied geniro.echo'],
    });
    const uncaught = run('await geniro.echo({}); return 1;', {
      onCall: refused,
    });
    expect(await uncaught.outcome).toMatchObject({
      ok: false,
      error: { kind: 'denied', message: 'the user denied geniro.echo' },
    });
  });

  it('names the line of a syntax error and of a runtime error', async () => {
    const syntax = run('const a = 1;\nconst = 2;');
    expect(await syntax.outcome).toMatchObject({
      ok: false,
      error: { kind: 'syntax', line: 2 },
    });
    const runtime = run('const a = 1;\nnull.x;');
    expect(await runtime.outcome).toMatchObject({
      ok: false,
      error: { kind: 'runtime', line: 2 },
    });
  });

  it('reads a JSON.parse of a value that is not JSON text as a runtime error at its line', async () => {
    const outcome = await run(
      'const r = await geniro.echo({});\nconst d = JSON.parse(r.text);\nreturn d;',
    ).outcome;
    const error = outcome.ok ? null : outcome.error;
    expect(error).toMatchObject({ kind: 'runtime', line: 2 });
    expect(error?.message).toContain('JSON.parse');
    expect(error?.message).toContain('r.text');
  });

  it('keeps a script that does not compile as syntax, and quotes its line', async () => {
    const outcome = await run('const a = 1;\nconst = 2;').outcome;
    const error = outcome.ok ? null : outcome.error;
    expect(error).toMatchObject({ kind: 'syntax', line: 2 });
    expect(error?.message).toMatch(/ — line 2: const = 2;$/);
  });

  it('ends a runtime error with the line of the agent code it failed on', async () => {
    const outcome = await run('const a = 1;\nnull.x;').outcome;
    const error = outcome.ok ? null : outcome.error;
    expect(error).toMatchObject({ kind: 'runtime', line: 2 });
    expect(error?.message).toMatch(/ — line 2: null\.x;$/);
  });

  it('cuts a long line to 120 characters in the message', async () => {
    const line = "const v = '" + 'y'.repeat(200) + "'; null.x;";
    const outcome = await run(line).outcome;
    const error = outcome.ok ? null : outcome.error;
    expect(error).toMatchObject({ kind: 'runtime', line: 1 });
    expect(
      error?.message.endsWith(' — line 1: ' + line.slice(0, 120) + '…'),
    ).toBe(true);
    expect(error?.message).not.toContain('(async');
  });

  it('keeps the agent line number in a TypeScript script', async () => {
    const outcome = await run(
      'type T = { a: number };\nconst v: T = { a: 1 };\nconst n: number = v.a;\nnull.x;',
    ).outcome;
    const error = outcome.ok ? null : outcome.error;
    expect(error).toMatchObject({ kind: 'runtime', line: 4 });
    expect(error?.message).toMatch(/ — line 4: null\.x;$/);
  });

  it('quotes the line of a TypeScript script as the agent wrote it, types included', async () => {
    const outcome = await run(
      'const r: unknown = undefined;\nconst c = JSON.parse(r as unknown as string);',
    ).outcome;
    const error = outcome.ok ? null : outcome.error;
    expect(error).toMatchObject({ kind: 'runtime', line: 2 });
    expect(error?.message).toMatch(
      / — line 2: const c = JSON\.parse\(r as unknown as string\);$/,
    );
  });

  it('runs undefined, null, nullish and optional access, template strings, annotations, an await in a loop and a return', async () => {
    const { outcome } = run(
      [
        'const u = undefined;',
        'const n: number | null = null;',
        "const t = `v=${u ?? 'd'}`;",
        'const o = { a: { b: 2 } };',
        'let sum = 0;',
        'for (const i of [1, 2]) { const r = await geniro.echo({ i }); sum += r.echoed.i; }',
        "return [u === undefined, n ?? 'nil', o?.a?.b, o.x?.y ?? 'none', t, sum];",
      ].join('\n'),
    );
    expect(await outcome).toEqual({
      ok: true,
      value: [true, 'nil', 2, 'none', 'v=d', 3],
    });
  });

  it('says why a JSON.parse of text that is not JSON failed', async () => {
    const outcome = await run("return JSON.parse('nope');").outcome;
    const error = outcome.ok ? null : outcome.error;
    expect(error).toMatchObject({ kind: 'runtime', line: 1 });
    expect(error?.message).toContain(
      'JSON.parse was given something that is not whole JSON text',
    );
    expect(error?.message).toContain('already resolves with parsed data');
    expect(error?.message).toContain('pageKind "jsonChunk"');
    expect(error?.message).not.toContain('needs no JSON.parse');
  });

  describe('geniro.readAnalyzedValue', () => {
    const ANALYSIS: ScriptNamespace = {
      name: 'geniro',
      functions: ['read_analyzed_thread'],
      describes: {},
      setup: readAnalyzedValueSetup(['read_analyzed_thread']),
    };
    const pages = (
      answers: Record<string, unknown>[],
      asked: unknown[],
    ): ((name: string, input: unknown) => Promise<ScriptCallAnswer>) => {
      let index = 0;
      return (_name, input) => {
        asked.push(input);
        const value = answers[index] ?? { error: 'NO_MORE' };
        index += 1;
        return Promise.resolve({ ok: true, value });
      };
    };
    const part = (
      pageKind: string,
      text: string,
      next: Record<string, unknown> | null,
    ) => ({ pageKind, text, lastPart: next === null, next });

    it('joins the parts of one JSON document by their next and parses them once the last part came', async () => {
      const asked: unknown[] = [];
      const { outcome } = run(
        "return geniro.readAnalyzedValue({ view: 'digest' });",
        {
          namespaces: [ANALYSIS],
          onCall: pages(
            [
              part('jsonChunk', '{"totals":{"fl', { offset: 14 }),
              part('jsonChunk', 'ags":3},"th', { offset: 25 }),
              part('jsonChunk', 'reads":[]}', null),
            ],
            asked,
          ),
        },
      );
      expect(await outcome).toEqual({
        ok: true,
        value: { totals: { flags: 3 }, threads: [] },
      });
      expect(asked).toEqual([
        { view: 'digest' },
        { view: 'digest', offset: 14 },
        { view: 'digest', offset: 25 },
      ]);
    });

    it('answers the joined plain text of a textChunk without parsing it', async () => {
      const { outcome } = run(
        "return geniro.readAnalyzedValue({ view: 'item', seq: 4 });",
        {
          namespaces: [ANALYSIS],
          onCall: pages(
            [
              part('textChunk', 'no, that is ', { offset: 12 }),
              part('textChunk', 'wrong', null),
            ],
            [],
          ),
        },
      );
      expect(await outcome).toEqual({ ok: true, value: 'no, that is wrong' });
    });

    it('answers a records page as it came, never joining it with the next records', async () => {
      const asked: unknown[] = [];
      const records = {
        pageKind: 'records',
        total: 9,
        from: 0,
        records: [{ a: 1 }],
        next: { section: 'versions', offset: 1 },
      };
      const { outcome } = run(
        "return geniro.readAnalyzedValue({ view: 'history', section: 'versions' });",
        { namespaces: [ANALYSIS], onCall: pages([records], asked) },
      );
      expect(await outcome).toEqual({ ok: true, value: records });
      expect(asked).toHaveLength(1);
    });

    it('answers the section and the cursor of the document when its joined parts are not JSON', async () => {
      const { outcome } = run(
        "return geniro.readAnalyzedValue({ view: 'history', section: 'versions', offset: 1, part: 0 });",
        {
          namespaces: [ANALYSIS],
          onCall: pages(
            [
              part('jsonChunk', '{"a":', {
                section: 'versions',
                offset: 1,
                part: 5,
              }),
              part('jsonChunk', 'oops', null),
            ],
            [],
          ),
        },
      );
      expect(await outcome).toMatchObject({
        ok: true,
        value: {
          error: 'NOT_JSON',
          section: 'versions',
          cursor: { view: 'history', section: 'versions', offset: 1, part: 0 },
        },
      });
    });

    it('stops at a refusal between parts and names it with the section and the cursor', async () => {
      const { outcome } = run(
        "return geniro.readAnalyzedValue({ view: 'runs' });",
        {
          namespaces: [ANALYSIS],
          onCall: pages(
            [
              part('jsonChunk', '{"runs":[', { offset: 9 }),
              { error: 'RUNS_CHANGED', message: 'read view=runs again' },
            ],
            [],
          ),
        },
      );
      expect(await outcome).toMatchObject({
        ok: true,
        value: {
          error: 'RUNS_CHANGED',
          message: 'read view=runs again',
          section: null,
          cursor: { view: 'runs' },
        },
      });
    });

    it('answers a refusal on the first page with the section and the cursor too', async () => {
      const { outcome } = run(
        "return geniro.readAnalyzedValue({ view: 'history', section: 'versions', offset: 0 });",
        {
          namespaces: [ANALYSIS],
          onCall: pages(
            [{ error: 'NOT_A_TEAM', message: 'it has no team' }],
            [],
          ),
        },
      );
      expect(await outcome).toEqual({
        ok: true,
        value: {
          error: 'NOT_A_TEAM',
          message: 'it has no team',
          section: 'versions',
          cursor: { view: 'history', section: 'versions', offset: 0 },
        },
      });
    });

    it('answers a read that failed between parts with the section and the cursor, rather than throwing', async () => {
      let index = 0;
      const { outcome } = run(
        "return geniro.readAnalyzedValue({ view: 'history', section: 'versions', offset: 3, part: 0 });",
        {
          namespaces: [ANALYSIS],
          onCall: () => {
            index += 1;
            return Promise.resolve(
              index === 1
                ? {
                    ok: true,
                    value: part('jsonChunk', '{"a":', {
                      section: 'versions',
                      offset: 3,
                      part: 5,
                    }),
                  }
                : {
                    ok: false,
                    error: {
                      kind: 'tool',
                      message: 'the daemon is restarting',
                    },
                  },
            );
          },
        },
      );
      expect(await outcome).toEqual({
        ok: true,
        value: {
          error: 'READ_FAILED',
          message: 'the daemon is restarting',
          section: 'versions',
          cursor: { view: 'history', section: 'versions', offset: 3, part: 0 },
        },
      });
    });

    it('is not defined where read_analyzed_thread is not offered', () => {
      expect(readAnalyzedValueSetup(['echo'])).toBeUndefined();
    });
  });

  it('keeps a runtime SyntaxError that is not from JSON.parse as runtime, without the hint', async () => {
    const outcome = await run("return new RegExp('[');").outcome;
    const error = outcome.ok ? null : outcome.error;
    expect(error).toMatchObject({ kind: 'runtime', line: 1 });
    expect(error?.message).not.toContain('JSON.parse');
  });

  it('answers describe from the catalog it was given', async () => {
    const { outcome } = run(
      "return [geniro.describe('echo'), geniro.describe('nope')];",
    );
    const result = await outcome;
    expect(result).toMatchObject({ ok: true });
    const [known, unknown] = (result as { value: string[] }).value;
    expect(known).toBe('geniro.echo(input)');
    expect(unknown).toContain('not offered');
  });

  it('answers describe as a promise, as every other function does', async () => {
    const { outcome } = run(
      "const read = geniro.describe('echo'); return [await read, await read.catch(() => 'caught'), await read.then((text) => typeof text), (await Promise.all([read]))[0], await geniro.describe('nope').catch(() => 'caught')];",
    );
    const result = await outcome;
    expect(result).toMatchObject({ ok: true });
    const [text, afterCatch, typeAwaited, fromAll, unknown] = (
      result as { value: unknown[] }
    ).value;
    expect(text).toBe('geniro.echo(input)');
    expect(afterCatch).toBe('geniro.echo(input)');
    expect(typeAwaited).toBe('string');
    expect(fromAll).toBe('geniro.echo(input)');
    expect(unknown).toContain('not offered');
  });

  it('still reads as its text in a script that does not await it', async () => {
    const { outcome, logs } = run(
      `const d = geniro.describe('echo');
      console.log(d);
      return {
        joined: 'see ' + d,
        templated: \`\${d}\`,
        length: d.length,
        has: d.includes('echo'),
        parts: d.split('.'),
        first: d.slice(0, 6),
        letters: [...d].length,
        initial: d[0].toUpperCase(),
        last: d[d.length - 1],
        keys: Object.keys(d).slice(0, 2),
        json: JSON.stringify({ d }),
        nested: { d },
        listed: [d],
        returned: d,
      };`,
    );

    expect(await outcome).toEqual({
      ok: true,
      value: {
        joined: 'see geniro.echo(input)',
        templated: 'geniro.echo(input)',
        length: 18,
        has: true,
        parts: ['geniro', 'echo(input)'],
        first: 'geniro',
        letters: 18,
        initial: 'G',
        last: ')',
        keys: ['0', '1'],
        json: '{"d":"geniro.echo(input)"}',
        nested: { d: 'geniro.echo(input)' },
        listed: ['geniro.echo(input)'],
        returned: 'geniro.echo(input)',
      },
    });
    expect(logs).toEqual(['log: geniro.echo(input)']);
  });

  it('reports each describe to the parent, in the order the script reads them', async () => {
    const { outcome, described } = run(
      "geniro.describe('echo'); geniro.describe('nope'); return geniro.describe('echo').length;",
    );
    expect(await outcome).toMatchObject({ ok: true });
    expect(described).toEqual(['geniro.echo', 'geniro.nope', 'geniro.echo']);
  });

  it('hangs each namespace on its own global, with every argument of a call passed on', async () => {
    const seen: {
      namespace: string;
      name: string;
      args: readonly unknown[];
    }[] = [];
    const described: string[] = [];
    const outcome = await sandbox.run({
      code: "const a = await fs.read('a.txt', { limit: 2 }); const b = await geniro.echo({ x: 1 }); return [a, b, fs.describe('read')];",
      namespaces: [
        GENIRO,
        {
          name: 'fs',
          functions: ['read'],
          describes: { read: 'fs.read(path)' },
        },
      ],
      limits: SCRIPT_LIMITS,
      onCall: (namespace, name, args) => {
        seen.push({ namespace, name, args });
        return Promise.resolve({ ok: true, value: `${namespace}.${name}` });
      },
      onLog: () => {},
      onDescribe: (namespace, name) => described.push(`${namespace}.${name}`),
      signal: new AbortController().signal,
      answerBy: null,
      onWake: () => null,
    });
    expect(outcome).toEqual({
      ok: true,
      value: ['fs.read', 'geniro.echo', 'fs.read(path)'],
    });
    expect(seen).toEqual([
      { namespace: 'fs', name: 'read', args: ['a.txt', { limit: 2 }] },
      { namespace: 'geniro', name: 'echo', args: [{ x: 1 }] },
    ]);
    expect(described).toEqual(['fs.read']);
  });

  it('rejects a function a namespace does not carry inside the script, naming that namespace', async () => {
    const { outcome } = run(
      'try { await fs.write("a", "b"); } catch (e) { return [e.kind, e.message]; }',
      {
        namespaces: [
          GENIRO,
          {
            name: 'fs',
            functions: ['read'],
            describes: { read: 'fs.read(path)' },
          },
        ],
      },
    );
    expect(await outcome).toEqual({
      ok: true,
      value: [
        'tool',
        'fs.write is not offered to this agent; fs.describe(name) names what is',
      ],
    });
  });

  it('reads a describe asked with the namespace written in, as the same function', async () => {
    const described: string[] = [];
    const outcome = await sandbox.run({
      code: "return [fs.describe('fs.read'), fs.describe('read')];",
      namespaces: [
        GENIRO,
        {
          name: 'fs',
          functions: ['read'],
          describes: { read: 'fs.read(path)' },
        },
      ],
      limits: SCRIPT_LIMITS,
      onCall: () => Promise.resolve({ ok: true, value: null }),
      onLog: () => {},
      onDescribe: (namespace, name) => described.push(`${namespace}.${name}`),
      signal: new AbortController().signal,
      answerBy: null,
      onWake: () => null,
    });
    expect(outcome).toEqual({
      ok: true,
      value: ['fs.read(path)', 'fs.read(path)'],
    });
    expect(described).toEqual(['fs.read', 'fs.read']);
  });

  it('leaves a namespace it was not given undefined', async () => {
    const { outcome } = run('return typeof fs;');
    expect(await outcome).toEqual({ ok: true, value: 'undefined' });
  });

  it('counts calls of every namespace toward one call limit', async () => {
    const { outcome } = run(
      "await geniro.echo({}); await fs.read('a'); await fs.read('b'); return 1;",
      {
        limits: { maxCalls: 2 },
        namespaces: [
          GENIRO,
          { name: 'fs', functions: ['read'], describes: {} },
        ],
      },
    );
    expect(await outcome).toMatchObject({
      ok: false,
      error: { kind: 'calls', message: 'the script made more than 2 calls' },
    });
  });

  it('ends a script that waits on a promise nothing can settle as unsettled, naming the line it waits at', async () => {
    const { outcome } = run(
      "await geniro.echo({});\nawait new Promise((resolve) => resolve);\nreturn 'never';",
    );
    expect(await outcome).toEqual({
      ok: false,
      error: {
        kind: 'unsettled',
        message: stuckScriptMessage(
          ' — line 2: await new Promise((resolve) => resolve);',
        ),
        line: 2,
      },
    });
  });

  it('names the line of the newest promise left open, not one whose resolve already ran or whose executor threw', async () => {
    const { outcome } = run(
      [
        'const never = new Promise(() => {});',
        'await new Promise((resolve) => resolve(1));',
        'await new Promise(() => { throw new Error("x"); }).catch(() => 0);',
        'await geniro.echo({});',
        'await never;',
      ].join('\n'),
    );
    expect(await outcome).toMatchObject({
      ok: false,
      error: { kind: 'unsettled', line: 1 },
    });
  });

  it('keeps instanceof, statics and subclasses of Promise working under the line watch', async () => {
    const { outcome } = run(
      [
        'class Later extends Promise {}',
        'const call = geniro.echo({ n: 1 });',
        'const all = await Promise.all([call, Promise.resolve(2), new Later((r) => r(3))]);',
        'return [call instanceof Promise, new Later((r) => r(0)) instanceof Later, all[1], all[2]];',
      ].join('\n'),
    );
    expect(await outcome).toEqual({ ok: true, value: [true, true, 2, 3] });
  });

  it('keeps waiting on a promise a call that is still out settles', async () => {
    const { outcome } = run(
      'const p = new Promise((resolve) => { geniro.echo({ n: 1 }).then(resolve); }); return (await p).echoed.n;',
      {
        onCall: async (_name, input) => {
          await new Promise((resolve) => {
            setTimeout(resolve, 100);
          });
          return { ok: true, value: { echoed: input } };
        },
      },
    );
    expect(await outcome).toEqual({ ok: true, value: 1 });
  });

  describe('sleep', () => {
    it('pauses the script for the time asked, off its run-time limit', async () => {
      const { outcome } = run(
        'const from = Date.now(); const slept = await sleep(400); return [slept === undefined, Date.now() - from >= 390];',
        { limits: { runMs: 150 } },
      );
      expect(await outcome).toEqual({ ok: true, value: [true, true] });
    });

    it('lets calls made beside it settle while it pauses', async () => {
      const { outcome } = run(
        "const order = []; await Promise.all([sleep(200).then(() => order.push('slept')), geniro.echo({}).then(() => order.push('called'))]); return order;",
      );
      expect(await outcome).toEqual({ ok: true, value: ['called', 'slept'] });
    });

    it('refuses a pause longer than one call may take', async () => {
      const { outcome } = run(
        'try { await sleep(60_000); } catch (error) { return error.message; }',
      );
      expect(await outcome).toEqual({
        ok: true,
        value: expect.stringContaining(
          'sleep(60000): a pause is at most 10 s a call and 30 s a script',
        ),
      });
    });

    it('refuses the pause that takes the script past its whole limit, pauses made together counted each', async () => {
      const { outcome } = run(
        "await Promise.all([sleep(100), sleep(100)]); await sleep(100); return 'slept too long';",
        { limits: { sleepMs: 100, sleepTotalMs: 250 } },
      );
      expect(await outcome).toMatchObject({
        ok: false,
        error: {
          kind: 'runtime',
          message: expect.stringContaining('this script has paused 0.2 s'),
          line: 1,
        },
      });
    });

    it('ends a script that loops on empty pauses, which its run time hardly counts', async () => {
      const { outcome } = run('while (true) { await sleep(0); }', {
        limits: { sleepTotalMs: 50 },
      });
      expect(await outcome).toMatchObject({
        ok: false,
        error: { message: expect.stringContaining('this script has paused') },
      });
    });

    it.each(['', "'1000'", '-1', 'NaN', 'Infinity'])(
      'refuses sleep(%s), which names no time',
      async (argument) => {
        const { outcome } = run(`await sleep(${argument}); return 1;`);
        expect(await outcome).toMatchObject({
          ok: false,
          error: {
            message: expect.stringContaining('sleep takes milliseconds'),
          },
        });
      },
    );

    it('refuses a pause past the time left to answer in, naming that time', async () => {
      const { outcome } = run("await sleep(5_000); return 'too late';", {
        answerBy: Date.now() + 1_000,
      });
      expect(await outcome).toMatchObject({
        ok: false,
        error: {
          message: expect.stringMatching(
            /^sleep\(5000\) is longer than the (0(\.\d)?|1) s left for this script to answer in time/,
          ),
        },
      });
    });

    it('charges an empty pause what it checks, so none passes a spent limit', async () => {
      const { outcome } = run(
        'await Promise.all([sleep(50), sleep(50)]); await sleep(0); return 1;',
        { limits: { sleepTotalMs: 100 } },
      );
      expect(await outcome).toMatchObject({
        ok: false,
        error: {
          message: expect.stringContaining('this script has paused 0.1 s'),
        },
      });
    });

    it('ends the script with the text its waking is refused with, running nothing more', async () => {
      const { outcome, calls } = run(
        'await sleep(20); await geniro.echo({});',
        {
          onWake: () => 'its turn is over',
        },
      );
      expect(await outcome).toEqual({
        ok: false,
        error: { kind: 'cancelled', message: 'its turn is over' },
      });
      expect(calls).toEqual([]);
    });

    it('ends with the script that never awaited it', async () => {
      const { outcome } = run("sleep(9_000); return 'done';");
      expect(await outcome).toEqual({ ok: true, value: 'done' });
    });

    it('ends at once when the script is stopped', async () => {
      const stop = new AbortController();
      const { outcome, calls } = run(
        'await geniro.echo({}); await sleep(9_000); await geniro.echo({});',
        { signal: stop.signal },
      );
      await expect.poll(() => calls.length).toBe(1);
      stop.abort();
      expect(await outcome).toMatchObject({
        ok: false,
        error: { kind: 'cancelled' },
      });
      expect(calls).toHaveLength(1);
    });

    it('holds back no other script while it pauses', async () => {
      const stop = new AbortController();
      let ended = 0;
      const paused = Array.from({ length: 4 }, () =>
        run('await sleep(9_000);', { signal: stop.signal }).outcome.then(() => {
          ended += 1;
        }),
      );
      expect(await run('return 1;').outcome).toEqual({ ok: true, value: 1 });
      expect(ended).toBe(0);
      stop.abort();
      await Promise.all(paused);
    });

    it('answers a missing timer with the pause to use instead', async () => {
      const { outcome } = run(
        'await new Promise((resolve) => setTimeout(resolve, 1000)); return 1;',
        {
          namespaces: [{ ...GENIRO, functions: ['echo', 'monitor'] }],
        },
      );
      const result = await outcome;
      expect(result).toMatchObject({
        ok: false,
        error: { kind: 'runtime', line: 1 },
      });
      const message = result.ok ? '' : result.error.message;
      expect(message).toContain('is not defined');
      expect(message).toContain('await sleep(ms)');
      expect(message).toContain('geniro.monitor');
    });

    it('names geniro.monitor only to a script that has it', async () => {
      const { outcome } = run('setInterval(() => {}, 1000);');
      const result = await outcome;
      const message = result.ok ? '' : result.error.message;
      expect(message).toContain('await sleep(ms)');
      expect(message).not.toContain('geniro.monitor');
    });
  });

  it('ends cancelled when its signal trips', async () => {
    const controller = new AbortController();
    const { outcome } = run('await geniro.echo({}); return 1;', {
      signal: controller.signal,
      onCall: () => {
        controller.abort();
        return new Promise(() => {});
      },
    });
    expect(await outcome).toMatchObject({
      ok: false,
      error: { kind: 'cancelled' },
    });
  });
});
