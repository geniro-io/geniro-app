import { describe, expect, it } from 'vitest';

import { MemoryFailureListener } from './daemon-memory-failure';

const LIBRARY =
  '/Users/someone/Geniro.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework';
const HEAP_LINE =
  'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory';
const STACK_HEADER = '----- Native stack trace -----';

/** What Electron's Node wrote as it ran past --max-old-space-size. */
const HEAP_OOM = [
  '',
  '<--- Last few GCs --->',
  '',
  '[97978:0x10800530000]      282 ms: Mark-Compact (reduce) 53.1 (56.5) -> 53.1 (56.5) MB, pooled: 0.0 MB, last resort; GC in old space requested',
  '',
  HEAP_LINE,
  STACK_HEADER,
  '',
  ` 1: 0x1101e7230 node::SetAbortHandler(void (*)(char const*, char const*)) [${LIBRARY}]`,
  '15: 0x1501002f4 ',
  '',
].join('\n');

const ranOut = (...chunks: string[]): boolean => {
  const listener = new MemoryFailureListener();
  chunks.forEach((chunk) => listener.hear(chunk));
  return listener.ranOut;
};

describe('MemoryFailureListener', () => {
  it.each([1, 7, 64, HEAP_OOM.length])(
    'hears a heap limit failure split into chunks of %i',
    (size) => {
      const chunks: string[] = [];
      for (let at = 0; at < HEAP_OOM.length; at += size) {
        chunks.push(HEAP_OOM.slice(at, at + size));
      }

      expect(ranOut(...chunks)).toBe(true);
    },
  );

  it('hears it after a long run of other output', () => {
    expect(ranOut('x'.repeat(100_000), `\n${HEAP_OOM}`)).toBe(true);
  });

  it('hears an allocation failure outside the heap too', () => {
    expect(
      ranOut(
        `FATAL ERROR: Zone Allocation failed - process out of memory\n${STACK_HEADER}\n`,
      ),
    ).toBe(true);
  });

  it.each([
    ['the very line, printed out of a file', `${HEAP_LINE}\nname: my skill\n`],
    ['the line quoted inside another', `note: ${HEAP_LINE}\n${STACK_HEADER}\n`],
    [
      'the line with a tail of its own',
      `${HEAP_LINE} token=synthetic\n${STACK_HEADER}\n`,
    ],
    [
      'another fatal error',
      `FATAL ERROR: v8::ToLocalChecked Empty MaybeLocal\n${STACK_HEADER}\n`,
    ],
  ])('does not take %s for a failure', (_case, said) => {
    expect(ranOut(said)).toBe(false);
  });
});
