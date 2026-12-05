import { afterAll, describe, expect, it } from 'vitest';

import {
  SCRIPT_LIMITS,
  type ScriptCallAnswer,
  type ScriptLimits,
  type ScriptRun,
  ScriptSandbox,
} from './script-sandbox';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

function run(
  code: string,
  overrides: Partial<Omit<ScriptRun, 'code' | 'limits'>> & {
    limits?: Partial<ScriptLimits>;
  } = {},
) {
  const logs: string[] = [];
  const calls: { name: string; input: unknown }[] = [];
  const described: string[] = [];
  const outcome = sandbox.run({
    code,
    names: overrides.names ?? ['echo'],
    describes: overrides.describes ?? { echo: 'geniro.echo(input)' },
    limits: { ...SCRIPT_LIMITS, ...overrides.limits },
    onCall:
      overrides.onCall ??
      ((name, input): Promise<ScriptCallAnswer> => {
        calls.push({ name, input });
        return Promise.resolve({ ok: true, value: { echoed: input } });
      }),
    onLog: (level, text) => logs.push(`${level}: ${text}`),
    onDescribe: (name) => described.push(name),
    signal: overrides.signal ?? new AbortController().signal,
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
    const { outcome } = run(
      'const [a, b] = await Promise.all([geniro.echo({ n: 1 }), geniro.echo({ n: 2 })]); return [a.echoed.n, b.echoed.n];',
      {
        onCall: async (_name, input) => {
          order.push(`start ${JSON.stringify(input)}`);
          await new Promise((resolve) => {
            setTimeout(resolve, 20);
          });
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

  it('reports each describe to the parent, in the order the script reads them', async () => {
    const { outcome, described } = run(
      "geniro.describe('echo'); geniro.describe('nope'); return geniro.describe('echo').length;",
    );
    expect(await outcome).toMatchObject({ ok: true });
    expect(described).toEqual(['echo', 'nope', 'echo']);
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
