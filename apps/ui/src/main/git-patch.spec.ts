import { describe, expect, it } from 'vitest';

import { textHash } from '../shared/text-hash';
import {
  boundedDiff,
  countDiffLines,
  parseRawDiff,
  PatchFigures,
} from './git-patch';

const LONG = 'é'.repeat(100_000);

const body = (path: string, lines: readonly string[]): string =>
  [
    `diff --git a/${path} b/${path}`,
    'index 1111111..2222222 100644',
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1,2 +1,2 @@',
    ...lines,
  ].join('\n');

const FILES: Record<string, string> = {
  'plain.ts': body('plain.ts', ['-- was a comment', '+++ counter', ' kept']),
  'long.js': body('long.js', [`+${LONG}`, '-gone']),
  'many.txt': body(
    'many.txt',
    Array.from({ length: 2_500 }, (_, at) => `+line ${at}`),
  ),
  'blob.bin': [
    'diff --git a/blob.bin b/blob.bin',
    'index 1111111..2222222 100644',
    'Binary files a/blob.bin and b/blob.bin differ',
  ].join('\n'),
};

const OUTPUT = Buffer.from(
  `${Object.keys(FILES)
    .map((path) => `:100644 100644 1 2 M\0${path}\0`)
    .join('')}\0${Object.values(FILES).join('\n')}\n`,
);

describe('PatchFigures', () => {
  it.each([1, 7, 65_536, OUTPUT.length])(
    'counts and tells apart each file as its whole text does, arriving %d bytes at a time',
    (size) => {
      const figures = new PatchFigures();
      for (let at = 0; at < OUTPUT.length; at += size) {
        figures.push(OUTPUT.subarray(at, at + size));
      }

      expect(figures.end()).toEqual(
        parseRawDiff(OUTPUT.toString()).map(({ body: text, ...entry }) => ({
          ...entry,
          figures: {
            ...countDiffLines(text),
            hash: textHash(boundedDiff(text)!),
            lines: Math.min(text!.split('\n').length, 2_000),
          },
        })),
      );
      expect(parseRawDiff(OUTPUT.toString()).map((file) => file.body)).toEqual(
        Object.values(FILES),
      );
    },
  );
});
