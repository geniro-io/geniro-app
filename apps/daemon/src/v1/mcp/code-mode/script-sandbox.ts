import * as nodeModule from 'node:module';
import { Worker } from 'node:worker_threads';

import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';

/** How one script may run (decision 10 of the code-mode spec). */
export interface ScriptLimits {
  /** Time the script itself computes; time an inner call is pending does not count. */
  runMs: number;
  memoryBytes: number;
  /** Calls of every namespace together. */
  maxCalls: number;
  /** Bytes of file content and search results the `fs` functions hand one script. */
  readBytes: number;
  /** Bytes the `fs` functions write for one script, every file's new content together. */
  writeBytes: number;
  /** The longest one `sleep` may pause the script. */
  sleepMs: number;
  /** Every `sleep` of one script together. */
  sleepTotalMs: number;
}

export const SCRIPT_LIMITS: ScriptLimits = {
  runMs: 30_000,
  memoryBytes: 64 * 1024 * 1024,
  maxCalls: 200,
  readBytes: 8 * 1024 * 1024,
  writeBytes: 16 * 1024 * 1024,
  sleepMs: 10_000,
  sleepTotalMs: 30_000,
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
  | 'waiting'
  | 'unsettled';

export interface ScriptError {
  kind: ScriptErrorKind;
  message: string;
  line?: number;
  /** The row id of the call whose error answer the script handed on (kind `tool` or `denied`). */
  callId?: string;
}

/** How a call the script made ended, as the script sees it. */
export type ScriptCallAnswer =
  | { ok: true; value: unknown }
  | {
      ok: false;
      error: { kind: 'tool' | 'denied'; message: string; callId?: string };
    };

export type ScriptOutcome =
  { ok: true; value: unknown } | { ok: false; error: ScriptError };

/** One global object of the script's realm and the host functions it carries. */
export interface ScriptNamespace {
  /** The global's name: `geniro`, `fs`. */
  name: string;
  functions: readonly string[];
  /** What `<name>.describe(fn)` answers, by function. */
  describes: Readonly<Record<string, string>>;
  /** Said after "is not offered" about any other name: why, and what to do. */
  absentNote?: string;
  /**
   * JavaScript run once the namespace exists, before the script — see
   * `ScriptCapabilityView.setup`. A namespace with a function of its own
   * named `describe` gets no built-in one.
   */
  setup?: string;
}

export interface ScriptRun {
  /** The body of an async function, JavaScript or TypeScript. */
  code: string;
  namespaces: readonly ScriptNamespace[];
  limits: ScriptLimits;
  /** One call, with every argument the script passed, in order. */
  onCall: (
    namespace: string,
    name: string,
    args: readonly unknown[],
  ) => Promise<ScriptCallAnswer>;
  onLog: (level: string, text: string) => void;
  /** Called with each function `<namespace>.describe` is asked about, in the order the script asks. */
  onDescribe: (namespace: string, name: string) => void;
  /** Stops the script; it then ends `cancelled`. */
  signal: AbortSignal;
  /**
   * When (`Date.now()`) the script's answer must be out for its agent to be
   * sure to read it: a `sleep` that would end later is refused. Null: never.
   */
  answerBy: number | null;
  /**
   * Asked as each `sleep` ends, before the script goes on: a text ends the
   * script there, `cancelled` with it.
   */
  onWake: () => string | null;
}

type WorkerMessage =
  | { t: 'call'; id: number; ns: string; name: string; args: unknown[] }
  | { t: 'log'; level: string; text: string }
  | { t: 'describe'; ns: string; name: string }
  | { t: 'woke'; id: number }
  | { t: 'done'; value: unknown }
  | { t: 'fail'; error: ScriptError };

const STUCK_AT = '{at}';

/**
 * Why a script ended `unsettled`, with the line it waits at when known. The
 * realm has no events and no timer but `sleep`, so with no call out and no
 * pause running an unsettled promise never settles.
 */
export function stuckScriptMessage(at = ''): string {
  return `SCRIPT_UNSETTLED: the script waits on a promise nothing can settle${at}: none of its calls or pauses is still running and the sandbox has no other timers or events, so an await such as await new Promise((resolve) => resolve), whose resolve is never called, never ends. Call its resolve, or leave that await out`;
}

/**
 * Wraps the realm's `Promise` so the worker can name the line of the newest
 * promise whose executor has not yet called resolve or reject: the await a
 * stuck script sits on. A Proxy, not a subclass, so `instanceof`, the
 * constructor's statics and the promises host calls return stay as they were.
 */
const PROMISE_WATCH_SOURCE = `(() => {
  const Base = Promise;
  const open = new Map();
  let next = 0;
  const lineHere = () => {
    const match = /script\\.js:(\\d+)/.exec(String(new Error().stack || ''));
    return match ? Number(match[1]) : undefined;
  };
  globalThis.Promise = new Proxy(Base, {
    construct(target, args, newTarget) {
      const executor = args[0];
      if (typeof executor !== 'function') {
        return Reflect.construct(target, args, newTarget);
      }
      const id = ++next;
      let called = false;
      const line = lineHere();
      const settleOnce = (settle) => (value) => {
        called = true;
        open.delete(id);
        settle(value);
      };
      const promise = Reflect.construct(target, [(resolve, reject) => {
        try {
          executor(settleOnce(resolve), settleOnce(reject));
        } catch (error) {
          called = true;
          throw error;
        }
      }], newTarget);
      if (!called && line !== undefined) {
        open.set(id, line);
      }
      return promise;
    },
  });
  return () => {
    let newest;
    for (const line of open.values()) {
      newest = line;
    }
    return newest;
  };
})()`;

/**
 * What a `describe` answers: its text as a `String` object that is also
 * thenable, so it is awaited and caught like every other function's promise and
 * still reads, by index too, in a script that left out `await`. Evaluated
 * before `Promise` is wrapped.
 */
const DESCRIBED_ANSWER_SOURCE = `(() => {
  const Resolved = Promise;
  return (text) => {
    const settled = Resolved.resolve(text);
    const answer = new String(text);
    for (const name of ['then', 'catch', 'finally']) {
      Object.defineProperty(answer, name, { value: settled[name].bind(settled) });
    }
    return answer;
  };
})()`;

/**
 * The worker's own source, run with `eval` like `vacuum-database.ts`'s: it
 * loads QuickJS, then waits for ONE script. Each script gets a fresh worker,
 * so nothing a script leaves behind — an unsettled promise, a leaked handle, a
 * runtime an interrupt left mid-collection — can reach the next one. The
 * script's realm holds only its namespaces (`geniro`, and `fs` when offered),
 * `console` and `sleep`, every function of them served by the host: QuickJS
 * has no fetch, require, process, timers or modules of its own, and none are
 * added. A pause is a timer of the script's own worker, so it holds back no
 * other script and ends with this one.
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

function start(QuickJS, { code, source, open, namespaces, limits, answerBy }) {
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(limits.memoryBytes);
  runtime.setMaxStackSize(1024 * 1024);
  let used = 0;
  let sliceStart = 0;
  let running = false;
  let calls = 0;
  let slept = 0;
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
  const pauseRule = 'a pause is at most ' + limits.sleepMs / 1000 + ' s a call and ' + limits.sleepTotalMs / 1000 + ' s a script' +
    (namespaces.some(({ name, functions }) => name === 'geniro' && functions.includes('monitor'))
      ? '; for a longer wait use geniro.monitor'
      : '');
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
        text = 'JSON.parse: ' + message + ' — JSON.parse was given something that is not whole JSON text. geniro.<tool>() already resolves with parsed data; only the joined text of every part of one document (pageKind "jsonChunk", read by its next until lastPart) is JSON, and a "textChunk" is plain text; in an analysis, geniro.readAnalyzedValue(input) joins and parses them';
      }
    } else if (['tool', 'denied', 'calls'].includes(error.kind)) {
      kind = error.kind;
    } else if (error.name === 'ReferenceError' && /^'?(setTimeout|setInterval)'? is not defined$/.test(message)) {
      text = message + ': the sandbox has no timers; pause with await sleep(ms) — ' + pauseRule;
    }
    const quoted = (kind === 'runtime' || kind === 'syntax') && line !== undefined;
    const full = quoted ? text + lineNote(line) : text;
    const handedOn = (kind === 'tool' || kind === 'denied') && typeof error.callId === 'string' ? { callId: error.callId } : {};
    finish({ t: 'fail', error: line === undefined ? { kind, message: full, ...handedOn } : { kind, message: full, line, ...handedOn } });
  };
  let waitingLine = () => undefined;
  const failIfStuck = () => {
    if (finished || pending.size > 0) {
      return;
    }
    const line = waitingLine();
    const at = line === undefined ? '' : lineNote(line);
    const message = ${JSON.stringify(stuckScriptMessage(STUCK_AT))}.replace(${JSON.stringify(STUCK_AT)}, () => at);
    finish({ t: 'fail', error: line === undefined ? { kind: 'unsettled', message } : { kind: 'unsettled', message, line } });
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
      return;
    }
    setImmediate(failIfStuck);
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

  const describedAnswer = vm.unwrapResult(
    vm.evalCode(${JSON.stringify(DESCRIBED_ANSWER_SOURCE)}, 'described.js'),
  );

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

  // A timer takes 1 ms at least, so a loop of empty pauses reaches the limit too.
  const pauseCost = (ms) => Math.max(ms, 1);
  const pauseRefusal = (ms) => {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
      return 'sleep takes milliseconds, a number from 0 to ' + limits.sleepMs;
    }
    if (ms > limits.sleepMs) {
      return 'sleep(' + ms + '): ' + pauseRule;
    }
    if (slept + pauseCost(ms) > limits.sleepTotalMs) {
      return 'sleep(' + ms + '): this script has paused ' + slept / 1000 + ' s; ' + pauseRule;
    }
    const left = answerBy === null ? Infinity : Math.max(0, answerBy - Date.now());
    if (ms > left) {
      return 'sleep(' + ms + ') is longer than the ' + Math.floor(left / 100) / 10 + ' s left for this script to answer in time; return what you have and go on in another script';
    }
    return null;
  };
  const sleep = vm.newFunction('sleep', (msHandle) => {
    const deferred = vm.newPromise();
    deferred.settled.then(pump);
    const ms = msHandle === undefined ? undefined : dump(msHandle);
    const refusal = pauseRefusal(ms);
    if (refusal !== null) {
      const error = errorHandle(refusal, {});
      deferred.reject(error);
      error.dispose();
      return deferred.handle;
    }
    slept += pauseCost(ms);
    const id = ++nextId;
    pending.set(id, deferred);
    setTimeout(() => post({ t: 'woke', id }), ms);
    return deferred.handle;
  });
  vm.setProp(vm.global, 'sleep', sleep);
  sleep.dispose();

  for (const { name: ns, functions, describes, absentNote, setup } of namespaces) {
    const target = vm.newObject();
    const absent = absentNote === undefined ? '' : '. ' + absentNote;
    for (const name of functions) {
      const fn = vm.newFunction(name, (...argHandles) => {
        const deferred = vm.newPromise();
        deferred.settled.then(pump);
        if (calls >= limits.maxCalls) {
          const error = errorHandle('the script made more than ' + limits.maxCalls + ' calls', { name: 'GeniroLimitError', kind: 'calls' });
          deferred.reject(error);
          error.dispose();
          return deferred.handle;
        }
        calls += 1;
        const id = ++nextId;
        pending.set(id, deferred);
        const args = argHandles.map((handle) => dump(handle));
        post({ t: 'call', id, ns, name, args });
        return deferred.handle;
      });
      vm.setProp(target, name, fn);
      fn.dispose();
    }
    const describe = vm.newFunction('describe', (nameHandle) => {
      const asked = nameHandle === undefined ? '' : String(dump(nameHandle));
      const name = asked.startsWith(ns + '.') ? asked.slice(ns.length + 1) : asked;
      post({ t: 'describe', ns, name });
      const text = Object.prototype.hasOwnProperty.call(describes, name)
        ? describes[name]
        : ns + '.' + name + ' is not offered to this agent' + absent + '. Offered: ' + functions.join(', ');
      const handle = vm.newString(text);
      const answer = vm.callFunction(describedAnswer, vm.undefined, handle);
      handle.dispose();
      return vm.unwrapResult(answer);
    });
    if (!functions.includes('describe')) {
      vm.setProp(target, 'describe', describe);
    }
    describe.dispose();
    vm.setProp(vm.global, ns, target);
    target.dispose();
    if (setup) {
      const prepared = vm.evalCode(setup, ns + '-setup.js');
      if (prepared.error) {
        prepared.error.dispose();
      } else {
        prepared.value.dispose();
      }
    }
    const guarded = vm.evalCode(
      "globalThis[" + JSON.stringify(ns) + "] = new Proxy(globalThis[" + JSON.stringify(ns) + "], { get: (target, key) => " +
        "key in target || typeof key === 'symbol' || key === 'then' ? target[key] : () => " +
        "Promise.reject(Object.assign(new Error(" + JSON.stringify(ns + '.') + " + String(key) + ' is not offered to this agent; ' + " + JSON.stringify(ns + '.describe(name)') + " + ' names what is' + " + JSON.stringify(absent) + "), " +
        "{ name: 'GeniroToolError', kind: 'tool' })) });",
      ns + '.js',
    );
    if (guarded.error) {
      guarded.error.dispose();
    } else {
      guarded.value.dispose();
    }
  }

  const watch = vm.evalCode(${JSON.stringify(PROMISE_WATCH_SOURCE)}, 'promise-watch.js');
  if (watch.error) {
    watch.error.dispose();
  } else {
    const newestOpen = watch.value;
    waitingLine = () => {
      const read = vm.callFunction(newestOpen, vm.undefined);
      if (read.error) {
        read.error.dispose();
        return undefined;
      }
      const line = dump(read.value);
      read.value.dispose();
      return typeof line === 'number' ? line : undefined;
    };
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
      const fields = { name: 'GeniroToolError', kind: error.kind };
      const handle = errorHandle(
        error.message,
        typeof error.callId === 'string' ? { ...fields, callId: error.callId } : fields,
      );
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
            request.onDescribe(message.ns, message.name);
            return;
          case 'woke': {
            if (settled) {
              return;
            }
            const refusal = request.onWake();
            if (refusal === null) {
              worker.postMessage({ t: 'result', id: message.id, ok: true });
            } else {
              end({
                ok: false,
                error: { kind: 'cancelled', message: refusal },
              });
            }
            return;
          }
          case 'done':
            end({ ok: true, value: message.value });
            return;
          case 'fail':
            end({ ok: false, error: message.error });
            return;
          case 'call':
            if (settled) {
              return;
            }
            void request
              .onCall(message.ns, message.name, message.args)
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
        namespaces: request.namespaces,
        limits: request.limits,
        answerBy: request.answerBy,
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
