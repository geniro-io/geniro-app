import { isValidElement, type ReactNode, useRef } from 'react';

import { TRANSCRIPT_BLOCK_ATTRIBUTE } from './transcript-row';

export const BLOCK_ROWS = 32;

export function blocksOfRows(
  keys: readonly string[],
  held: ReadonlyMap<string, number>,
): number[] {
  const sizes = new Map<number, number>();
  for (const key of keys) {
    const block = held.get(key);
    if (block !== undefined) {
      sizes.set(block, (sizes.get(block) ?? 0) + 1);
    }
  }
  let unused = Math.max(-1, ...held.values()) + 1;
  const join = (beside: number | undefined): number => {
    const block =
      beside !== undefined && (sizes.get(beside) ?? 0) < BLOCK_ROWS
        ? beside
        : unused++;
    sizes.set(block, (sizes.get(block) ?? 0) + 1);
    return block;
  };
  const blocks = keys.map((key) => held.get(key));
  const firstHeld = blocks.findIndex((block) => block !== undefined);
  for (let at = firstHeld - 1; at >= 0; at -= 1) {
    blocks[at] = join(blocks[at + 1]);
  }
  const closed = new Set<number>();
  const out: number[] = [];
  for (const block of blocks) {
    const before = out.at(-1);
    const next =
      block === undefined || closed.has(block) ? join(before) : block;
    if (before !== undefined && before !== next) {
      closed.add(before);
    }
    out.push(next);
  }
  return out;
}

export function TranscriptBlocks({
  rows,
}: {
  rows: readonly ReactNode[];
}): React.JSX.Element {
  const heldRef = useRef<ReadonlyMap<string, number>>(new Map());
  const drawn = rows.filter((row) => isValidElement(row));
  const keys = drawn.map((row) => String(row.key));
  const blocks = blocksOfRows(keys, heldRef.current);
  heldRef.current = new Map(keys.map((key, at) => [key, blocks[at]!]));
  const starts = blocks.flatMap((block, at) =>
    block === blocks[at - 1] ? [] : [at],
  );
  return (
    <>
      {starts.map((start, index) => (
        <div
          key={blocks[start]}
          {...{ [TRANSCRIPT_BLOCK_ATTRIBUTE]: '' }}
          className="-mb-2.5 flex flex-col gap-2.5 after:content-['']">
          {drawn.slice(start, starts[index + 1])}
        </div>
      ))}
    </>
  );
}

export function drawInBlocks<T>(
  units: readonly T[],
  draw: (unit: T) => ReactNode,
): React.JSX.Element {
  return <TranscriptBlocks rows={units.map(draw)} />;
}
