// Loaded ahead of Vitest in every worker: the globals as Node made them, for
// `fresh-globals.ts` to build each file's window on.
Object.defineProperty(globalThis, Symbol.for('geniro.ui-spec.node-globals'), {
  value: new Map(
    Reflect.ownKeys(globalThis).map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  ),
});
