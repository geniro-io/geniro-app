import { builtinEnvironments } from 'vitest/runtime';

type Descriptors = Map<PropertyKey, PropertyDescriptor>;

interface WorkerState {
  /** What a file starts on: Node's own globals and the ones Vitest adds, with no window. */
  base: Descriptors;
  /** Closes the window the previous file ran in, and with it the frames and timers it left. */
  closeWindow: (() => unknown) | null;
}

const STATE = Symbol.for('geniro.ui-spec.worker-state');
/** Taken by `node-globals.cjs` before Vitest opened a window over them. */
const NODE_GLOBALS = Symbol.for('geniro.ui-spec.node-globals');

type Host = typeof globalThis & {
  /** Vitest's handle on the page, in a file that asks for a window. */
  jsdom?: { window: { close: () => void } };
  [STATE]?: WorkerState;
  [NODE_GLOBALS]: Descriptors;
};

const VITEST_OWN = /^__vite/;

const isKept = (key: PropertyKey): boolean =>
  key === STATE ||
  key === NODE_GLOBALS ||
  (typeof key === 'string' && VITEST_OWN.test(key));

const ownDescriptors = (target: object): Descriptors =>
  new Map(
    Reflect.ownKeys(target)
      .filter((key) => !isKept(key))
      .map((key) => [
        key,
        Object.getOwnPropertyDescriptor(target, key) as PropertyDescriptor,
      ]),
  );

const sameProperty = (
  a: PropertyDescriptor | undefined,
  b: PropertyDescriptor | undefined,
): boolean =>
  a !== undefined &&
  b !== undefined &&
  Object.is(a.value, b.value) &&
  a.get === b.get &&
  a.set === b.set;

/**
 * The worker's globals without its first window: what Vitest replaced for the
 * page is Node's own again, but for the console it reads the output through,
 * and what it copied from the window, each name behind a getter, is gone.
 */
function withoutWindow(host: Host): Descriptors {
  const base = ownDescriptors(host);
  const page = host.jsdom?.window ?? {};
  for (const [key, descriptor] of base) {
    const own = host[NODE_GLOBALS].get(key);
    if (own !== undefined && key !== 'console') {
      base.set(key, own);
    } else if (key in page && descriptor.get !== undefined) {
      base.delete(key);
    }
  }
  return base;
}

function putBack(host: Host, base: Descriptors): void {
  for (const [key, { configurable }] of ownDescriptors(host)) {
    if (!base.has(key) && configurable) {
      Reflect.deleteProperty(host, key);
    }
  }
  for (const [key, descriptor] of base) {
    if (!sameProperty(Object.getOwnPropertyDescriptor(host, key), descriptor)) {
      Object.defineProperty(host, key, descriptor);
    }
  }
}

/**
 * Vitest opens one jsdom window per worker, not per file, and `window` there is
 * the worker's own global object. So every file after a worker's first gets a
 * window of its own, opened over the globals a new worker would have: nothing
 * a spec put on `window`, a DOM prototype, the document or the storages
 * reaches the next file.
 */
export async function startOnFreshGlobals(): Promise<void> {
  const host = globalThis as Host;
  const state = host[STATE];
  if (state === undefined) {
    const opened: WorkerState = {
      base: withoutWindow(host),
      closeWindow: null,
    };
    const page = host.jsdom?.window;
    if (page !== undefined) {
      opened.closeWindow = page.close.bind(page);
      // Vitest closes this window alone as the worker ends, whichever file's window is open then.
      page.close = () => {
        void opened.closeWindow?.();
      };
    }
    Object.defineProperty(host, STATE, { value: opened });
    return;
  }
  const hasWindow = typeof document !== 'undefined';
  await state.closeWindow?.();
  state.closeWindow = null;
  putBack(host, state.base);
  if (hasWindow) {
    const { teardown } = await builtinEnvironments.jsdom.setup(host, {});
    state.closeWindow = () => teardown(host);
  }
}
