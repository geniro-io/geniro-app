import * as nodeModule from 'node:module';
import { Worker } from 'node:worker_threads';

import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';

/** How one script may run (decision 10 of the code-mode spec). */
export interface ScriptLimits {
  /** Time the script itself computes; time an inner call is pending does not count. */
  runMs: number;
  memoryBytes: number;
  maxCalls: number;
}

export const SCRIPT_LIMITS: ScriptLimits = {
  runMs: 30_000,
  memoryBytes: 64 * 1024 * 1024,
  maxCalls: 200,
};

/** Why a script stopped without a result — what `execute` reports as `error.kind`. */
export type ScriptErrorKind =
  | 'syntax'
  | 'runtime'
  | 'tool'
  | 'denied'
  | 'timeout'
  | 'memory'
  | 'calls'
  | 'cancelled'
  | 'waiting';

export interface ScriptError {
  kind: ScriptErrorKind;
  message: string;
  line?: number;
}

/** How a call the script made ended, as the script sees it. */
export type ScriptCallAnswer =
  | { ok: true; value: unknown }
  | { ok: false; error: { kind: 'tool' | 'denied'; message: string } };

export type ScriptOutcome =
  { ok: true; value: unknown } | { ok: false; error: ScriptError };

export interface ScriptRun {
  /** The body of an async function, JavaScript or TypeScript. */
  code: string;
  /** The functions the `geniro` object carries. */
  names: readonly string[];
  /** What `geniro.describe(name)` answers, by name. */
  describes: Readonly<Record<string, string>>;
  limits: ScriptLimits;
  onCall: (name: string, input: unknown) => Promise<ScriptCallAnswer>;
  onLog: (level: string, text: string) => void;
  /** Called with each name `geniro.describe` is asked about, in the order the script asks. */
  onDescribe: (name: string) => void;
  /** Stops the script; it then ends `cancelled`. */
  signal: AbortSignal;
}

type WorkerMessage =
  | { t: 'call'; id: number; name: string; input: unknown }
  | { t: 'log'; level: string; text: string }
  | { t: 'describe'; name: string }
  | { t: 'done'; value: unknown }
  | { t: 'fail'; error: ScriptError };

/**
 * The worker's own source, run with `eval` like `vacuum-database.ts`'s: it
 * loads QuickJS, then waits for ONE script. Each script gets a fresh worker,
 * so nothing a script leaves behind — an unsettled promise, a leaked handle, a
 * runtime an interrupt left mid-collection — can reach the next one. The
 * script's realm holds only `geniro` and `console`: QuickJS has no fetch,
 * require, process, timers or modules of its own, and none are added.
 */
const SCRIPT_WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const { getQuickJS } = require(workerData.quickjs);
const loaded = getQuickJS();
let settle = null;
const post = (message) => parentPort.postMessage(message);
parentPort.on('message', (message) => {
  if (message.t === 'run') {
    loaded.then((QuickJS) => start(QuickJS, message), (err) =>
      post({ t: 'fail', error: { kind: 'runtime', message: 'the sandbox could not start: ' + String(err && err.message || err) } }));
  } else if (message.t === 'result' && settle !== null) {
    settle(message);
  }
});

