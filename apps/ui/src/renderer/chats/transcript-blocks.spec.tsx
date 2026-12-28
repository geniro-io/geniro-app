// @vitest-environment jsdom
import { act } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  BLOCK_ROWS,
  blocksOfRows,
  TranscriptBlocks,
} from './transcript-blocks';
import { TRANSCRIPT_BLOCK } from './transcript-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

const keysFrom = (first: number, count: number): string[] =>
  Array.from({ length: count }, (_, at) => `row-${first + at}`);

const heldBy = (
  keys: readonly string[],
  blocks: readonly number[],
): ReadonlyMap<string, number> =>
  new Map(keys.map((key, at) => [key, blocks[at]!]));

const sizesOf = (blocks: readonly number[]): number[] =>
  [...new Set(blocks)].map(
    (block) => blocks.filter((each) => each === block).length,
  );

describe('blocksOfRows', () => {
  it('fills a block before it starts the next', () => {
    const blocks = blocksOfRows(keysFrom(0, BLOCK_ROWS * 2 + 3), new Map());

    expect(sizesOf(blocks)).toEqual([BLOCK_ROWS, BLOCK_ROWS, 3]);
  });

  it('keeps every row in its block when an older page lands above and a new row below', () => {
    const shown = keysFrom(1000, 50);
    const before = blocksOfRows(shown, new Map());
    const keys = [...keysFrom(900, 100), ...shown, 'row-1050'];
    const after = blocksOfRows(keys, heldBy(shown, before));

    expect(after.slice(100, 150)).toEqual(before);
    expect(after.at(-1)).toBe(before.at(-1));
    expect(Math.max(...sizesOf(after))).toBeLessThanOrEqual(BLOCK_ROWS);
  });

  it('starts a new block below a full one rather than moving its rows', () => {
    const shown = keysFrom(0, BLOCK_ROWS);
    const before = blocksOfRows(shown, new Map());
    const after = blocksOfRows([...shown, 'next'], heldBy(shown, before));

    expect(after.slice(0, -1)).toEqual(before);
    expect(after.at(-1)).not.toBe(before.at(-1));
  });

  it('never splits one block in two when a row comes between its rows or two rows swap across blocks', () => {
    const shown = keysFrom(0, BLOCK_ROWS * 2);
    const held = heldBy(shown, blocksOfRows(shown, new Map()));
    const swapped = [...shown];
    swapped[0] = shown.at(-1)!;
    swapped[swapped.length - 1] = shown[0]!;

    for (const keys of [
      [...shown.slice(0, 5), 'between', ...shown.slice(5)],
      swapped,
    ]) {
      const blocks = blocksOfRows(keys, held);
      const starts = blocks.filter((block, at) => block !== blocks[at - 1]);
      expect(new Set(starts).size).toBe(starts.length);
    }
  });
});

describe('TranscriptBlocks', () => {
  let container: HTMLElement;
  let root: ReturnType<typeof openRoot>['root'];

  beforeEach(() => {
    ({ root, container } = openRoot());
  });

  const draw = (keys: readonly string[]): void =>
    act(() =>
      root.render(
        <TranscriptBlocks
          rows={keys.map((key) => (
            <p key={key} id={key}>
              {key}
            </p>
          ))}
        />,
      ),
    );

  it('draws a long list in blocks, in order', () => {
    const keys = keysFrom(0, 100);
    draw(keys);

    expect(container.querySelectorAll(TRANSCRIPT_BLOCK)).toHaveLength(4);
    expect([...container.querySelectorAll('p')].map((row) => row.id)).toEqual(
      keys,
    );
  });

  it('keeps the element of every row on screen when rows land on both sides of it', () => {
    const shown = keysFrom(1000, 60);
    draw(shown);
    const before = shown.map((key) => document.getElementById(key));
    draw([...keysFrom(900, 100), ...shown, ...keysFrom(1060, 40)]);

    expect(shown.map((key) => document.getElementById(key))).toEqual(before);
    expect(before.every((row) => row?.isConnected)).toBe(true);
  });

  it('draws no block for rows that draw nothing', () => {
    act(() => root.render(<TranscriptBlocks rows={[null, false]} />));

    expect(container.querySelector(TRANSCRIPT_BLOCK)).toBeNull();
  });
});