function start(QuickJS, { code, source, open, names, describes, limits }) {
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(limits.memoryBytes);
  runtime.setMaxStackSize(1024 * 1024);
  let used = 0;
  let sliceStart = 0;
  let running = false;
  let calls = 0;
  let finished = false;
  runtime.setInterruptHandler(() => running && used + (Date.now() - sliceStart) > limits.runMs);
  const vm = runtime.newContext();
  const pending = new Map();
  let nextId = 0;

  const slice = (work) => {
    running = true;
    sliceStart = Date.now();
    try {
      return work();
    } finally {
      used += Date.now() - sliceStart;
      running = false;
    }
  };
  const dump = (handle) => {
    try {
      return vm.dump(handle);
    } catch {
      return undefined;
    }
  };
  const lineOf = (stack) => {
    const match = /script\\.js:(\\d+)/.exec(String(stack || ''));
    return match ? Number(match[1]) : undefined;
  };
  const finish = (message) => {
    if (finished) {
      return;
    }
    finished = true;
    post(message);
  };
  const lineNote = (number) => {
    const text = source.split('\\n')[number - 1] || '';
    const body = number === 1 && text.startsWith(open) ? text.slice(open.length) : text;
    const trimmed = body.trim();
    if (trimmed === '') {
      return '';
    }
    const chars = Array.from(trimmed);
    const shown = chars.length > 120 ? chars.slice(0, 120).join('') + '…' : trimmed;
    return ' — line ' + number + ': ' + shown;
  };
  const failWith = (raw, compiling) => {
    const error = raw && typeof raw === 'object' ? raw : { message: String(raw) };
    const stack = String(error.stack || '');
    const message = String(error.message || error.name || 'the script failed');
    const line = lineOf(error.stack);
    let kind = 'runtime';
    let text = message;
    if (error.name === 'InternalError' && /interrupted/.test(message)) {
      kind = 'timeout';
    } else if (error.name === 'InternalError' && /out of memory/.test(message)) {
      kind = 'memory';
    } else if (error.name === 'RangeError' && /stack/i.test(message)) {
      kind = 'memory';
    } else if (error.name === 'SyntaxError') {
      kind = compiling ? 'syntax' : 'runtime';
      if (!compiling && /at parse \\(native\\)/.test(stack)) {
        text = 'JSON.parse: ' + message + ' — JSON.parse was given something that is not JSON text; geniro.<tool>() already resolves with parsed data, so its result needs no JSON.parse';
      }
    } else if (['tool', 'denied', 'calls'].includes(error.kind)) {
      kind = error.kind;
    }
    const quoted = (kind === 'runtime' || kind === 'syntax') && line !== undefined;
    const full = quoted ? text + lineNote(line) : text;
    finish({ t: 'fail', error: line === undefined ? { kind, message: full } : { kind, message: full, line } });
  };
  const pump = () => {
    if (finished) {
      return;
    }
    const outcome = slice(() => runtime.executePendingJobs());
    if (outcome.error) {
      const error = dump(outcome.error);
      outcome.error.dispose();
      failWith(error, false);
    }
  };
  const json = vm.getProp(vm.global, 'JSON');
  const parse = vm.getProp(json, 'parse');
  json.dispose();
  const toHandle = (value) => {
    if (value === undefined) {
      return vm.undefined;
    }
    const text = vm.newString(JSON.stringify(value));
    const parsed = vm.callFunction(parse, vm.undefined, text);
    text.dispose();
    return vm.unwrapResult(parsed);
  };
  const errorHandle = (message, fields) => {
    const handle = vm.newError(message);
    for (const [key, value] of Object.entries(fields)) {
      const field = vm.newString(String(value));
      vm.setProp(handle, key, field);
      field.dispose();
    }
    return handle;
  };

  const consoleObject = vm.newObject();
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    const fn = vm.newFunction(level, (...args) => {
      const text = args
        .map((arg) => {
          const value = vm.typeof(arg) === 'string' ? vm.getString(arg) : dump(arg);
          return typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value));
        })
        .join(' ');
      post({ t: 'log', level, text });
    });
    vm.setProp(consoleObject, level, fn);
    fn.dispose();
  }
  vm.setProp(vm.global, 'console', consoleObject);
  consoleObject.dispose();

  const geniro = vm.newObject();
  for (const name of names) {
    const fn = vm.newFunction(name, (input) => {
      const deferred = vm.newPromise();
      deferred.settled.then(pump);
      if (calls >= limits.maxCalls) {
        const error = errorHandle('the script made more than ' + limits.maxCalls + ' Geniro calls', { name: 'GeniroLimitError', kind: 'calls' });
        deferred.reject(error);
        error.dispose();
        return deferred.handle;
      }
      calls += 1;
      const id = ++nextId;
      pending.set(id, deferred);
      const value = input === undefined ? {} : dump(input);
      post({ t: 'call', id, name, input: value === undefined ? {} : value });
      return deferred.handle;
    });
    vm.setProp(geniro, name, fn);
    fn.dispose();
  }
  const describe = vm.newFunction('describe', (nameHandle) => {
    const name = nameHandle === undefined ? '' : String(dump(nameHandle));
    post({ t: 'describe', name });
    const text = Object.prototype.hasOwnProperty.call(describes, name)
      ? describes[name]
      : 'geniro.' + name + ' is not offered to this agent. Offered: ' + names.join(', ');
    return vm.newString(text);
  });
  vm.setProp(geniro, 'describe', describe);
  describe.dispose();
  vm.setProp(vm.global, 'geniro', geniro);
  geniro.dispose();
  const guarded = vm.evalCode(
    "globalThis.geniro = new Proxy(globalThis.geniro, { get: (target, key) => " +
      "key in target || typeof key === 'symbol' || key === 'then' ? target[key] : () => " +
      "Promise.reject(Object.assign(new Error('geniro.' + String(key) + ' is not offered to this agent; geniro.describe(name) names what is'), " +
      "{ name: 'GeniroToolError', kind: 'tool' })) });",
    'geniro.js',
  );
  if (guarded.error) {
    guarded.error.dispose();
  } else {
    guarded.value.dispose();
  }

  settle = ({ id, ok, value, error }) => {
    const deferred = pending.get(id);
    if (deferred === undefined || finished) {
      return;
    }
    pending.delete(id);
    if (ok) {
      const handle = toHandle(value);
      deferred.resolve(handle);
      if (handle !== vm.undefined) {
        handle.dispose();
      }
    } else {
      const handle = errorHandle(error.message, { name: 'GeniroToolError', kind: error.kind });
      deferred.reject(handle);
      handle.dispose();
    }
  };

  const evaluated = slice(() => vm.evalCode(code, 'script.js'));
  if (evaluated.error) {
    const error = dump(evaluated.error);
    evaluated.error.dispose();
    failWith(error, true);
    return;
  }
  vm.resolvePromise(evaluated.value).then((outcome) => {
    if (outcome.error) {
      const error = dump(outcome.error);
      outcome.error.dispose();
      failWith(error, false);
    } else {
      const value = dump(outcome.value);
      outcome.value.dispose();
      finish({ t: 'done', value });
    }
  });
  evaluated.value.dispose();
  pump();
}
`;

type StripTypes = (code: string, options?: { mode?: 'strip' }) => string;

/**
 * Node's own type stripper (experimental in the Node Electron ships), or the
 * code as written when it is missing or refuses: a script with no types runs
 * either way, and one whose types are left in fails with a syntax error naming
 * the line.
 */
function stripTypes(code: string): string {
  const strip = (nodeModule as { stripTypeScriptTypes?: StripTypes })
    .stripTypeScriptTypes;
  if (strip === undefined) {
    return code;
  }
  try {
    return strip(code, { mode: 'strip' });
  } catch {
    return code;
  }
}

const SCRIPT_OPEN = '(async () => {';

/** The script as the agent wrote it, its body inside an async function, its first line on line 1. */
function wrappedScript(body: string): string {
  return `${SCRIPT_OPEN}${body}\n})()`;
}

/** The script as QuickJS evaluates it: its types stripped, every line where the agent wrote it. */
export function scriptSource(body: string): string {
  return stripTypes(wrappedScript(body));
}

/**
 * Runs agent-written scripts in QuickJS (WebAssembly), each in a worker
 * thread of its own. A worker is not a child process, so it needs no
 * `ProcessRegistry` entry; it is terminated when its script ends, is cancelled,
 * or the daemon stops. One worker is kept loaded ahead of need, so a script
 * does not wait for QuickJS to start.
 */
@Injectable()
export class ScriptSandbox implements OnModuleDestroy {
  private readonly logger = new Logger(ScriptSandbox.name);
  private readonly live = new Set<Worker>();
  private spare: Worker | null = null;

  onModuleDestroy(): void {
    this.spare = null;
    for (const worker of this.live) {
      void worker.terminate();
    }
    this.live.clear();
  }

  run(request: ScriptRun): Promise<ScriptOutcome> {
    if (request.signal.aborted) {
      return Promise.resolve(cancelled());
    }
    const worker = this.takeWorker();
    this.spare = this.spawn();
    return new Promise<ScriptOutcome>((resolve) => {
      let settled = false;
      const end = (outcome: ScriptOutcome): void => {
        if (settled) {
          return;
        }
        settled = true;
        request.signal.removeEventListener('abort', onAbort);
        this.live.delete(worker);
        void worker.terminate();
        resolve(outcome);
      };
      const onAbort = (): void => end(cancelled());
      request.signal.addEventListener('abort', onAbort);
      worker.on('message', (message: WorkerMessage) => {
        switch (message.t) {
          case 'log':
            request.onLog(message.level, message.text);
            return;
          case 'describe':
            request.onDescribe(message.name);
            return;
          case 'done':
            end({ ok: true, value: message.value });
            return;
          case 'fail':
            end({ ok: false, error: message.error });
            return;
          case 'call':
            void request
              .onCall(message.name, message.input)
              .catch((err: unknown): ScriptCallAnswer => ({
                ok: false,
                error: {
                  kind: 'tool',
                  message: err instanceof Error ? err.message : String(err),
                },
              }))
              .then((answer) => {
                if (!settled) {
                  worker.postMessage({
                    t: 'result',
                    id: message.id,
                    ...answer,
                  });
                }
              });
            return;
        }
      });
      worker.once('error', (err: Error) => {
        this.logger.warn(`a script worker failed: ${err.message}`);
        end({
          ok: false,
          error: {
            kind: 'runtime',
            message: 'the sandbox stopped unexpectedly',
          },
        });
      });
      worker.once('exit', () =>
        end({
          ok: false,
          error: {
            kind: 'runtime',
            message: 'the sandbox stopped unexpectedly',
          },
        }),
      );
      worker.postMessage({
        t: 'run',
        code: scriptSource(request.code),
        source: wrappedScript(request.code),
        open: SCRIPT_OPEN,
        names: request.names,
        describes: request.describes,
        limits: request.limits,
      });
    });
  }

  private takeWorker(): Worker {
    const spare = this.spare;
    this.spare = null;
    return spare ?? this.spawn();
  }

  private spawn(): Worker {
    const worker = new Worker(SCRIPT_WORKER_SOURCE, {
      eval: true,
      workerData: { quickjs: require.resolve('quickjs-emscripten') },
    });
    worker.unref();
    this.live.add(worker);
    worker.once('exit', () => {
      this.live.delete(worker);
      if (this.spare === worker) {
        this.spare = null;
      }
    });
    return worker;
  }
}

function cancelled(): ScriptOutcome {
  return {
    ok: false,
    error: { kind: 'cancelled', message: 'the script was stopped' },
  };
}
